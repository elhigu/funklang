# V1.5 sync — Phase 5a (sample-file exports + test .mod) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** EXPORT writes the rendered instruments as WAV (current / all), XM (new or into an uploaded XM),
ProTracker `.mod` (new or into an uploaded `.mod`) byte-exact with AmigaKlang V1.5's writers, plus a
funklang-only **test `.mod`** that plays every instrument once (loops twice) at C-3.

**Architecture:** Pure writers in `src/codegen/` (`wav.ts`, `xm.ts`, `mod.ts`, `test-mod.ts`, `zip.ts`) that take
the patch plus rendered samples; a new whole-patch 16-bit pass `renderPatchWide` in `src/dsp/engine.ts`
(V1.5 `Renderer.RenderWide`: the ops that read other instruments / imports switch to their 16-bit paths);
the EXPORT panel gets a "Samples" section. Every writer is checked against the real `AmigaKlang.Core.dll`
through new `tools/refrender-v15` modes, and frozen sha256 digests of synthetic in-code patches guard CI
without the oracle.

**Tech Stack:** TypeScript (strict), Vitest, .NET 8 oracle harness, Playwright.

**Spec:** [docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](../specs/2026-11-28-amigaklang-v15-sync-design.md) §5 (Exports), minus the asm targets (Phase 5b, another branch).

**Branch:** `v15/5-exports`, stacked on `v15/4-sample-library` (PR #8).

**Reference (read-only, outside repo):** `../reference/AmigaKlang-new-decompiled/AmigaKlang.Core/AmigaKlang.Core/`
`Wav.cs` (`Write`, `WriteInstrument`, `ExportRate` = `Paula.Rate(0,3)` = 16574), `ModFile.cs` (`IsMK`, `IsMKBang`,
`SongLength`, `WriteSampleHeaders`, `NewModule`, `WithSamples`), `XmFile.cs` (`WithSamples`, `Parse`, `NewModule`,
`InstrumentHeader`, `EmptyInstrumentHeader`, `NewSampleHeader`, `Delta16`), `Renderer.cs` (`RenderWide`, the
`sample16 != null` branches of cases 17 / 18 / 20 / 25 and `loopgen`), `Patch.cs` (`UsesLoopGenerator`,
`HighestInstrument`, `NumberOfInstruments`, `TotalSampleLength`). Call sites: `AmigaKlang.ImGui/MainForm.cs`
`toolStripMenuItemSaveSample_Click`, `exportAllWavs_Click`, `toolStripMenuItemExport_Click`, `exportXm_Click`.

## Global Constraints

- Red test first for every behaviour and every bug; commit per task with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Byte-exact with the V1.5 Core DLL for WAV, XM, `.mod` (new + into existing) and the wide render; frozen digests so the tests still guard when the oracle is absent (`describe.skipIf(!hasRefrenderV15())`).
- No `.akp` / `.aki` / `.mod` / `.xm` / `.wav` files added to git (`.gitignore` gains `*.mod`, `*.xm`, `*.wav`; the already-tracked `groundtruth/fixtures/*.mod` stay). Inputs for "into existing" tests are synthetic (built in code into a tmp dir) or read from the V1.5 release's `examples/songs/` outside the repo.
- Do not touch `src/asm/akgen/**`; keep `src/ui/code-export-modal.ts`, `help-modal.ts`, `CHANGELOG.md` edits additive (the 5b branch edits them too).
- Help modal + CHANGELOG `[Unreleased]` in the same commit as the UX change; mobile-friendly (existing modal, file inputs inside labels like SAMPLES).
- "Used" instrument = `sampleLength > 2` (V1.5 `NumberOfInstruments` / `HighestInstrument` / export-all-WAVs).
- Gate: `npm run typecheck`, `npx vitest run`, `npm run build`, Playwright export spec at desktop + 390 px.

## Review Focus

1. **Odd sample length** (e.g. 1001): `.mod` header says 500 words but V1.5 copies 1001 bytes, WAV pads one byte; must match V1.5, not "fix" it → oracle cases with odd lengths (Tasks 3–5).
2. **Non-ASCII instrument names** (`ä`, `—`): `.mod` writes `?` per UTF-16 unit, XM writes Latin-1 (`?` above U+00FF) space-padded → synthetic patch with such names (Tasks 4–5).
3. **Uploaded file is not a module / is damaged**: V1.5's messages ("Not an Amiga mod file!!", "Not an XM file (Extended Module 1.04)!!", "XM file is damaged or not supported") shown in the panel, nothing downloaded → tests in Tasks 4, 5, 7.
4. **Uploaded module with more data than the patch** (more instruments / longer sample area): `.mod` truncates to song + new samples; XM keeps instruments past 31 and extra samples of an instrument → oracle cases (Tasks 4–5).
5. **Test `.mod` that does not fit in 64 patterns** (31 long looped instruments): plays the instruments that fit, reports the rest, still bakes every sample → unit test (Task 6).

---

### Task 1: Oracle modes `wavout`, `mod`, `xm`

**Files:** `tools/refrender-v15/Program.cs`, `tools/refrender-v15/README.md`, `tests/_helpers/refrender-v15.ts`, `tests/_helpers/refrender-v15.test.ts`, `tools/external-paths.ts` (`v15SongsDir()` = `v15Dir()/examples/songs`).

- `RefRenderV15 wavout <patch.akp>`: 31 × (int32 length + `Wav.WriteInstrument` bytes) after `RenderAll`.
- `RefRenderV15 mod <patch.akp> [src.mod]`: `ModFile.WithSamples(src or null, p, r)`; `xm <patch.akp> [src.xm]`: `XmFile.WithSamples(src or null, p, Renderer.RenderWide(p), out _)`.
  On `PatchFormatException` both print `ERROR <message>` and exit 3.
- Helpers: `refWavOutV15(akp): Uint8Array[]`, `refModV15(akp, src?): RefModule`, `refXmV15(akp, src?): RefModule` with `type RefModule = { ok: true; bytes: Uint8Array } | { ok: false; error: string }`.
- Test: the helpers return a RIFF/WAVE per instrument, an `M.K.` module and an `Extended Module: ` file for colombia.

### Task 2: `renderPatchWide` — V1.5 `RenderWide`

**Files:** `src/dsp/engine.ts`, `src/dsp/types.ts`, `src/dsp/state.ts`, `src/dsp/ops/{clone,chordgen,imported_sample,samplemixer,loop_gen}.ts`, `src/dsp/ops/index.ts` (`OPS_WIDE`), `src/dsp/adpcm.ts` (`importWideData`), `tests/dsp/render-wide.test.ts`.

- `export function renderPatchWide(patch: Patch): Int16Array[]` — 31 arrays (length = max(0, sampleLength)), no cache.
- Per instrument the wide array is `v1` per tick, then `applyLoopGenWide(wide, off, len)`:
  `w[s+i] = (short)((w[s+i]*(short)(fall>>8) + w[s+i-len]*(short)(rise>>8)) >> 15)` with the same `fd` / `start` / step as `applyLoopGen`.
- 16-bit paths (`OPS_WIDE` overrides): clone reads the source's wide array (forward `src[pos+offs]`, reverse `src[len-pos-offs-1]`);
  chordgen `At = pos >= length ? 0 : src[pos] >> 1`; imported sample = `DecodeWide` value for an ADPCM slot, else `data << 8`;
  mixer `sum += srcWide[p] * vol`, then `sum >>= 6`, clamp. A self-clone reads the wide array being filled; a later source reads zeros.
- Tests: hand-computed loopgen-wide on a tiny buffer; mixer `>> 6`; frozen sha of a synthetic patch (saw, looped sine, clone fwd/rev of the looped one, chordgen, ADPCM + plain import, mixer, self-clone) and the same patch vs `refRenderWideV15`; every corpus / v15-format / verification patch × instrument vs `refRenderWideV15` (vocoder skipped).

### Task 3: WAV writer

**Files:** `src/codegen/wav.ts`, `src/codegen/zip.ts`, `tests/codegen/wav.test.ts`, `tests/codegen/zip.test.ts`.

- `WAV_EXPORT_RATE = 16574`; `writeWav(sample: Int8Array, length: number, rate: number, loopStart = -1): Uint8Array` (V1.5 `Wav.Write`, byte for byte: data `^0x80`, pad byte, `smpl` chunk of 60 with period `Math.round(1e9/rate)` banker's-safe (60335), unity note 60, one loop `loopStart..length-1`, only when `0 <= loopStart < length`);
  `instrumentWav(patch, idx, bytes: Int8Array): Uint8Array` (loopStart = loop offset when the instrument uses the loop generator).
- `safeFileName(name)` replaces `/ \ : * ? " < > |` and control chars with `_` (Windows' invalid set, as V1.5 on Windows);
  `allInstrumentWavs(patch, rendered): { name: string; bytes: Uint8Array }[]` — names `AmigaKlang NN name.wav` (NN = `i+1` hex, 2 digits upper), only `sampleLength > 2`.
- `zipStore(files: { name: string; bytes: Uint8Array }[]): Uint8Array` — stored (method 0) ZIP with CRC-32, UTF-8 names (flag bit 11), fixed DOS date 1980-01-01.
- Tests: header fields of a 3-sample one-shot and a looped instrument; frozen sha over a synthetic patch; every fixture instrument vs `refWavOutV15`; zip: CRC-32 of "123456789" = `cbf43926`, local + central headers parse back (offsets, sizes, names).

### Task 4: `.mod` writer — V1.5 `ModFile.WithSamples`

**Files:** `src/codegen/mod.ts` (rewrite), `tests/codegen/mod.test.ts`.

- `class ModuleFormatError extends Error` (in `mod.ts`, reused by `xm.ts`).
- `modWithSamples(src: Uint8Array | null, patch: Patch, bytes: ReadonlyArray<Int8Array | null>): Uint8Array`; `emitMod(patch)` = `modWithSamples(null, patch, rendered bytes)`.
  `isMK` / `isMKBang` (`M.K.` / `M!K!` at 1080, length > 1083), `modSongLength` (1084 + (max order 952..1079 + 1) × 1024), new module as `NewModule` (names `?` for code units ≥ 0x80, volume 64 and loop length 1 for all 31, song length 1, restart 127), headers per `WriteSampleHeaders` (length `>> 1` for all 31; loop words only for loop-generator instruments, from the loop as loaded), data = `sampleLength` bytes per instrument in order from the song length; result truncated there.
- Existing tests rewritten to V1.5's bytes (every slot volume 64, odd lengths). New: frozen sha; every fixture vs `refModV15(akp)`; into-existing: each V1.5 example song × its patch and × colombia vs `refModV15(akp, song)`; synthetic `M!K!` module, a module with a long sample area (truncation), a module shorter than its song length, a non-module (error text).

### Task 5: XM writer — V1.5 `XmFile.WithSamples`

**Files:** `src/codegen/xm.ts`, `tests/codegen/xm.test.ts`, `tests/codegen/xm-synth.ts` (test-only synthetic XM builder).

- `xmWithSamples(src: Uint8Array | null, patch: Patch, wide: ReadonlyArray<Int16Array>): { bytes: Uint8Array; count: number }`; `emitXm(patch)` = new module from `renderPatchWide`.
  `isXm` (`Extended Module: `, version 0x0104 at 58, length ≥ 80); parse / errors exactly as `XmFile.Parse`; new module 345 bytes (12 channels, 1 empty 64-row pattern, tempo 6, BPM 125, tracker name `AmigaKlang` space-padded); instruments padded to `HighestInstrument` with 33-byte empty headers; a used (`> 2`) instrument without samples gets the 263-byte header and a new 40-byte sample header (volume 64, panning 128, name); sample 0 gets length / loop ×2, type `(t & ~0x23) | 0x10 | loop`, data `Delta16`; header count at 72 rewritten.
- `tests/codegen/xm-synth.ts`: `buildXm({ patterns, instruments: { name, samples: { header?: Partial, data }[] }[], headerSize? })` for synthetic inputs.
- Tests: new-module layout (345 + instruments), frozen sha; every fixture vs `refXmV15(akp)`; into-existing vs oracle: oracle-made XM of another patch, synthetic XM with packed pattern data, instruments with 0 / 1 / 2 samples, 8-bit and ping-pong / stereo flags, > 31 instruments, short sample headers (18 bytes); errors: not XM, wrong version, damaged (truncated), instrument header < 29.

### Task 6: Test `.mod` (funklang extra)

**Files:** `src/codegen/test-mod.ts`, `tests/codegen/test-mod.test.ts`.

- Constants: `ROWS_PER_PATTERN = 64`, `MAX_PATTERNS = 64`, `ROWS_PER_SECOND = 50` (speed 1 at 125 BPM: one 20 ms tick per row), `GAP_ROWS = 25` (0.5 s), `C3_PERIOD = 214`, `C3_RATE = 16574`.
- `rowsFor(bytes: number): number` = `ceil(bytes * 50 / 16574)`.
- `planTestSequence(patch): { events: { instrument: number; triggerRow: number; cutRow: number | null }[]; totalRows: number; skipped: number[] }` —
  per used instrument in order: trigger at the cursor; play bytes = `(len>>1)*2`, looped (loop generator and loop words > 1) adds `2 * (loopLen>>1)*2`, then `C00` at `trigger + rows` (looped only); next trigger at `trigger + rows + 25`. An instrument whose end (incl. its gap) would pass `64 * 64` rows is skipped along with every later one.
- `buildTestSong(patch): Uint8Array` — the `NewModule` header with title `funklang test`, song length = patterns used, orders 0..n-1, `F01` on track 2 of row 0, notes on track 1 (sample number, period 214), `C00` on track 1 at the cut rows.
- `emitTestMod(patch): { bytes: Uint8Array; skipped: number[] }` = `modWithSamples(buildTestSong(patch), patch, bytes)`.
- Tests: row math (one-shot 3315 bytes → 10 rows; looped 4000 / loop 3000 → ceil(10000·50/16574) = 31 rows + cut), gap of 25 rows, events crossing a pattern boundary land in pattern 1 at the right row, 64 rows per pattern, song length / order table, an all-empty patch (1 silent pattern), overflow (31 × 65534-byte looped → skipped list, ≤ 64 patterns), the cell encoding (sample hi/lo nibble, period, effect), and the result equals `refModV15(akp, testSong)` (V1.5 bakes the same samples into it).

### Task 7: EXPORT panel + docs

**Files:** `src/ui/code-export-modal.ts` (`open(patch, activeIdx = 0)`), `src/ui/app.ts` (pass `state.activeIdx`), `src/ui/help-modal.ts`, `src/ui/styles.css`, `tests/ui/code-export-modal.test.ts`, `CHANGELOG.md`, `README.md`, `.gitignore`, `tests-e2e/export-samples.spec.ts`.

- New "Samples" section: `⬇ .wav` (current instrument, `NN name.wav`), `⬇ all .wav (.zip)`, `⬇ .mod` (now V1.5 bytes), `.mod into existing…`, `⬇ .xm`, `.xm into existing…`, `⬇ test .mod`; a status line (`#export-status`) with V1.5's feedback (`created exemusic.mod — N samples, 8 bit`, `updated song.xm — N samples, 16 bit mono (C-5 = C-3 in ProTracker)`, errors). "Into existing" downloads under the uploaded file's name.
- Tests: buttons present; WAV blob is a RIFF of the instrument; a non-mod upload shows `Not an Amiga mod file!!` and downloads nothing; test .mod skipped instruments appear in the status.
- e2e: open EXPORT, download each file, upload an `.mod` built in the spec, at 1280 px and 390 px.

### Task 8: Gate + PR

`npm run typecheck`, `npx vitest run`, `npm run build`, the e2e spec at both widths; push;
`gh pr create --base v15/4-sample-library --head v15/5-exports`.
