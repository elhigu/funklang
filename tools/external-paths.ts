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
import { existsSync, readdirSync } from 'node:fs';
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

/** Out-of-tree scratch for oracle output (e.g. generated verification patches),
 *  kept outside every repo scanner's root. */
export const groundtruthScratch = (): string =>
  env('GROUNDTRUTH_SCRATCH') ?? join(SIBLINGS, 'reference', 'groundtruth-scratch');

export const hasCorpus = (): boolean => existsSync(corpusDir());
export const hasLoctro = (): boolean => existsSync(loctroFixture());
export const hasExeCreator = (): boolean => existsSync(exeCreatorDir());

/** The AmigaKlang V1.5 release folder (examples, exe_creator with aklang2asm 1.23). */
export const v15Dir = (): string => env('AKLANG_V15_DIR') ?? join(SIBLINGS, 'AmigaKlang_2026-11');

/** The REAL V1.5 AmigaKlang.Core.dll, extracted from the release's single-file bundle. */
export const v15CoreDll = (): string =>
  env('AKLANG_V15_CORE_DLL') ?? join(SIBLINGS, 'reference', 'AmigaKlang-v15-bundle', 'AmigaKlang.Core.dll');

/** The V1.5 release's example ProTracker songs (`examples/songs/*.mod`), inputs for the
 *  "export samples into an existing .mod" oracle checks. */
export const v15SongsDir = (): string => env('AKLANG_V15_SONGS_DIR') ?? join(v15Dir(), 'examples', 'songs');

/** The V1.5 release's example patches (`examples/patches/*.akp`). */
export const v15PatchesDir = (): string => join(v15Dir(), 'examples', 'patches');

/** aklang2asm 1.23 (shipped with V1.5), run under mono by the asm oracle. */
export const aklang2asmV123Exe = (): string =>
  env('AKLANG2ASM_V123_EXE') ?? join(v15Dir(), 'exe_creator', 'aklang2asm.exe');

/** Generated V1.5 verification patches (outside the repo; see gen-verification-patches --set v15). */
export const v15VerificationDir = (): string => join(groundtruthScratch(), 'v15-verification');

/** V1.5-written .akp / .aki files exercising the V1.5 file sections — written by the real V1.5
 *  writer (`RefRenderV15 make-fixtures`, run by `npm run oracle:build`), outside the repo. */
export const v15FormatFixturesDir = (): string =>
  env('AKLANG_V15_FORMAT_FIXTURES') ?? join(groundtruthScratch(), 'v15-format');

export const hasV15Core = (): boolean => existsSync(v15CoreDll());

/** A .NET 8 SDK `dotnet`: $DOTNET, else PATH, else the newest nix-store dotnet-sdk-wrapped-8*. */
export function dotnetBin(): string | undefined {
  const fromEnv = env('DOTNET');
  if (fromEnv) return fromEnv;
  for (const dir of (process.env.PATH ?? '').split(':')) {
    if (dir && existsSync(join(dir, 'dotnet'))) return join(dir, 'dotnet');
  }
  try {
    const hits = readdirSync('/nix/store').filter((n) => /-dotnet-sdk-wrapped-8[\d.]*$/.test(n)).sort();
    const last = hits[hits.length - 1];
    if (last && existsSync(join('/nix/store', last, 'bin', 'dotnet'))) return join('/nix/store', last, 'bin', 'dotnet');
  } catch { /* no nix store */ }
  return undefined;
}
