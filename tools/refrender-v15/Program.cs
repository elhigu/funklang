// funklang V1.5 oracle harness. Usage: RefRenderV15 <mode> <patch.akp>
//   render : 31 x (int32 LE length, length bytes)      — Renderer.RenderAll 8-bit samples
//   wide   : 31 x (int32 LE length, length int16 LE)   — Renderer.RenderWide 16-bit samples
//   script : ExeCreator.BuildScript text (the script.txt fed to aklang2asm)
//   save   : the .akp bytes V1.5 writes after loading the patch (PatchFile.SavePatch)
// Usage: RefRenderV15 make-fixtures <outDir>
//   writes V1.5 .akp / .aki files that exercise the V1.5 file sections (patterns, imports 9-12 +
//   ADPCM flags, bytebeat formulas, exe text), built with AmigaKlang.Core's own API and saved by
//   PatchFile.SavePatch / SaveInstrument — so the bytes are the real V1.5 writer's.
using System;
using System.IO;
using System.Text;
using AmigaKlang.Core;

internal static class Program
{
    private static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            Console.Error.WriteLine("usage: RefRenderV15 render|wide|script|save <patch.akp> | make-fixtures <outDir>");
            return 2;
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
    }
}
