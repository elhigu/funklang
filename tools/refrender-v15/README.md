# refrender-v15 — the AmigaKlang V1.5 oracle (dev only)

A tiny .NET 8 console app that loads a patch into the **real** V1.5
`AmigaKlang.Core.dll` and prints what the upstream editor computes:

| mode | output |
|------|--------|
| `render` | `Renderer.RenderAll` 8-bit samples: 31 × (int32 LE length, bytes) |
| `wide` | `Renderer.RenderWide` 16-bit samples: 31 × (int32 LE length, int16 LE…) |
| `script` | `ExeCreator.BuildScript` — the `script.txt` aklang2asm consumes |
| `save` | `PatchFile.SavePatch` after loading — the `.akp` bytes V1.5 writes |

The DLL is extracted from the V1.5 single-file `AmigaKlang.exe` bundle and is
**never committed**. Its location comes from `tools/external-paths.ts`
(`AKLANG_V15_CORE_DLL`, default `../reference/AmigaKlang-v15-bundle/`).

Build: `npm run oracle:build` (needs a .NET 8 SDK: `DOTNET`, `dotnet` on PATH,
or a nix-store `dotnet-sdk-wrapped-8*`). Tests that need it skip when
`tools/refrender-v15/out/RefRenderV15.dll` is absent.
