# funklang architecture

How the codebase is organised. The interesting/reusable subsystems are the
**bit-exact DSP engine**, the **byte-exact Aklang2Asm port**, and the **vasm
WebAssembly** assembler — each usable largely on its own.

```
patch (.akp) ──► src/dsp ───────────────► audio preview (bit-exact)
            └──► src/codegen ──► dan-script · C export (bit-exact when compiled)
            └──► src/asm/akgen ──► m68k .asm ──► src/asm/vasm (WASM) ──► .bin
                                                       └──► src/asm/size-* ──► exact size
```

## `src/` — the shipped app

### `src/dsp/` — bit-exact audio engine
A from-scratch reimplementation of the AmigaKlang rendering core, verified
sample-for-sample against reference renders (`tests/dsp/bit-exact.test.ts`, 400+
cases). `engine.ts` renders an instrument; `ops/` holds one module per operator
(oscillators, envelopes, filters, FX, clone/chordgen, V1.5's bytebeat and Sample
Mixer…). `adpcm.ts` is V1.5's 4-bit ADPCM codec (an ADPCM import plays its round
trip; also used for `Isamp.raw` and the SAMPLES preview). `bytebeat.ts` is the bytebeat formula language (parser with V1.5's
constant folding, evaluator — also used by akgen and validation); `sequencer.ts`
the Sample Mixer's pattern maths (Paula rates, row length, note steps, events).
`types.ts` defines the render result. This is the "play it now" path and the ground truth the asm path is
checked against.

### `src/asm/` — Amiga code generation & sizing
- **`akgen/`** — `emitAkGenerate(patch)`: a **byte-exact** TypeScript port of
  *Aklang2Asm V1.23 by Dan/Lemon* (shipped with AmigaKlang V1.5). `state.ts` (instance counters, tables),
  `helpers.ts` (register/immediate mapping, decay/chord tables), `framework.ts`
  (the `Main` scaffolding — prologue, per-instrument loop, epilogue, vars),
  `ops.ts` (one ported emitter per op + the dispatch table), `index.ts` (drives it
  from the dan-script). Guarded by `tests/asm/akgen/` frozen-byte fixtures.
  `emitAkGenerateUnz(patch)` is 1.23's `-unz` (exemusic16.asm): the same framework with the
  `wide` / `unz` flags of `Program.cs`, plus `unz.ts` (header, the a5/a6 → player-data
  mapping `UnzMap`, the `IF 0` variables, `AK_SampleGenerators`). `arm.ts`'s
  `emitArmGenerate(patch)` is 1.23's `-arm` (arcmusic.asm, `ArmGenerator.cs`, its own
  script parser). Both text-only, frozen in `tests/asm/akgen/fixtures/{unz,arm}/`.
- **`vasm/`** — vasm 2.0e (`vasmm68k_mot`) compiled to WebAssembly
  (`vasm-m68k.{mjs,wasm}`) plus `vasm.ts`’s `assembleM68k(src, {format})` wrapper.
  An in-browser m68k assembler. Rebuild steps in `vasm/README.md`.
- **`isamp.ts`** — `buildImportedSamples(patch)`: the external sample data `a2`
  points at (V1.5 `Isamp.raw`: delta-coded imports, then the ADPCM blobs).
- **`assemble-bin.ts`** — `assembleBin(patch)` / `exactBinSize(patch)`: glues
  akgen → vasm into a `.bin` + size.
- **`size-service.ts`** — `exactSize(patch)`: assembles off the UI thread in a Web
  Worker (`size-worker.ts`), memoised + de-duplicated by generated asm, with a
  main-thread fallback for tests/node. `peekSize()` for instant cached repaints.
- **`size-ablation.ts`** — exact per-phase / per-op deltas by ablation
  (`size(full) − size(variant)`), used by the breakdown modal and op picker.

### `src/codegen/` — dan-script, C and sample-file generation
The pure patch→text generators: `emit-inst.ts` (`emitDanScript` = the
`script.txt` format `Aklang2Asm` consumes — a port of V1.5 `ExeCreator.BuildScript`),
`c-export.ts` (the C export: `Inst.h` / `Ilen.h` / `Iset.h` in the V1.00 `exe_creator`
layout with V1.5 semantics, the zip; the static framework — V1.5 `synthnodes.h`,
`synth.c`, host `main.c` — is in `c/`, imported `?raw`; compiled natively and compared
with `src/dsp` and the V1.5 oracle by `tests/codegen/c-export-native.test.ts`),
plus the sample-file writers, byte-exact with V1.5: `mod.ts` (`ModFile.WithSamples`:
new / into an uploaded `.mod`), `xm.ts` (`XmFile.WithSamples` over the 16-bit
`renderPatchWide`; names via `latin1.ts`, .NET's Latin-1 best fit), `wav.ts`
(`Wav.Write`), `zip.ts` (stored ZIP for "all .wav"), and `test-mod.ts`
(funklang's test `.mod`: the song that plays every instrument at C-3). The EXPORT
panel's section for them is `src/ui/export-samples.ts`.

### `src/patch/` — the patch model & rules
`types.ts` (Patch / Instrument / Slot + factories), `model.ts` (`PatchModel` +
event bus), `history.ts` (undo/redo), `clone-graph.ts` (cross-instrument clone
dependency index + cycle detection), `loop-rules.ts`, `normalize.ts`, `queries.ts`,
`smart-out-var.ts`, `chip-ram.ts` (exact resident chip-RAM).

### `src/fileio/` — `akp.ts` / `aki.ts` patch & instrument (de)serialisation, plus
`sections.ts`: AmigaKlang V1.5's tagged sections (patterns, imports 9–12 + ADPCM
flags, bytebeat formulas, exe text). Layout in [format-notes.md](format-notes.md).

### `src/schema/` — `op-metadata.ts`: the single source of truth for operators
(codes, names, categories, param widgets). The picker and per-row param controls
are generated from it.

### `src/ui/` — the editor (DOM, no framework)
`app.ts` (boot + wiring), `slot-grid.ts` (the instrument/phase grid), `op-picker.ts`,
`size-statusbar.ts` + `size-breakdown-modal.ts` (exact size readout),
`code-export-modal.ts` (CODE panel), `sample-library-modal.ts` + `sample-import.ts`
+ `sample-session.ts` (the SAMPLES popup, its decode / channel / resample / 8-bit /
trim pipeline, and the in-memory per-slot original audio), `note-select.ts` (the
note select shared by the top bar and SAMPLES),
`help-modal.ts`, `sidebar.ts`, `v15-op-widgets.ts`
(bytebeat formula editor, read-only Sample Mixer pattern), knobs, waveform
rendering, touch tuner, autosave, file dialogs, `format.ts`, etc.

### `src/audio/` — `player.ts`: Web Audio playback of rendered samples.

## `groundtruth/` — dev-only build harness & oracle (never imported by `src/`)
`isolation.test.ts` enforces that boundary.
- **`harness/`** — `asm-bin.ts` (the live oracle: patch → asm via the *real*
  `Aklang2Asm` 1.23 under `mono` → vasm; `aklang2asmText` for `-unz` / `-arm`; used to
  freeze the fixtures and by `tests/asm/akgen/check-real.ts`, which sweeps every patch, and
  with `--fuzz N` random ones, through all three targets).
- **`tools/refrender-v15/`** (outside `groundtruth/`, dev-only) — the audio oracle: a .NET 8
  harness that drives the real AmigaKlang V1.5 `AmigaKlang.Core.dll` (render / wide / script /
  save); build with `npm run oracle:build`.
- **`tools/`** — verification-patch generator.
- **`corpus/real/`** — real `.akp` fixtures used by the byte-exact tests.

## `tests/`
`tests/dsp/` (bit-exact audio), `tests/asm/` (vasm + akgen byte-exact + size
service), `tests/codegen/`, `tests/ui/`, `tests/patch/`, `tests/fileio/`. Plus
`tests-e2e/` (Playwright).

## Build & deploy
Vite bundles the app; the vasm-WASM + size worker are split into their own chunks
and reference the hashed `.wasm` asset. `deploy.sh` publishes `dist/` to the
`funklang.mkael.net` GitHub Pages repo (and enforces the version/CHANGELOG rule —
see [AGENTS.md](../AGENTS.md)).
