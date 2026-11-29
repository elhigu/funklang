# V1.5 sync — Phase 4 (sample library + ADPCM) Implementation Plan

**Goal:** funklang imports samples into the 12 V1.5 import slots from a phone-friendly
**SAMPLES** popup (any browser-decodable audio or `.raw`, channel select, target rate, trim
in the wave view, ▶ / Space preview, Save / Clear / ADPCM), and plays, scripts and exports
ADPCM imports exactly like AmigaKlang V1.5 / aklang2asm 1.23.

**Spec:** [docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](../specs/2026-11-28-amigaklang-v15-sync-design.md) §4.

**Branch:** `v15/4-sample-library`, stacked on `v15/3-bytebeat-mixer` (PR #7).

**Reference (read-only, outside repo):** `../reference/AmigaKlang-new-decompiled/`
- `AmigaKlang.Core/…/Adpcm.cs` (State.Next, Encode with 2-sample look-ahead `Cost`, Decode, DecodeWide),
  `Renderer.cs` (`PrepareImports`, `ImportData`, `ImportValue`, case 20), `Patch.cs`
  (`UsesAdpcm`, `StoredImportLength`, `TotalStoredImportLength`, `ClearImport`),
  `ExeCreator.cs` (`BuildImportedSamples`, `DeltaEncode`), `Wav.cs` (`Read`, `To8Bit`),
  `PatchFile.cs` (`RenameImport`).
- `AmigaKlang/AmigaKlang.ImGui/MainForm.cs` (`buttonImportSample_Click`, `MaxImportLength` 65535,
  `buttonClearImportSample_Click`, the 32767 total check).
- `aklang2asm/Aklang2Asm/Program.cs` (imports line parse, ext-address branch in `Main`,
  `ImportedSample` / `ImportedSampleAdpcm`, `AdpcmCode`, epilogue order).

## Global constraints

- Red test first for every behaviour; commit per task (Co-Authored-By line), explicit paths, no `.akp`/`.aki`/`.wav`.
- Oracle suites `skipIf` the harness / fixtures / mono are absent. Fixtures live outside the repo.
- Existing akgen fixtures must not change when refreezing.
- Help modal + CHANGELOG `[Unreleased]` in the same commit as each UX change.
- Gate before the PR: `npm run typecheck`, `npx vitest run` (perf flake → rerun alone), `npm run build`.

## Task 1: Oracle — `adpcm` / `isamp` modes + ADPCM fixtures

**Files:** `tools/refrender-v15/Program.cs`, `tools/refrender-v15/README.md`, `tests/_helpers/refrender-v15.ts`.

- `RefRenderV15 adpcm <cases.bin>`: per case (int32 length + bytes) → `Adpcm.Encode`, `Decode`, `DecodeWide`.
- `RefRenderV15 isamp <patch.akp>`: `ExeCreator.BuildImportedSamples` (the `Isamp.raw` bytes).
- `make-fixtures` adds `adpcm-*.akp`: several ADPCM slots, mixed with delta slots, > 8 slots, odd
  lengths, length 1 / 2, an ADPCM slot past a 32 KB delta offset, a clone of an ADPCM instrument.

## Task 2: ADPCM codec

**Files:** `src/dsp/adpcm.ts` (new), `tests/dsp/adpcm.test.ts`.

Port of `Adpcm.cs` (Yamaha-style step table, step 127..24576, exhaustive 16-nibble choice by
squared error with a 2-sample look-ahead and its exact pruning order). Byte-exact vs the oracle
over random / edge inputs (silence, full-scale square, ramps, noise, odd lengths, length 0/1),
plus a frozen digest so CI without the oracle still guards it.

## Task 3: DSP — ADPCM imports play decoded

**Files:** `src/dsp/engine.ts` (per-slot playback data: `Decode(Encode(data))` for ADPCM slots,
memoised by data identity; cache key covers the flag), `tests/dsp/bit-exact.test.ts` (drop the
Phase-2 ADPCM exclusion), `tests/dsp/imported_sample.test.ts`.

## Task 4: akgen — ADPCM imports byte-exact with 1.23

**Files:** `src/asm/akgen/framework.ts` (per-slot `lea off(a2),a6 / move.l a6,AK_ExtSmpAddr+4k(a5)`
branch, `move.w #<delta>-1,d7`, `AdpcmCode` after `ClearVarsCode` when used), `src/asm/akgen/ops.ts`
(`importedSampleAdpcm`), `src/asm/akgen/state.ts` (`usedAdpcm`), `tests/asm/akgen/cases.ts`
(ADPCM cases), fixtures via `freeze.ts`, `check-real.ts` stops skipping ADPCM.

## Task 5: External sample data (`Isamp.raw`)

**Files:** `src/asm/isamp.ts` (new: V1.5 `BuildImportedSamples` — delta-coded non-ADPCM slots
first, one running delta across slots, then the ADPCM blobs), `src/ui/code-export-modal.ts`
(⬇ Isamp.raw next to ⬇ .bin when the patch has imports), `docs/bin-format.md`, tests vs oracle.

## Task 6: Import budget

**Files:** `src/patch/queries.ts` (`storedImportLength`, `totalStoredImportLength`, `IMPORT_BUDGET`
32767, `MAX_IMPORT_LENGTH` 65535), `src/patch/chip-ram.ts` (imports count stored size),
`src/ui/size-breakdown-modal.ts` label.

## Task 7: Sample import pipeline (pure)

**Files:** `src/ui/sample-import.ts` (new) + `tests/ui/sample-import.test.ts`.

- Decode: WAV parsed in-house (V1.5 `Wav.Read` formats, keeps the file's rate and channels,
  no browser resampling); anything else via `decodeAudioData` on an `OfflineAudioContext`;
  `.raw` = 8-bit signed at the C-3 rate (V1.5 reads raw bytes as-is).
- Channel: left / right / mixed (mean of all channels, like V1.5).
- Rate: windowed-sinc resampler (band-limited when lowering the rate); identity when the
  target equals the source rate (= V1.5's no-resampling import). Pitch / speed at C-3 shown.
- 8-bit: V1.5 `Wav.To8Bit` (`round(v·128)` away from zero, clamped).
- Trim clamp: length ≥ 2 and even, ≤ min(65535, budget left for the slot — ADPCM counts half).

## Task 8: Wave view trim handles

**Files:** `src/ui/wave-viewer.ts` (optional trim mode: start + end handles, mouse + one-finger
touch drag, clamp callback), `tests/ui/wave-viewer-trim.test.ts`.

## Task 9: SAMPLES popup

**Files:** `src/ui/sample-library-modal.ts` (new), `src/patch/model.ts` (`setImport`,
`setImportAdpcm`, `clearImport` — undoable, emit a structure event), `src/ui/app.ts` (menu item),
`src/ui/styles.css`, `src/schema/op-metadata.ts` (op 20 supported), `src/ui/help-modal.ts`,
`README.md` Limitations, `CHANGELOG.md`, `docs/klang-behavior.md`, `tests/ui/sample-library-modal.test.ts`.

Slot list (name, length, ADPCM, budget used / 32767); Load; channel; rate; trim; ▶ / Space plays the
trimmed range at the C-3 rate (ADPCM-decoded when on); Save with an editable name; Clear; ADPCM toggle.

## Task 10: e2e + PR

Playwright flow (load a generated WAV, trim, save, the op picker offers the slot), gate, push,
`gh pr create --base v15/3-bytebeat-mixer --head v15/4-sample-library`.
