// Central resolver for funklang's *external* sibling-project dependencies.
//
// funklang is developed as a sibling of the original AmigaKlang projects under
// a shared parent dir (e.g. ~/projects/AMIGA/). These artifacts are NOT part of
// this repo:
//   - the `.akp` patch corpus (AmigaKlang/examples/patches),
//   - the original C# sources used as codegen oracles (AmigaKlang, AKlang2ASM),
//   - the gitignored `exe_creator` m68k toolchain — the C `synthnodes.h` DSP
//     oracle + the prebuilt `aklang2asm.exe` — extracted from the AmigaKlangGUI
//     v1.00 release zip.
//
// Each path below resolves to a sibling-relative default but can be overridden
// with an env var, so the tree can be relocated without editing code. Consumers
// that hard-depend on a missing artifact should skip cleanly (see has* helpers).
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

// tools/ -> funklang repo root -> the shared sibling parent (e.g. .../AMIGA).
const REPO_ROOT = resolve(import.meta.dirname, '..');
const SIBLINGS = resolve(REPO_ROOT, '..');

const env = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.length > 0 ? v : undefined;
};

/** Original AmigaKlang GUI source repo (Form1.cs codegen oracle, example patches). */
export const amigaKlangDir = (): string => env('AMIGAKLANG_DIR') ?? join(SIBLINGS, 'AmigaKlang');

/** Aklang2Asm converter source repo (Program.cs codegen oracle). */
export const aklang2asmDir = (): string => env('AKLANG2ASM_DIR') ?? join(SIBLINGS, 'AKlang2ASM');

/** The gitignored exe_creator toolchain extracted from the v1.00 release zip
 *  (C `synthnodes.h` DSP oracle + prebuilt `aklang2asm.exe`). */
export const exeCreatorDir = (): string =>
  env('AKLANG_EXE_CREATOR') ?? join(SIBLINGS, 'AmigaKlangGUI_V1-00', 'exe_creator');

/** Prebuilt aklang2asm.exe (run under wine/mono by the asm harness). */
export const aklang2asmExe = (): string => env('AKLANG2ASM_EXE') ?? join(exeCreatorDir(), 'aklang2asm.exe');

/** The `.akp` patch corpus used by the parser + bit-exact suites. */
export const corpusDir = (): string =>
  env('AKLANG_PATCHES_DIR') ?? join(amigaKlangDir(), 'examples', 'patches');

/** The chip-sample `loctro5` fixture (extra patch for parser + e2e tests).
 *  Ships loose in the v1.00 release root, not the example-patches corpus. */
export const loctroFixture = (): string =>
  env('AKLANG_LOCTRO_FIXTURE') ?? join(SIBLINGS, 'AmigaKlangGUI_V1-00', 'loctro5 3 chippisamplea.akp');

/** Out-of-tree scratch for the wine compile sandbox (its dosdevices/z: -> /
 *  symlink must stay outside every repo scanner's root). */
export const groundtruthScratch = (): string =>
  env('GROUNDTRUTH_SCRATCH') ?? join(SIBLINGS, 'reference', 'groundtruth-scratch');

export const hasCorpus = (): boolean => existsSync(corpusDir());
export const hasLoctro = (): boolean => existsSync(loctroFixture());
export const hasExeCreator = (): boolean => existsSync(exeCreatorDir());
