# Oracle toolchain notes (groundtruth)

The original-tool artefacts funklang is verified against live **outside** this
repo (never commit them).

## The oracles (AmigaKlang V1.5)

| What | Oracle | How |
|---|---|---|
| Audio (8-bit and 16-bit), `script.txt`, `.akp` save | the real V1.5 `AmigaKlang.Core.dll` | `tools/refrender-v15` (.NET 8): `npm run oracle:build`, then `tests/_helpers/refrender-v15.ts` |
| C export (compiled) | host C compiler + the two above | `tests/codegen/c-export-native.test.ts` compiles every patch's C (`-std=c99 -pedantic -Werror`) and compares with `src/dsp` and V1.5; skips without a compiler (frozen checksums in `tests/codegen/fixtures/c-export-checksums.json` guard then; refreeze with `UPDATE_C_CHECKSUMS=1`, widen the fuzz with `C_EXPORT_FUZZ=400`) |
| Generated asm (text + bytes) | `aklang2asm.exe` 1.23 under `mono` | `groundtruth/harness/asm-bin.ts`; refreeze with `PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/freeze.ts`, sweep with `…/check-real.ts` |

`AmigaKlang.Core.dll` comes out of the V1.5 single-file `AmigaKlang.exe` bundle
(`../reference/AmigaKlang-new-decompiled/unbundle.py`); the decompiled V1.5 sources
used as reading material are next to it. V1.5 verification patches are generated with
`npx tsx groundtruth/tools/gen-verification-patches.ts --set v15`.

## Locating external dependencies

funklang lives as a sibling of the original AmigaKlang projects (e.g. under
`~/projects/AMIGA/`). Everything outside this repo — the patch corpus, the
`exe_creator` toolchain, the `loctro5` fixture, oracle scratch output — is
resolved through [`tools/external-paths.ts`](../tools/external-paths.ts), which
defaults to sibling-relative locations and accepts env-var overrides so the tree
can be relocated without editing code:

| Env var | Default (relative to repo) | Used for |
|---|---|---|
| `AMIGAKLANG_DIR` | `../AmigaKlang` | GUI source oracle + `examples/patches` corpus |
| `AKLANG2ASM_DIR` | `../AKlang2ASM` | Aklang2Asm source oracle |
| `AKLANG_EXE_CREATOR` | `../AmigaKlangGUI_V1-00/exe_creator` | the V1.00 toolchain (historical) |
| `AKLANG_V15_DIR` | `../AmigaKlang_2026-11` | the V1.5 release (examples, `exe_creator/aklang2asm.exe` 1.23) |
| `AKLANG_V15_CORE_DLL` | `../reference/AmigaKlang-v15-bundle/AmigaKlang.Core.dll` | audio / script / save oracle |
| `AKLANG2ASM_V123_EXE` | `<AKLANG_V15_DIR>/exe_creator/aklang2asm.exe` | asm oracle |
| `CC` | `gcc` / `cc` / `clang` on PATH, else the newest nix-store gcc-wrapper | C compiler for the C export's native check (`CC=/nonexistent` = none) |
| `DOTNET` | `dotnet` on PATH, else nix store | .NET 8 SDK for the harness |
| `AKLANG_PATCHES_DIR` | `<AMIGAKLANG_DIR>/examples/patches` | `.akp` corpus |
| `AKLANG_LOCTRO_FIXTURE` | `../AmigaKlangGUI_V1-00/loctro5 3 chippisamplea.akp` | parser + e2e fixture |
| `GROUNDTRUTH_SCRATCH` | `../reference/groundtruth-scratch` | out-of-tree oracle scratch (generated verification patches) |

Tests that need an absent dependency skip cleanly.
