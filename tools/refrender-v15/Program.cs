// funklang V1.5 oracle harness. Usage: RefRenderV15 <mode> <patch.akp>
//   render : 31 x (int32 LE length, length bytes)      — Renderer.RenderAll 8-bit samples
//   wide   : 31 x (int32 LE length, length int16 LE)   — Renderer.RenderWide 16-bit samples
//   script : ExeCreator.BuildScript text (the script.txt fed to aklang2asm)
//   save   : the .akp bytes V1.5 writes after loading the patch (PatchFile.SavePatch)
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
            Console.Error.WriteLine("usage: RefRenderV15 render|wide|script|save <patch.akp>");
            return 2;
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
