// funklang V1.5 oracle harness. Usage: RefRenderV15 <mode> <patch.akp>
//   render : 31 x (int32 LE length, length bytes)      — Renderer.RenderAll 8-bit samples
//   wide   : 31 x (int32 LE length, length int16 LE)   — Renderer.RenderWide 16-bit samples
//   script : ExeCreator.BuildScript text (the script.txt fed to aklang2asm)
//   save   : the .akp bytes V1.5 writes after loading the patch (PatchFile.SavePatch)
// Usage: RefRenderV15 bytebeat <formulas.json>
//   for each formula of the JSON string array: int32 ok (1/0), str (ok: the parsed tree in prefix form after
//   V1.5's constant folding, else the TryParse error), str Bytebeat.Compact(formula), and when ok 65536 x
//   uint16 Bytebeat.Eval for t = 0..65535. str = int32 LE byte length + UTF-8 bytes.
//   isamp  : ExeCreator.BuildImportedSamples — the Isamp.raw bytes (delta-coded imports, then ADPCM blobs)
// Usage: RefRenderV15 wav <file.wav>
//   Wav.Read(file).Data — the 8-bit samples V1.5's "Import sample" stores for a WAV (channels mixed).
// Usage: RefRenderV15 adpcm <cases.bin>
//   cases.bin = int32 LE count, then per case int32 LE length + length bytes (8-bit signed samples).
//   Per case: Adpcm.Encode (int32 LE byte count + packed bytes), Adpcm.Decode (length bytes),
//   Adpcm.DecodeWide (length int16 LE).
// Usage: RefRenderV15 wavout <patch.akp>
//   31 x (int32 LE length, Wav.WriteInstrument bytes) — the WAV V1.5's "Save actual sample" / "Export all WAVs" writes.
// Usage: RefRenderV15 mod <patch.akp> [src.mod]  /  xm <patch.akp> [src.xm]
//   ModFile.WithSamples(src or null, patch, renderer) / XmFile.WithSamples(src or null, patch, RenderWide, out _):
//   the module bytes; on PatchFormatException prints "ERROR <message>" and exits 3.
// Usage: RefRenderV15 latin1 x
//   Encoding.Latin1.GetBytes for every BMP character above U+00FF that is not "?" ("HHHH=byte"), then a
//   surrogate pair ("pair=") and a lone surrogate ("lone=") — the best-fit table XmFile's names go through.
// Usage: RefRenderV15 make-fixtures <outDir>
//   writes V1.5 .akp / .aki files that exercise the V1.5 file sections (patterns, imports 9-12 +
//   ADPCM flags, bytebeat formulas, exe text), built with AmigaKlang.Core's own API and saved by
//   PatchFile.SavePatch / SaveInstrument — so the bytes are the real V1.5 writer's.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using AmigaKlang.Core;

internal static class Program
{
    private static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            Console.Error.WriteLine("usage: RefRenderV15 render|wide|script|save|isamp|wavout <patch.akp> | mod|xm <patch.akp> [src] | bytebeat <formulas.json> | adpcm <cases.bin> | wav <file.wav> | make-fixtures <outDir>");
            return 2;
        }
        if (args[0] == "bytebeat")
        {
            BytebeatDump(args[1]);
            return 0;
        }
        if (args[0] == "wav")
        {
            using var f = File.OpenRead(args[1]);
            byte[] data = Wav.Read(f).Data;
            using var o = Console.OpenStandardOutput();
            o.Write(data, 0, data.Length);
            return 0;
        }
        if (args[0] == "adpcm")
        {
            AdpcmDump(args[1]);
            return 0;
        }
        if (args[0] == "latin1")
        {
            // Encoding.Latin1.GetBytes of every BMP character above U+00FF (surrogates as a pair
            // U+D83D U+DE00 at the end): one line "hex=byte,byte…" per character that is not "?".
            var sb = new StringBuilder();
            for (int c = 0x100; c <= 0xFFFF; c++)
            {
                if (c >= 0xD800 && c <= 0xDFFF) continue;
                byte[] b = Encoding.Latin1.GetBytes(((char)c).ToString());
                if (b.Length == 1 && b[0] == 63) continue;
                sb.Append(c.ToString("X4")).Append('=').Append(string.Join(",", b)).Append('\n');
            }
            sb.Append("pair=").Append(string.Join(",", Encoding.Latin1.GetBytes("\uD83D\uDE00"))).Append('\n');
            sb.Append("lone=").Append(string.Join(",", Encoding.Latin1.GetBytes("\uD83Dx"))).Append('\n');
            Console.Out.Write(sb.ToString());
            return 0;
        }
        if (args[0] == "mod" || args[0] == "xm")
        {
            var mp = new Patch();
            using (var f = File.OpenRead(args[1])) PatchFile.LoadPatch(f, mp);
            byte[] src = args.Length > 2 ? File.ReadAllBytes(args[2]) : null;
            byte[] outBytes;
            try
            {
                if (args[0] == "mod")
                {
                    var r = new Renderer(mp);
                    r.RenderAll();
                    outBytes = ModFile.WithSamples(src, mp, r);
                }
                else outBytes = XmFile.WithSamples(src, mp, Renderer.RenderWide(mp), out _);
            }
            catch (PatchFormatException ex)
            {
                Console.Out.Write("ERROR " + ex.Message);
                return 3;
            }
            using var o = Console.OpenStandardOutput();
            o.Write(outBytes, 0, outBytes.Length);
            return 0;
        }
        if (args[0] == "make-fixtures")
        {
            Fixtures.Make(args[1]);
            return 0;
        }
        var patch = new Patch();
        using (var f = File.OpenRead(args[1])) PatchFile.LoadPatch(f, patch);
        using var stdout = Console.OpenStandardOutput();
        using var w = new BinaryWriter(stdout);
        switch (args[0])
        {
            case "render":
            {
                var r = new Renderer(patch);
                r.RenderAll();
                for (int i = 0; i < Patch.Instruments; i++)
                {
                    int len = Math.Max(0, patch.samplelength[i]);
                    w.Write(len);
                    w.Write(r.sample[i], 0, len);
                }
                break;
            }
            case "wide":
            {
                short[][] wide = Renderer.RenderWide(patch);
                for (int i = 0; i < Patch.Instruments; i++)
                {
                    int len = Math.Max(0, patch.samplelength[i]);
                    w.Write(len);
                    for (int j = 0; j < len; j++) w.Write(wide[i][j]);
                }
                break;
            }
            case "script":
            {
                string s = new ExeCreator(patch, Path.GetTempPath()).BuildScript(new Renderer(patch));
                w.Write(Encoding.UTF8.GetBytes(s));
                break;
            }
            case "wavout":
            {
                var r = new Renderer(patch);
                r.RenderAll();
                for (int i = 0; i < Patch.Instruments; i++)
                {
                    using var ms = new MemoryStream();
                    Wav.WriteInstrument(ms, patch, r, i);
                    w.Write((int)ms.Length);
                    w.Write(ms.ToArray());
                }
                break;
            }
            case "isamp":
            {
                w.Write(new ExeCreator(patch, Path.GetTempPath()).BuildImportedSamples());
                break;
            }
            case "save":
            {
                using var ms = new MemoryStream();
                PatchFile.SavePatch(ms, patch);
                w.Write(ms.ToArray());
                break;
            }
            default:
                Console.Error.WriteLine("unknown mode " + args[0]);
                return 2;
        }
        w.Flush();
        return 0;
    }

    private static void WriteStr(BinaryWriter w, string s)
    {
        byte[] b = Encoding.UTF8.GetBytes(s ?? "");
        w.Write(b.Length);
        w.Write(b);
    }

    private static string Tree(Bytebeat.Node n)
    {
        switch (n.Op)
        {
            case Bytebeat.Op.Const: return "#" + n.Value;
            case Bytebeat.Op.T: return "t";
        }
        var parts = new List<string> { n.Op.ToString() };
        if (n.A != null) parts.Add(Tree(n.A));
        if (n.B != null) parts.Add(Tree(n.B));
        if (n.C != null) parts.Add(Tree(n.C));
        return "(" + string.Join(" ", parts) + ")";
    }

    private static void AdpcmDump(string casesPath)
    {
        using var r = new BinaryReader(File.OpenRead(casesPath));
        int count = r.ReadInt32();
        using var stdout = Console.OpenStandardOutput();
        using var w = new BinaryWriter(stdout);
        for (int c = 0; c < count; c++)
        {
            int len = r.ReadInt32();
            byte[] data = r.ReadBytes(len);
            byte[] packed = Adpcm.Encode(data, len);
            w.Write(packed.Length);
            w.Write(packed);
            w.Write(Adpcm.Decode(packed, len));
            foreach (short v in Adpcm.DecodeWide(packed, len)) w.Write(v);
        }
        w.Flush();
    }

    private static void BytebeatDump(string jsonPath)
    {
        string[] formulas = System.Text.Json.JsonSerializer.Deserialize<string[]>(File.ReadAllText(jsonPath, Encoding.UTF8));
        using var stdout = Console.OpenStandardOutput();
        using var w = new BinaryWriter(stdout);
        foreach (string f in formulas)
        {
            bool ok = Bytebeat.TryParse(f, out Bytebeat.Node node, out string error);
            w.Write(ok ? 1 : 0);
            WriteStr(w, ok ? Tree(node) : error);
            WriteStr(w, Bytebeat.Compact(f));
            if (ok) for (int t = 0; t < 65536; t++) w.Write(Bytebeat.Eval(node, (ushort)t));
        }
        w.Flush();
    }
}

internal static class Fixtures
{
    private static void Ins(Patch p, int j, string name, int len)
    {
        p.names[j] = name;
        p.samplelength[j] = len;
    }

    private static void Op(Patch p, int j, int i, int fn, int outVar, int freqVal = 0, int gain = 0, int gainVal = 0,
        int val1 = 0, int val2 = 0)
    {
        p.arrayfunction[j, i] = fn;
        p.arrayvar[j, i] = outVar;
        p.arrayfrequencyval[j, i] = (short)freqVal;
        p.arraygain[j, i] = (byte)gain;
        p.arraygainval[j, i] = (byte)gainVal;
        p.arrayval1[j, i] = (short)val1;
        p.arrayval2[j, i] = (short)val2;
    }

    private static void Import(Patch p, int slot, string name, int len, int seed)
    {
        p.importnames[slot] = name;
        p.importedlength[slot] = len;
        for (int i = 0; i < len; i++) p.importedsample[slot][i] = (byte)((i * 37 + seed * 11 + (i >> 3) * 5) & 0xFF);
    }

    private static void Bytebeat(Patch p, int j, int i, int outVar, int gainVal, string formula)
    {
        Op(p, j, i, 26, outVar, gainVal: gainVal);
        p.formulas[j, i] = formula;
    }

    private static void Mixer(Patch p, int j, int i, int outVar, int gainVal)
    {
        Op(p, j, i, 25, outVar, gainVal: gainVal);
    }

    private static void Note(Patch p, int pattern, int row, int track, int note, int instrument, int volume)
    {
        p.patterns[pattern].Cells[row, track] = new Cell { Note = (byte)note, Instrument = (byte)instrument, Volume = (byte)volume };
    }

    private static void Save(string dir, string file, Patch p)
    {
        p.CheckLoopParams();
        using var f = File.Create(Path.Combine(dir, file));
        PatchFile.SavePatch(f, p);
    }

    private static void SaveAki(string dir, string file, Patch p, int j)
    {
        p.CheckLoopParams();
        using var f = File.Create(Path.Combine(dir, file));
        PatchFile.SaveInstrument(f, p, j);
    }

    public static void Make(string dir)
    {
        Directory.CreateDirectory(dir);

        // Every section at once.
        {
            var p = new Patch();
            Ins(p, 0, "saw", 4000); Op(p, 0, 0, 2, 1, freqVal: 1000, gainVal: 64);
            Ins(p, 1, "imp9", 3000); Op(p, 1, 0, 20, 1, gain: 8);
            Ins(p, 2, "bb", 2000);
            Bytebeat(p, 2, 0, 2, 100, "t*(t>>5|t>>8)");
            Bytebeat(p, 2, 3, 3, 64, "(t>>4)&t");
            Op(p, 2, 4, 9, 1, val1: 2, val2: 3);
            p.patterns[0].Speed = 3;
            p.patterns[0].Cells[0, 0] = new Cell { Note = 13, Instrument = 1, Volume = 64 };
            p.patterns[0].Cells[4, 2] = new Cell { Note = 25, Instrument = 2, Volume = 32 };
            p.patterns[15].Speed = 31;
            p.patterns[15].Cells[15, 3] = new Cell { Note = 36, Instrument = 31, Volume = 64 };
            Import(p, 0, "one", 64, 1);
            Import(p, 8, "nine", 500, 9);
            Import(p, 11, "twelve", 1000, 12);
            p.importadpcm[11] = true;
            p.importadpcm[2] = true; // flag on an empty slot: stored, but not "used"
            p.exetext = "Hello Amiga\nfunklang fixture \u00c4\u00d6\nline 3";
            Save(dir, "all-sections.akp", p);
        }

        // AKSQ only.
        {
            var p = new Patch();
            Ins(p, 0, "lead", 2000); Op(p, 0, 0, 3, 1, freqVal: 700, gainVal: 90);
            p.patterns[2].Speed = 1;
            p.patterns[5].Cells[1, 1] = new Cell { Note = 1, Instrument = 0, Volume = 0 };
            p.patterns[7].Cells[0, 3] = new Cell { Note = 0, Instrument = 0, Volume = 40 };
            p.patterns[9].Cells[8, 0] = new Cell { Note = 12, Instrument = 1, Volume = 16 };
            Save(dir, "patterns.akp", p);
        }

        // Out-of-range pattern data: V1.5 clamps it on load (not byte-identical after load -> save).
        {
            var p = new Patch();
            Ins(p, 0, "x", 1000); Op(p, 0, 0, 2, 1, freqVal: 500, gainVal: 50);
            p.patterns[0].Speed = 0;
            p.patterns[1].Speed = 200;
            p.patterns[2].Cells[3, 1] = new Cell { Note = 37, Instrument = 32, Volume = 65 };
            p.patterns[3].Cells[0, 0] = new Cell { Note = 255, Instrument = 255, Volume = 255 };
            Save(dir, "clamp-patterns.akp", p);
        }

        // All 12 imports with data (no ADPCM); op 20 reads each one, plus a mix of 10 and 4.
        {
            var p = new Patch();
            for (int k = 0; k < 12; k++) Import(p, k, "imp" + (k + 1), 40 + 173 * k, k);
            for (int k = 0; k < 12; k++) { Ins(p, k, "read " + (k + 1), 1500); Op(p, k, 0, 20, 1, gain: k); }
            Ins(p, 12, "mix 10+4", 2500);
            Op(p, 12, 0, 20, 2, gain: 9);
            Op(p, 12, 1, 20, 3, gain: 3);
            Op(p, 12, 2, 9, 1, val1: 2, val2: 3);
            Save(dir, "imports12.akp", p);
        }

        // Only imports 1-10 used (still the 12-slot extension).
        {
            var p = new Patch();
            for (int k = 0; k < 10; k++) Import(p, k, "s" + (k + 1), 100 + 50 * k, 3 * k);
            Ins(p, 0, "ten", 2000); Op(p, 0, 0, 20, 1, gain: 9);
            Ins(p, 1, "two", 2000); Op(p, 1, 0, 20, 1, gain: 1);
            Save(dir, "imports10.akp", p);
        }

        // AKIM only because slot 9 was renamed.
        {
            var p = new Patch();
            Ins(p, 0, "a", 1000); Op(p, 0, 0, 4, 1, freqVal: 300, gainVal: 100);
            p.importnames[8] = "renamed 9";
            Save(dir, "import-name-only.akp", p);
        }

        // AKIM only because of an ADPCM flag on slot 3.
        {
            var p = new Patch();
            Import(p, 2, "adpcm", 200, 5);
            p.importadpcm[2] = true;
            Ins(p, 0, "reads adpcm", 1000); Op(p, 0, 0, 20, 1, gain: 2);
            Ins(p, 1, "plain", 1000); Op(p, 1, 0, 2, 1, freqVal: 800, gainVal: 64);
            Save(dir, "adpcm.akp", p);
        }

        // AKBB only: a formula in slot 6, one in slot 16, an empty one, and one > 127 UTF-8 bytes.
        {
            var p = new Patch();
            Ins(p, 0, "bb slot 6", 1000); Bytebeat(p, 0, 5, 1, 128, "t>>2");
            Ins(p, 7, "bb empty", 1000); Bytebeat(p, 7, 0, 1, 64, "");
            Ins(p, 30, "bb slot 16", 1000); Bytebeat(p, 30, 15, 1, 50, "t*3&t>>7");
            Ins(p, 20, "bb long", 1000); Bytebeat(p, 20, 1, 1, 90, new string('\u00e4', 70));
            Save(dir, "formulas.akp", p);
        }

        // AKTX only.
        {
            var p = new Patch();
            Ins(p, 0, "a", 1000); Op(p, 0, 0, 4, 1, freqVal: 300, gainVal: 100);
            p.exetext = "Line one\nLine two \u2014 \u00fcn\u00efcode\nLine three";
            Save(dir, "exetext.akp", p);
        }
        {
            var p = new Patch();
            Ins(p, 0, "a", 1000); Op(p, 0, 0, 4, 1, freqVal: 300, gainVal: 100);
            p.exetext = "";
            Save(dir, "exetext-empty.akp", p);
        }

        // .aki with an AKBB tail, saved from instrument 5 (index 4), and one without.
        {
            var p = new Patch();
            Ins(p, 4, "bb aki", 3000);
            Bytebeat(p, 4, 1, 2, 77, "t>>3");
            Bytebeat(p, 4, 6, 3, 99, "t*t");
            Op(p, 4, 7, 9, 1, val1: 2, val2: 3);
            SaveAki(dir, "bytebeat.aki", p, 4);
            Ins(p, 5, "plain aki", 3000); Op(p, 5, 0, 5, 1, freqVal: 200, gainVal: 70);
            SaveAki(dir, "plain.aki", p, 5);
        }

        Phase3Bytebeat(dir);
        Phase3Mixer(dir);
        Phase4Adpcm(dir);
    }

    // ── Phase 4: ADPCM imports — mixed with delta slots, > 8 slots, odd / tiny lengths, far offsets ──
    private static void Wave(Patch p, int slot, string name, int len, int kind, bool adpcm)
    {
        p.importnames[slot] = name;
        p.importedlength[slot] = len;
        p.importadpcm[slot] = adpcm;
        uint x = 0x9E3779B9u ^ (uint)(slot * 7919 + kind * 104729);
        for (int i = 0; i < len; i++)
        {
            double t = i / 16574.0;
            double v;
            switch (kind % 5)
            {
                case 0: v = Math.Sin(2 * Math.PI * 220 * t) * Math.Exp(-3 * t); break;           // decaying sine
                case 1: v = ((i / 37) & 1) == 0 ? 0.99 : -0.99; break;                            // full-scale square
                case 2: x ^= x << 13; x ^= x >> 17; x ^= x << 5; v = ((int)(x & 0xFF) - 128) / 128.0; break; // noise
                case 3: v = Math.Sin(2 * Math.PI * 55 * t) * 0.5 + Math.Sin(2 * Math.PI * 1760 * t) * 0.3; break;
                default: v = (i < len / 3) ? 0 : ((i % 200) - 100) / 100.0; break;               // silence, then ramps
            }
            p.importedsample[slot][i] = (byte)(sbyte)Math.Clamp((int)Math.Round(v * 127), -128, 127);
        }
    }

    private static void Phase4Adpcm(string dir)
    {
        // ADPCM and delta slots interleaved; two ADPCM reads in one instrument; a clone of an ADPCM instrument.
        {
            var p = new Patch();
            Wave(p, 0, "delta a", 300, 0, false);
            Wave(p, 1, "adpcm odd", 1001, 0, true);
            Wave(p, 2, "delta b", 777, 3, false);
            Wave(p, 3, "adpcm sq", 2000, 1, true);
            p.importadpcm[5] = true; // flag on an empty slot: not used
            Ins(p, 0, "adpcm 2", 1500); Op(p, 0, 0, 20, 1, gain: 1);
            Ins(p, 1, "adpcm 4", 2500); Op(p, 1, 0, 20, 1, gain: 3);
            Ins(p, 2, "delta 1", 600); Op(p, 2, 0, 20, 1, gain: 0);
            Ins(p, 3, "two adpcm + filter", 3000);
            Op(p, 3, 0, 20, 2, gain: 1);
            Op(p, 3, 1, 20, 3, gain: 3);
            Op(p, 3, 2, 9, 1, val1: 2, val2: 3);
            Op(p, 3, 3, 21, 1, freqVal: 60, val1: 1);
            Op(p, 3, 4, 20, 2, gain: 2);
            Op(p, 3, 5, 9, 1, val1: 1, val2: 2);
            Ins(p, 4, "clone of adpcm", 2000); Op(p, 4, 0, 17, 1, gain: 1, gainVal: 0);
            Save(dir, "adpcm-mixed.akp", p);
        }
        // All 12 slots, every other one ADPCM; read slots 9-12 and 1.
        {
            var p = new Patch();
            for (int k = 0; k < 12; k++) Wave(p, k, "w" + (k + 1), 50 + 97 * k + (k & 1), k, (k & 1) == 1);
            for (int k = 0; k < 5; k++)
            {
                int slot = k == 4 ? 0 : 8 + k;
                Ins(p, k, "read " + (slot + 1), 1400); Op(p, k, 0, 20, 1, gain: slot);
            }
            Save(dir, "adpcm-12.akp", p);
        }
        // Only ADPCM slots (no delta data at all).
        {
            var p = new Patch();
            Wave(p, 2, "only a", 4000, 0, true);
            Wave(p, 6, "only b", 333, 2, true);
            Ins(p, 0, "a", 4200); Op(p, 0, 0, 20, 1, gain: 2);
            Ins(p, 1, "b", 500); Op(p, 1, 0, 20, 1, gain: 6);
            Ins(p, 2, "b + a", 4000); Op(p, 2, 0, 20, 2, gain: 6); Op(p, 2, 1, 20, 3, gain: 2); Op(p, 2, 2, 9, 1, val1: 2, val2: 3);
            Save(dir, "adpcm-only.akp", p);
        }
        // Tiny ADPCM slots: 1, 2 and 3 samples.
        {
            var p = new Patch();
            Wave(p, 0, "one", 1, 1, true);
            Wave(p, 1, "two", 2, 1, true);
            Wave(p, 2, "three", 3, 2, true);
            Wave(p, 3, "delta", 5, 2, false);
            for (int k = 0; k < 4; k++) { Ins(p, k, "tiny " + (k + 1), 10); Op(p, k, 0, 20, 1, gain: k); }
            Save(dir, "adpcm-tiny.akp", p);
        }
        // An ADPCM slot behind 40000 delta bytes (offset >= 32768: move.l a2,a6 / add.l #off,a6).
        {
            var p = new Patch();
            Wave(p, 0, "big delta", 40000, 3, false);
            Wave(p, 1, "far adpcm", 3000, 4, true);
            Wave(p, 9, "far adpcm 10", 1200, 0, true);
            Ins(p, 0, "far", 3000); Op(p, 0, 0, 20, 1, gain: 1);
            Ins(p, 1, "far 10", 1300); Op(p, 1, 0, 20, 1, gain: 9);
            Ins(p, 2, "big", 2000); Op(p, 2, 0, 20, 1, gain: 0);
            Save(dir, "adpcm-far.akp", p);
        }
        // Noise and silence-then-ramps, ADPCM, read with a looped instrument longer than the import.
        {
            var p = new Patch();
            Wave(p, 4, "noise", 6000, 2, true);
            Wave(p, 7, "ramps", 5001, 4, true);
            Ins(p, 0, "noise loop", 8000); Op(p, 0, 0, 20, 1, gain: 4); Op(p, 0, 15, 22, 1);
            p.loopoffset[0] = 4000; p.looplength[0] = 4000;
            Ins(p, 1, "ramps", 6000); Op(p, 1, 0, 20, 1, gain: 7);
            Save(dir, "adpcm-noise.akp", p);
        }
    }

    // ── Phase 3: bytebeat (26) — the V1.5 examples, every operator, gains, bad formulas ──
    private static readonly string[] OperatorFormulas = new string[]
    {
        "t", "t*3", "t/3", "t%7", "t+100", "t-1", "t<<1", "t>>1", "t&0x55", "t^t>>3", "t|t>>9",
        "t<1000", "t<=1000", "t>1000", "t>=1000", "t==1000", "t!=1000", "t&&t>>12", "t||t>>12",
        "(t>>8)&&0", "(t>>8)&&1", "(t>>8)||0", "(t>>8)||5",
        "t/0", "t%0", "t/(t&7)", "t%(t>>8)", "100/(t>>10)", "t<<16", "t>>16", "t<<17", "t>>40", "t<<64",
        "t<<(t>>12)", "t>>(t>>11)", "t<<9", "t>>9", "t<<8", "t>>15", "t<<0", "t>>0",
        "-t", "~t", "!t", "+t", "-(t>>4)", "~t*3", "!(t&256)*200", "--t", "!!t*99",
        "t*(t>>5|t>>8)>>(t>>16)", "t>2000?t*2:t/2", "t&4096?t*3:t>>1", "t<500?1:t<1000?t:t>>2",
        "(t&1?t:t>>2)*(t&256?3:5)", "1?t:t*2", "0?t:t*5", "(3+4)*t", "t*(1?2:3)", "t*(0?2:3)",
        "65535&t", "0xFFFF^t", "0X7f*t", "0x0", "t*0x1F", "65535*t", "t*128", "t*127", "t+255",
        "t*(t>>11&t>>8&123&t>>3)", "(t*t)>>8", "t*t*t>>10", "t%255*t", "(t^t>>4)-(t>>7)",
        "((t>>2)*(t>>3))&255|t>>5", "t*((t>>9|t>>13)&15)&129", "t>>4|t*t", "t&t>>8", "(t>>6|t|t>>(t>>16))*10+((t>>11)&7)",
        "t*(((t>>11)&3)+1)%256", "(t>>3)*(t>>5)/((t>>7)+1)", "t<=t>>1", "t>=(t<<1)", "t==t", "t!=t",
    };

    private static void Phase3Bytebeat(string dir)
    {
        // The six V1.5 examples (Bytebeat.Examples), gain 128.
        {
            var p = new Patch();
            for (int k = 0; k < AmigaKlang.Core.Bytebeat.Examples.Length; k++)
            {
                Ins(p, k, "example " + (k + 1), 16000);
                Bytebeat(p, k, 0, 1, 128, AmigaKlang.Core.Bytebeat.Examples[k]);
            }
            Save(dir, "bytebeat-examples.akp", p);
        }

        // Every operator; 30 instruments per file.
        for (int f = 0; f * 30 < OperatorFormulas.Length; f++)
        {
            var p = new Patch();
            for (int k = 0; k < 30 && f * 30 + k < OperatorFormulas.Length; k++)
            {
                Ins(p, k, "op " + (f * 30 + k), 6000);
                Bytebeat(p, k, 0, 1, 128, OperatorFormulas[f * 30 + k]);
            }
            Save(dir, "bytebeat-ops" + (f + 1) + ".akp", p);
        }

        // Gains: every power of two (aklang2asm's shift path), odd constants, > 128, and v1-v4 sources.
        {
            var p = new Patch();
            int[] gains = { 0, 1, 2, 4, 8, 16, 32, 64, 100, 127, 128, 129, 200, 255, 3, 77 };
            for (int k = 0; k < gains.Length; k++)
            {
                Ins(p, k, "gain " + gains[k], 3000);
                Bytebeat(p, k, 0, 1, gains[k], "t*(t>>5|t>>8)");
            }
            // gain from v2 (an envelope / saw), from v3 written LATER (feedback), and from v4 = constant via add.
            Ins(p, 16, "gain v2 saw", 8000);
            Op(p, 16, 0, 2, 2, freqVal: 300, gainVal: 128);
            Bytebeat(p, 16, 1, 1, 0, "t*(42&t>>10)"); p.arraygain[16, 1] = 2;
            Ins(p, 17, "gain v3 feedback", 8000);
            Bytebeat(p, 17, 0, 1, 0, "t>>2^t>>5"); p.arraygain[17, 0] = 3;
            Op(p, 17, 1, 8, 3, gain: 0, gainVal: 128, val1: 0, val2: 0); p.arrayval1value[17, 1] = 30; p.arrayval2value[17, 1] = 0;
            Ins(p, 18, "gain v4 tri", 4000);
            Op(p, 18, 0, 3, 4, freqVal: 37, gainVal: 128);
            Bytebeat(p, 18, 1, 1, 0, "t*3"); p.arraygain[18, 1] = 4;
            Ins(p, 19, "gain v1 self", 4000);
            Op(p, 19, 0, 4, 1, freqVal: 900, gainVal: 100);
            Bytebeat(p, 19, 1, 1, 0, "t*5&t>>7"); p.arraygain[19, 1] = 1;
            Save(dir, "bytebeat-gain.akp", p);
        }

        // Bytebeat into v2 / v3 mixed by later ops, a bytebeat writing no variable, two in one instrument,
        // the formula in slot 16 (no loop generator), and one before a loop generator.
        {
            var p = new Patch();
            Ins(p, 0, "mix", 10000);
            Bytebeat(p, 0, 0, 2, 128, "t*(t>>5|t>>8)");
            Bytebeat(p, 0, 1, 3, 64, "(t>>4)&t");
            Op(p, 0, 2, 9, 1, val1: 2, val2: 3);
            Ins(p, 1, "no var", 4000);
            Bytebeat(p, 1, 0, 0, 128, "t*7");
            Op(p, 1, 1, 2, 1, freqVal: 500, gainVal: 64);
            Ins(p, 2, "slot 16", 4000);
            Bytebeat(p, 2, 15, 1, 128, "t>>3|t*9");
            Ins(p, 3, "looped", 12000);
            Bytebeat(p, 3, 0, 1, 128, "t*(t>>11&t>>8&123&t>>3)");
            Op(p, 3, 15, 22, 1);
            p.loopoffset[3] = 4000; p.looplength[3] = 8000;
            Ins(p, 4, "into filter", 8000);
            Bytebeat(p, 4, 0, 2, 128, "t*(42&t>>10)");
            Op(p, 4, 1, 15, 1, freqVal: 30, val1: 2); p.arrayval2value[4, 1] = 20;
            Ins(p, 5, "long t", 65534);
            Bytebeat(p, 5, 0, 1, 128, "t>>8|t*t>>14");
            Ins(p, 6, "max length", 3000);
            Bytebeat(p, 6, 0, 1, 128, "t*(t>>5|t>>8)+t*(t>>5|t>>8)+t*(t>>5|t>>8)+t*(t>>5|t>>8)+t*(t>>5|t>>8)+t*(t>>5|t>>8)+t*(t>>5|t>>8)+t*(t>>5|t>>8)");
            Ins(p, 7, "spaces", 3000);
            Bytebeat(p, 7, 0, 1, 128, "  t * ( t >> 5 | t >> 8 )\t");
            Save(dir, "bytebeat-mixed.akp", p);
        }

        // Formulas V1.5 refuses: the slot renders silent (and export is blocked by Validation).
        {
            var p = new Patch();
            string[] bad = { "", "   ", "t*", "(t", "t)", "x*t", "t**2", "70000", "0x", "0x10000", "12ab", "t t", "t < < 2", "t?1", "t=1", "t;1",
                new string('t', 121), "ä*t" };
            for (int k = 0; k < bad.Length; k++)
            {
                Ins(p, k, "bad " + k, 2000);
                Op(p, k, 0, 2, 1, freqVal: 700, gainVal: 64);
                Bytebeat(p, k, 1, 2, 128, bad[k]);
                Op(p, k, 2, 9, 1, val1: 1, val2: 2);
            }
            Save(dir, "bytebeat-invalid.akp", p);
        }
    }

    // ── Phase 3: Sample Mixer (25) ──
    private static void Sources(Patch p)
    {
        Ins(p, 0, "saw", 3000); Op(p, 0, 0, 2, 1, freqVal: 1500, gainVal: 100);
        Ins(p, 1, "sine looped", 4000); Op(p, 1, 0, 4, 1, freqVal: 800, gainVal: 128); Op(p, 1, 15, 22, 1);
        p.loopoffset[1] = 1000; p.looplength[1] = 3000;
        Ins(p, 2, "noise", 1500); Op(p, 2, 0, 6, 1, gainVal: 90); Op(p, 2, 1, 8, 2, gainVal: 128); p.arrayval1value[2, 1] = 6; Op(p, 2, 2, 10, 1, val1: 1, val2: 2);
        Ins(p, 3, "pulse", 2500); Op(p, 3, 0, 5, 1, freqVal: 400, gainVal: 110, val1: 0); p.arraywidthval[3, 0] = 30;
    }

    private static void Phase3Mixer(string dir)
    {
        // 4 tracks, latching instruments, volumes, a note without an instrument yet (silent), volume 0.
        {
            var p = new Patch();
            Sources(p);
            Ins(p, 4, "mixer", 30000); Mixer(p, 4, 0, 1, 0);
            Note(p, 0, 0, 0, 25, 1, 64);
            Note(p, 0, 0, 1, 13, 2, 40);
            Note(p, 0, 0, 2, 1, 0, 64);   // no instrument on this track yet: silent
            Note(p, 0, 2, 2, 30, 3, 50);
            Note(p, 0, 4, 0, 20, 0, 32);  // latched instrument 1
            Note(p, 0, 5, 3, 36, 4, 64);
            Note(p, 0, 6, 1, 0, 3, 64);   // instrument only: latches, no trigger
            Note(p, 0, 8, 1, 24, 0, 20);  // plays the latched 3
            Note(p, 0, 9, 0, 12, 2, 0);   // volume 0
            Note(p, 0, 12, 3, 7, 1, 64);
            Note(p, 0, 15, 0, 33, 4, 48);
            Save(dir, "mixer-basic.akp", p);
        }

        // Speeds 1 / 31 / default, pattern number from gainval % 16 (17 → 1), mixer into v2 then vol.
        {
            var p = new Patch();
            Sources(p);
            p.patterns[1].Speed = 1;
            for (int r = 0; r < 16; r++) Note(p, 1, r, r & 3, 1 + (r * 5) % 36, 1 + (r % 4), 16 + r * 3);
            p.patterns[2].Speed = 31;
            Note(p, 2, 0, 0, 24, 1, 64); Note(p, 2, 1, 1, 26, 2, 64); Note(p, 2, 3, 2, 28, 4, 64);
            Ins(p, 4, "speed 1", 6000); Mixer(p, 4, 0, 1, 1);
            Ins(p, 5, "speed 31 via 17", 50000); Mixer(p, 5, 0, 2, 17); Op(p, 5, 1, 1, 1, gainVal: 200, val1: 2);
            p.patterns[3].Speed = 6;
            for (int r = 0; r < 16; r += 2) Note(p, 3, r, (r >> 1) & 3, 12 + r, 1 + ((r >> 1) % 4), 64);
            Ins(p, 6, "speed 6", 20000); Mixer(p, 6, 0, 1, 3);
            Save(dir, "mixer-speeds.akp", p);
        }

        // Ordering: a source at / after the mixer is silent; a mixer in instrument 1; chained mixers;
        // an empty (length 0) source; a clone of a mixer.
        {
            var p = new Patch();
            Ins(p, 0, "mixer in 1", 4000); Mixer(p, 0, 0, 1, 4);
            Note(p, 4, 0, 0, 24, 2, 64); Note(p, 4, 0, 1, 24, 1, 64);
            Ins(p, 1, "saw", 3000); Op(p, 1, 0, 2, 1, freqVal: 1200, gainVal: 120);
            Ins(p, 2, "mixer of 2,3,self,later", 9000); Mixer(p, 2, 0, 1, 5);
            Note(p, 5, 0, 0, 24, 2, 64);  // instrument 2 = index 1: ok
            Note(p, 5, 0, 1, 24, 3, 64);  // itself: silent
            Note(p, 5, 1, 2, 24, 4, 64);  // later: silent
            Note(p, 5, 2, 3, 24, 1, 64);  // instrument 1 (the first mixer): ok
            Note(p, 5, 3, 0, 18, 9, 64);  // empty instrument 9: silent
            Ins(p, 3, "sine", 2000); Op(p, 3, 0, 4, 1, freqVal: 600, gainVal: 128);
            Ins(p, 4, "chained mixer", 12000); Mixer(p, 4, 0, 1, 6);
            Note(p, 6, 0, 0, 24, 3, 64); Note(p, 6, 4, 1, 31, 4, 50); Note(p, 6, 8, 2, 12, 2, 64);
            Ins(p, 5, "clone of mixer", 8000); Op(p, 5, 0, 17, 1, gain: 4, gainVal: 0);
            Save(dir, "mixer-order.akp", p);
        }

        // Two mixers in one instrument (own state each), loud sum (clamping), short sources ending early,
        // every note.
        {
            var p = new Patch();
            Sources(p);
            p.patterns[7].Speed = 2;
            for (int r = 0; r < 16; r++) for (int tr = 0; tr < 4; tr++) Note(p, 7, r, tr, 1 + ((r * 4 + tr) % 36), 1 + tr, 64);
            p.patterns[8].Speed = 4;
            Note(p, 8, 0, 0, 36, 1, 64); Note(p, 8, 0, 1, 36, 2, 64); Note(p, 8, 0, 2, 36, 4, 64); Note(p, 8, 0, 3, 35, 1, 64);
            Note(p, 8, 10, 0, 1, 3, 64);
            Ins(p, 4, "two mixers", 20000);
            Mixer(p, 4, 0, 2, 7);
            Mixer(p, 4, 1, 3, 8);
            Op(p, 4, 2, 9, 1, val1: 2, val2: 3);
            Ins(p, 5, "loud", 20000); Mixer(p, 5, 3, 1, 8);
            Save(dir, "mixer-two.akp", p);
        }

        // Empty pattern (silent), and a mixer whose output feeds a filter with a loop generator.
        {
            var p = new Patch();
            Sources(p);
            Ins(p, 4, "empty pattern", 3000); Mixer(p, 4, 0, 1, 10);
            p.patterns[11].Speed = 3;
            Note(p, 11, 0, 0, 24, 1, 64); Note(p, 11, 3, 1, 19, 2, 64); Note(p, 11, 7, 2, 29, 3, 40);
            Ins(p, 5, "mixer + filter + loop", 16000);
            Mixer(p, 5, 0, 2, 11);
            Op(p, 5, 1, 15, 1, freqVal: 40, val1: 2); p.arrayval2value[5, 1] = 30;
            Op(p, 5, 15, 22, 1);
            p.loopoffset[5] = 8000; p.looplength[5] = 8000;
            Save(dir, "mixer-filter.akp", p);
        }
    }
}
