# V1.5 sync — Phase 2 (file format: V1.5 `.akp` / `.aki`) Implementation Plan

**Goal:** funklang reads and writes AmigaKlang V1.5's tagged `.akp` sections
(`AKSQ` patterns, `AKIM` imports 9–12 + ADPCM flags, `AKBB` bytebeat formulas,
`AKTX` exe text) and the `.aki` `AKBB` tail losslessly, models 12 import slots,
and keeps the dan-script, akgen and DSP byte-/bit-exact when imports 9–12 are used.

**Spec:** [docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](../specs/2026-11-28-amigaklang-v15-sync-design.md) §2.

**Branch:** `v15/2-file-format`, stacked on `v15/1-fidelity` (PR #3).

**Reference (read-only, outside repo):** `../reference/AmigaKlang-new-decompiled/AmigaKlang.Core/AmigaKlang.Core/`
`PatchFile.cs`, `Patch.cs`, `Pattern.cs`, `Cell.cs`, `ExeCreator.cs`, `Renderer.cs`;
aklang2asm 1.23 `../reference/AmigaKlang-new-decompiled/aklang2asm/Aklang2Asm/Program.cs`.

## Global constraints

- Gate per task: `npm run typecheck`, `npx vitest run` (perf flake → rerun alone), `npm run build` before the PR.
- Red test first for every behaviour. Commits end with the Co-Authored-By line. No `.akp`/`.aki` committed.
- Oracle suites `skipIf` the harness / fixtures are absent. Fixtures live outside the repo.
- Ops 25 (samplemixer) / 26 (bytebeat) stay unsupported until Phase 3; ADPCM decode/codegen is Phase 4.

## Task 1: V1.5-written fixtures (harness `make-fixtures` mode)

**Files:** `tools/refrender-v15/Program.cs`, `tools/external-paths.ts` (`v15FormatFixturesDir()` =
`<groundtruthScratch>/v15-format`), `tests/_helpers/refrender-v15.ts` (`makeV15Fixtures(dir)`,
`v15FormatFixtures()`), `tools/refrender-v15/README.md`.

`RefRenderV15 make-fixtures <outDir>` builds patches with AmigaKlang.Core's own API and writes them
with `PatchFile.SavePatch` / `SaveInstrument` (so the bytes come from the real V1.5 writer):

| file | exercises |
|---|---|
| `all-sections.akp` | every section: patterns, imports 9–12 + ADPCM flags, bytebeat formulas, exe text |
| `patterns.akp` | `AKSQ` only (non-default speed, notes, volumes) |
| `imports12.akp` | imports 1–12 with data (no ADPCM), op 20 reading slots 1–12 — the render/akgen case |
| `import-name-only.akp` | `AKIM` written only because slot 9 was renamed |
| `adpcm.akp` | `AKIM` written only because of an ADPCM flag on slot 3 |
| `formulas.akp` | `AKBB` only |
| `exetext.akp` | `AKTX` only (non-ASCII + multi-line) |
| `bytebeat.aki` | `.aki` with `AKBB` tail, saved from instrument 4 |
| `plain.aki` | `.aki` without tail (668 bytes) |

The helper runs the harness once per test process into the fixtures dir (idempotent).

## Task 2: Patch model

**Files:** `src/patch/types.ts`, `src/patch/queries.ts`, `tests/patch/sections-model.test.ts`.

- `N_IMPORTS = 12`, `N_LEGACY_IMPORTS = 8`; `ImportedSample.adpcm: boolean`;
  default import name `Sample_<n>` (V1.5 `DefaultImportName`) in `emptyPatch`.
- `Patch.patterns: Pattern[16]` (`speed`, `rows[16][4]` of `{note, instrument, volume}`), `Patch.exeText`
  (default `DEFAULT_EXE_TEXT`), `Slot.formula?: string` (travels with the slot like V1.5 `SwapSlots`).
- Predicates ported from `Patch.cs`: `hasPatternData`, `usesAdpcm`, `usesImportExtensions`, `hasBytebeat`.

## Task 3: `.akp` sections

**Files:** `src/fileio/sections.ts` (new), `src/fileio/akp.ts`, `tests/fileio/akp-sections.test.ts`.

- Reader: after the legacy 8 imports, loop tags until EOF; unknown tag →
  `Error, unknown data after the imported samples`; version > 1 → `This patch needs a newer AmigaKlang (… format N)`.
  Load clamps (`ReadPatterns`): speed 1..31, note ≤ 36 else 0, instrument ≤ 31 else 0, volume ≤ 64.
  Formulas stored on the slot at (instrument, disk slot) when `< 31` / `< 16`.
- Writer: sections in order `AKSQ`, `AKIM`, `AKBB`, `AKTX`, each only when V1.5 writes it.
- Tests: unit (red first) + every V1.5 fixture byte-identical after parse → serialize; funklang-built
  sections → V1.5 load → save identical (V1.5 reads them the same); existing V1.00 corpus tests stay green.

## Task 4: `.aki` `AKBB` tail

**Files:** `src/fileio/aki.ts`, `src/ui/app.ts` (pass the instrument index), `tests/fileio/aki.test.ts`.

- `parseAki` accepts ≥ 668 bytes; a tail must start with `AKBB` (else "wrong file or corrupted"),
  then V1.5 `ReadFormulas` with the instrument forced to the loaded one.
- `serializeAki(ins, index = 0)` appends `AKBB` when a bytebeat slot exists (instrument byte = `index`).
- Fixture round-trip for `bytebeat.aki` / `plain.aki`.

## Task 5: dan-script with 12 imports

**Files:** `src/codegen/emit-inst.ts`, `tests/codegen/dan-script-v15.test.ts`.

12 import lengths when `usesImportExtensions`, `a` suffix for `usesAdpcm` slots; run the V1.5
equality test over the format fixtures (files with ops 25/26 skipped — Phase 3).

## Task 6: akgen > 8 external samples

**Files:** `src/asm/akgen/{index,state,framework}.ts`, `tests/asm/akgen/{cases,check}.ts`, fixtures.

Port `externalSlots = max(8, count)` into the `.ExtSmpAdrLoop` count and `VarsCode` (`rs.l` + `dc.l`
rows); parse the `a` suffix like 1.23 (flag + `(n+1)/2` total) but leave the ADPCM codegen
(Main ADPCM address branch, `ImportedSampleAdpcm`, `AdpcmCode`) for Phase 4. New frozen cases
`imports12`, `imports9`. Refreeze with mono; sweep `check-real.ts`.

## Task 7: DSP imports 9–12 + ops 25/26 unsupported

**Files:** `src/dsp/ops/index.ts`, `src/schema/op-metadata.ts`, `src/codegen/emit-inst.ts` (OPNAME already has 25/26),
`tests/dsp/bit-exact.test.ts`, `tests/schema/*`.

- bit-exact runs the format fixtures; instruments that use op 25/26 (Phase 3) or read an ADPCM-flagged
  import (Phase 4) are skipped with that reason.
- op-metadata entries for 25/26 `unsupported: true`; DSP registers both as silent.

## Task 8: UI, help, changelog, PR

- Import picker lists 12 slots, an empty slot reads `(empty)`. Help modal + CHANGELOG `[Unreleased]`.
- Gate, push, `gh pr create --base v15/1-fidelity --head v15/2-file-format`.
