# V1.5 sync — Phase 3 (Bytebeat 26 + Sample Mixer 25 playback) Implementation Plan

**Goal:** funklang renders, scripts and exports AmigaKlang V1.5's two new ops exactly
like V1.5 / aklang2asm 1.23: **Bytebeat (26)** fully (formula editor included) and the
**Sample Mixer (25)** for playback of patterns already in a loaded patch (no sequencer
editor, not offered in the op picker).

**Spec:** [docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](../specs/2026-11-28-amigaklang-v15-sync-design.md) §3
(and the 2026-11-29 non-goal: no pattern sequencer editor).

**Branch:** `v15/3-bytebeat-mixer`, stacked on `v15/2-file-format` (PR #6).

**Reference (read-only, outside repo):** `../reference/AmigaKlang-new-decompiled/`
- `AmigaKlang.Core/…/Bytebeat.cs` (parser, evaluator, `Sample`, `Compact`, `Examples`),
  `Renderer.cs` (case 25 `samplemixer`, case 26, `PrepareFormulas`), `Sequencer.cs`,
  `Paula.cs`, `Dsp.cs` (`ResetMixer`, `clamp`), `Validation.cs`, `ExeCreator.cs` (`BuildScript` 25/26), `Patch.cs` (`ClearSlot`).
- `aklang2asm/Aklang2Asm/Program.cs` (`BytebeatOp`, `BytebeatExpr`, `BytebeatOperand`,
  `BytebeatLabel`, `BB`, `SampleMixer`, dispatch order), `Bytebeat.cs` (same parser).
- `AmigaKlang/AmigaKlang.ImGui/MainForm.cs` (`BytebeatDefaults`, `SetBytebeatFormula`,
  `ShowBytebeat`, `ComboBoxFunction_SelectionChangeCommitted`), `AmigaKlang.ImGui.Ui/Help.cs`.

## Global constraints

- Red test first for every behaviour; commit per task (Co-Authored-By line), explicit paths, no `.akp`/`.aki`.
- Oracle suites `skipIf` the harness / fixtures / mono are absent. Fixtures live outside the repo.
- Existing akgen fixtures must not change when refreezing.
- Help modal + CHANGELOG `[Unreleased]` in the same commit as each UX change.
- Gate before the PR: `npm run typecheck`, `npx vitest run` (perf flake → rerun alone), `npm run build`.

## Task 1: Oracle — bytebeat mode + V1.5-built fixtures

**Files:** `tools/refrender-v15/Program.cs`, `tools/refrender-v15/README.md`, `tests/_helpers/refrender-v15.ts`.

- `RefRenderV15 bytebeat <formulas.txt>`: per line, V1.5 `Bytebeat.TryParse` → error text, or the
  parsed tree (prefix form, after V1.5's constant folding) + `Eval` for t = 0..65535, plus `Compact`.
- `make-fixtures` adds V1.5-built patches: `bytebeat-*.akp` (the six examples, ternaries, x/0, x%0,
  shifts ≥ 16, hex, unary ops, constant folding, var gain, gain 0/1/64/127/128, invalid formula,
  empty formula) and `mixer-*.akp` (4 tracks, speeds 1/6/31, volumes 0..64, notes 1..36, instrument
  latching, a source at / after the mixer instrument, empty sources, chained mixers, a mixer in
  instrument 1, two mixers in one instrument, a looped source).

## Task 2: Bytebeat parser + evaluator

**Files:** `src/dsp/bytebeat.ts` (new), `tests/dsp/bytebeat-parser.test.ts`.

Port of V1.5 `Bytebeat.cs`: tokenizer (`char.IsLetterOrDigit` / `IsWhiteSpace` semantics), precedence
levels, `?:`, unary `- ~ ! +`, decimal / hex literals (incl. .NET `int.TryParse` hex warts),
constant folding in `Make`, error messages with positions, max 120 chars, `Compact`, `sample()`.
Verified against the oracle mode over hand-written + generated formulas (trees, evals, errors).

## Task 3: DSP op 26

**Files:** `src/dsp/ops/bytebeat.ts`, `src/dsp/ops/index.ts`, `src/dsp/engine.ts` (per-slot parsed formula,
cache key includes the formula), `tests/dsp/bit-exact.test.ts` (stop skipping 26), `tests/dsp/unported-ops.test.ts`.

## Task 4: DSP op 25 (Sample Mixer)

**Files:** `src/dsp/ops/samplemixer.ts`, `src/dsp/sequencer.ts` (Paula rates, `RowLength`, `NoteStep`, `Events`),
`src/dsp/state.ts`, `src/dsp/types.ts`, `src/dsp/engine.ts` (sources = earlier results' bytes; cache key covers
the pattern + source results), bit-exact over the mixer fixtures.

## Task 5: dan-script 25 / 26

**Files:** `src/codegen/emit-inst.ts`, `tests/codegen/dan-script-v15.test.ts` (stop skipping 25/26).

## Task 6: akgen `BytebeatOp` + `SampleMixer`

**Files:** `src/asm/akgen/ops.ts` (dispatch order of 1.23: `bytebeat(` first, `samplemixer(` before
`imported_sample(`), `tests/asm/akgen/cases.ts` (bytebeat operator cases, mixer cases), fixtures via
`freeze.ts` (mono), `check-real.ts` stops skipping 25/26.

## Task 7: Patch rules

**Files:** `src/patch/validation.ts` (V1.5 `SlotError` for 25/26 + `slotError` text), `src/patch/clone-graph.ts`
(mixer pattern sources are dependencies), `src/patch/model.ts` (`moveInstrument` re-points pattern
instrument numbers), `src/schema/op-metadata.ts` (26 enabled with V1.5 defaults: formula
`t*(t>>5|t>>8)`, gain 128; formula cleared when the op changes away from 26; 25 hidden from the
picker, pattern shown read-only).

V1.5 has no instrument move/reorder, so there is no upstream code to mirror for re-pointing; funklang's
reorder re-points pattern instrument numbers with the same old→new map it uses for clone sources
(never resetting them — a pattern is shared, so there is no single owner to validate against; the
mixer slot turns red instead when the pattern now names a later instrument).

## Task 8: UI, help, docs, PR

- Bytebeat slot: formula text input (Enter / blur applies, V1.5 trims + caps at 120), examples
  dropdown (V1.5 `Bytebeat.Examples`), error line (`Error: …`) under it; the instrument row turns red.
- Sample Mixer slot: read-only `pattern NN` + V1.5's info (speed, length in samples, instruments used).
- op picker: bytebeat enabled; samplemixer not listed.
- Help modal, CHANGELOG `[Unreleased]`, `docs/klang-behavior.md`, `docs/architecture.md`.
- Gate, push, `gh pr create --base v15/2-file-format --head v15/3-bytebeat-mixer`.
