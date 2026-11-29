# Oracle toolchain notes (groundtruth)

The original-tool artefacts funklang is verified against live **outside** this
repo (never commit them).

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
| `AKLANG_EXE_CREATOR` | `../AmigaKlangGUI_V1-00/exe_creator` | `synthnodes.h` + `aklang2asm.exe` |
| `AKLANG_PATCHES_DIR` | `<AMIGAKLANG_DIR>/examples/patches` | `.akp` corpus |
| `AKLANG_LOCTRO_FIXTURE` | `../AmigaKlangGUI_V1-00/loctro5 3 chippisamplea.akp` | parser + e2e fixture |
| `GROUNDTRUTH_SCRATCH` | `../reference/groundtruth-scratch` | out-of-tree oracle scratch (generated verification patches) |

Tests that need an absent dependency skip cleanly. The `tools/refrender`
Makefile reads `AKLANG_EXE_CREATOR` for the same default.
