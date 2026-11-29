# refrender-v15 — the AmigaKlang V1.5 oracle (dev only)

A tiny .NET 8 console app that loads a patch into the **real** V1.5
`AmigaKlang.Core.dll` and prints what the upstream editor computes:

| mode | output |
|------|--------|
| `render` | `Renderer.RenderAll` 8-bit samples: 31 × (int32 LE length, bytes) |
| `wide` | `Renderer.RenderWide` 16-bit samples: 31 × (int32 LE length, int16 LE…) |
| `script` | `ExeCreator.BuildScript` — the `script.txt` aklang2asm consumes |
| `save` | `PatchFile.SavePatch` after loading — the `.akp` bytes V1.5 writes |
| `isamp` | `ExeCreator.BuildImportedSamples` — the `Isamp.raw` bytes (delta-coded non-ADPCM imports, then the ADPCM blobs) |
| `wavout` | `Wav.WriteInstrument` per instrument: 31 × (int32 LE length, the `.wav` bytes V1.5's *Save actual sample* / *Export all WAVs* writes) |
| `mod <patch.akp> [src.mod]` | `ModFile.WithSamples` — *Export samples to amiga mod*: a new module, or `src.mod` with its samples replaced; `ERROR <message>` + exit 3 on V1.5's `PatchFormatException` |
| `xm <patch.akp> [src.xm]` | `XmFile.WithSamples` over `Renderer.RenderWide` — *Export samples to XM* (16 bit): new, or `src.xm` with its samples replaced; errors as for `mod` |
| `latin1 x` | `Encoding.Latin1.GetBytes` of every BMP character above U+00FF that does not become `?` (`hex=byte`), plus a surrogate pair and a lone surrogate — .NET's best-fit table the XM names go through |
| `wav <file.wav>` | `Wav.Read(file).Data` — the 8-bit samples V1.5's *Import sample* stores for a WAV (all channels mixed, no resampling) |
| `adpcm <cases.bin>` | per 8-bit input (`cases.bin` = int32 count, then int32 length + bytes each): `Adpcm.Encode` (int32 byte count + packed bytes), `Adpcm.Decode` (length bytes), `Adpcm.DecodeWide` (length int16 LE) |
| `bytebeat <formulas.json>` | per formula of a JSON string array: `Bytebeat.TryParse` (the folded tree in prefix form, or the error), `Bytebeat.Compact`, and `Eval` for t = 0..65535 |
| `make-fixtures <outDir>` | writes `.akp` / `.aki` files that use the V1.5 file sections (patterns, imports 9–12 + ADPCM flags, bytebeat formulas, exe text) and the V1.5 ops (`bytebeat-*.akp`: the examples, every operator, gains, refused formulas; `mixer-*.akp`: Sample Mixer patterns — tracks, speeds, volumes, notes, sources at/after the mixer, chained mixers; `adpcm-*.akp`: ADPCM imports mixed with delta slots, all 12 slots, ADPCM only, 1–3 sample slots, an ADPCM slot behind 40000 delta bytes, a clone of an ADPCM instrument), built with the Core API and saved by `PatchFile.SavePatch` / `SaveInstrument` |

The DLL is extracted from the V1.5 single-file `AmigaKlang.exe` bundle and is
**never committed**. Its location comes from `tools/external-paths.ts`
(`AKLANG_V15_CORE_DLL`, default `../reference/AmigaKlang-v15-bundle/`).

`npm run oracle:build` also runs `make-fixtures` into `tools/external-paths.ts`
`v15FormatFixturesDir()` (`AKLANG_V15_FORMAT_FIXTURES`, default
`../reference/groundtruth-scratch/v15-format/`, outside the repo).

Build: `npm run oracle:build` (needs a .NET 8 SDK: `DOTNET`, `dotnet` on PATH,
or a nix-store `dotnet-sdk-wrapped-8*`). Tests that need it skip when
`tools/refrender-v15/out/RefRenderV15.dll` is absent.
