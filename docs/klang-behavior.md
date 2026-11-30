# Klang behaviour reference

Authoritative rules the original AmigaKlang enforces, as the user has
stated them. One entry per rule. Each ends with the helper / module that
enforces it in funklang, so the doc and the code stay in sync.

> **Process:** when the user states a new rule, append it here with the
> date and their exact phrasing first, the derived formula / examples
> second, and the enforcing module last.

---

## 2026-05-26 — Loop region (op22 loop_gen) constraints

> "Repeat length is actually not modifiable, it is always until the last
>  sample of the instrument. So only the repeat offset can be moved."
> "Sample length is always divisible by 2 and minimum loop offset is
>  sample length / 2. So loop can start from middle of the instrument,
>  not earlier. Also repeat offset must be divisible by 2."
> Examples (user-given):
> ```
> sample length 2:  offsets {0}
> sample length 4:  offsets {2}
> sample length 6:  offsets {2, 4}
> sample length 8:  offsets {4, 6}
> sample length 10: offsets {4, 6, 8}
> sample length 12: offsets {6, 8, 10}
> ```

Derived:
- `sampleLength % 2 === 0` (always even).
- `loopOffset % 2 === 0` (always even).
- `loopOffset ∈ [ floor(sampleLength / 4) * 2,  sampleLength - 2 ]`.
- `loopLength = sampleLength - loopOffset` (user does not pick it; it is
  not stored as a separate decision, even though the on-disk format
  still has the field — funklang writes the derived value).

Enforced by [funklang/src/patch/loop-rules.ts](../src/patch/loop-rules.ts),
covered by [funklang/tests/patch/loop-rules.test.ts](../tests/patch/loop-rules.test.ts).

> **Superseded 2026-11-28** by upstream AmigaKlang V1.5 — the minimum offset of
> half the sample length is gone; see the 2026-11-28 loop entry below.

---

## 2026-05-26 — Clone-source instrument ordering

> "Validation should prevent selecting clone source from any instrument
>  which has higher instrument number than the current one. So basically
>  instrument 1 cannot select anything for clone source. Instrument 2 can
>  clone instrument 1 etc."

Derived:
- A clone slot on instrument `N` (0-indexed: `N >= 1`) may only target
  source instruments at index `< N`.
- Instrument `0` (the first instrument) cannot have a clone slot with a
  valid source — clone slots there must be flagged invalid in the UI.

Enforced by [funklang/src/patch/clone-graph.ts](../src/patch/clone-graph.ts)
(`isValidCloneSource(activeIdx, candidateIdx)`) and by the instr-ref
widget in [funklang/src/ui/slot-grid.ts](../src/ui/slot-grid.ts), which
must hide / disable higher-or-equal indices.

---

## 2026-05-26 — Audition loop playback iterations

> "When playing looped sound just 2 loops is enough."

Derived: `FINAL_LOOP_REPEATS = 2` in [funklang/src/ui/app.ts](../src/ui/app.ts).

## 2026-05-29 — Imported sample + vocoder support status

> "Imported sample and vocoder are currently not supported. Actually I dont think
>  vocoder is going to be implemented at all."

Derived:
- `imported` (op 20, Klang docs call it "imported sample") is shown in the op-picker but disabled (`unsupported: true`).
  *Superseded 2026-11-29: the SAMPLES library fills the import slots and op 20 is supported (see below).*
- `vocoder` (op 24) IS in `OP_DEFS` so the picker can show it for existing patches, but it's marked `unsupported: true` and disabled. Klang's `synthnodes.h` has no codegen case for it either — funklang's engine no-ops the slot.

## 2026-06-10 — Forward variable references are feedback loops

> "Is it possible to refer future variable in the previous phases where it
>  creates feedback loop? … System should allow forward feedback references
>  even without marking them red, but if V3 is not used at all in the
>  instrument then it should remain red."

Confirmed against the engine: the `v1..v4` bank is reset ONCE per instrument
render, not per sample ([src/dsp/engine.ts](../src/dsp/engine.ts) — matches
`main-binary.c` lines 76–82). So a slot reading a variable written only by a
LATER slot picks up that slot's PREVIOUS-sample output — a valid one-sample
feedback loop (resonators, comb/karplus, self-oscillation).

Editor rule ([src/patch/var-refs.ts](../src/patch/var-refs.ts), surfaced in the
var-source / var-or-const dropdowns):
- written by an EARLIER slot → normal (same-sample read);
- written only by a LATER slot → `(feedback #N)`, cyan, NOT red (N = the
  highest-row writer, whose previous-sample value is read);
- written by NO slot → `(unset)`, red (genuine silence).

## 2026-11-28 — `main` mirrors the real AmigaKlang synth; UX extras are fine

> "If there is some additional features in progress which are not in original
>  software, that should be stored in a separate feature branch and main should
>  be in sync with actual amigaklang features."
> "funklang is a better UX for supporting all softsynth features that og app
>  provides. So those extra features, which does not change synth functionality
>  is ok to have."

Derived:
- `main` tracks the current upstream release, AmigaKlang V1.5 / aklang2asm 1.23
  as of this date. Audio is bit-exact against the V1.5 renderer, and asm is
  byte-exact against aklang2asm 1.23.
- Anything that changes **what the synth does** goes on a feature branch until
  upstream has it. This covers ops, sound, patch formats and generated Amiga
  code.
- Editor UX and tooling that leave synth behaviour unchanged may live on `main`.
  Examples: the size readout and breakdown, the in-browser `.bin`, feedback
  marking, the touch tuner.
- Out of scope by user choice: the Amiga `.exe` / Atari `.prg` builders.

Enforced by process (PR review). Design:
[docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md).

## 2026-11-28 — Loop region rule in AmigaKlang V1.5 (supersedes 2026-05-26 minimum)

Upstream AmigaKlang V1.5 (`Patch.NormalizeLoop`, `LoopOffsetMin/Max/Default`,
Help: "the loop may cover almost the whole sample (a start of 0 means no
crossfade)") changed the rule the user stated on 2026-05-26. Following the
user's "main mirrors upstream" rule:

- `loopOffset` is even, `0 <= loopOffset <= sampleLength - 2` — no half-length
  minimum any more. An odd offset rounds UP to the next even value.
- `loopLength = sampleLength - loopOffset` (unchanged).
- Every instrument is normalised this way **on load** (old V1.00 files with an
  odd offset such as 4095 become 4096) and on every edit.
- Placing a loop generator starts the loop at half the sample (even).
- The loop generator crossfades `min(loopLength, loopOffset)` samples at the end
  of the loop; offset 0 = no crossfade.
- The loop generator only acts from the last slot (slot 16); one stored in any
  other slot on disk is inert and loads as an empty slot.

Enforced by [src/codegen/loop-norm.ts](../src/codegen/loop-norm.ts) (`normalizeLoop`),
[src/patch/loop-rules.ts](../src/patch/loop-rules.ts), [src/fileio/akp.ts](../src/fileio/akp.ts)
(normalise + inert misplaced loop_gen on load), [src/patch/model.ts](../src/patch/model.ts)
(default offset) and [src/dsp/ops/loop_gen.ts](../src/dsp/ops/loop_gen.ts).

## 2026-11-29 — Sample Mixer without a sequencer; bytebeat like V1.5

User, 2026-11-29: *"no need to implement the sequencer"*. So:

- The **Sample Mixer (op 25)** plays and exports the patterns already in a loaded
  V1.5 patch, bit-exact with V1.5, but funklang offers no way to author patterns:
  the op is **not in the op picker**, and an existing mixer slot shows its pattern
  number (`gainval % 16`) read-only.
- V1.5's editor rules apply: a mixer may only play instruments rendered before it
  (not available in instrument 1); otherwise the instrument is flagged red with
  V1.5's message. A mixer's sources count as cross-instrument dependencies (like
  clone sources) for re-rendering.
- Reordering instruments re-points pattern instrument numbers with the same
  old→new map as clone sources. (V1.5 has no reorder, so this is funklang's rule;
  pattern numbers are never reset because a pattern is shared by every mixer that
  plays it — a mixer left naming a later instrument just turns red.)
- **Bytebeat (op 26)** works as in V1.5: a new one starts with
  `t*(t>>5|t>>8)` at gain 128 (`BytebeatDefaults`), the formula is trimmed and
  capped at 120 characters when applied, an unparsable formula is an error (the
  slot is silent and flagged red), and changing the op away from bytebeat drops
  the formula (`ClearSlot`).

Enforced by [src/patch/validation.ts](../src/patch/validation.ts) (`slotError`),
[src/patch/clone-graph.ts](../src/patch/clone-graph.ts) (`slotSources`),
[src/patch/model.ts](../src/patch/model.ts) (`moveInstrument`) and
[src/schema/op-metadata.ts](../src/schema/op-metadata.ts) (`notInPicker`, insert / op-change defaults).

## 2026-11-29 — Sample library (SAMPLES popup) and ADPCM

User, 2026-11-29: *"sample library should be implemented … as a popup window
from menu so that it works ok also in mobile devices"*; upload *"wav, raw, mp3 or
basically any encoded audio and trimming it before saving"*; *"take either left,
right or mixed … space / play button should playback the trimmed area"*; *"allow
to select speed up if necessary to tune the sample rate … slowdown is also fine
if the original samplerate is over 16k"*.

Derived:
- **SAMPLES** (top menu) is a popup listing the 12 import slots (name, length,
  ADPCM, stored bytes) and the budget used / 32767 bytes; an ADPCM slot counts
  (n + 1) / 2 bytes (V1.5 `TotalStoredImportLength`). A total above 32767 is
  shown red, as in V1.5 (V1.5 does not block it either).
- **Load**: a WAV is parsed like V1.5 `Wav.Read` at its own rate; `.raw` is
  8-bit signed as-is (taken at the C-3 rate); anything else goes through the
  browser's `decodeAudioData` (at the file's rate when its MP3 / OGG / FLAC header
  tells it, else 48 kHz); a file the browser cannot decode is RAW when it fits in
  65535 bytes (V1.5 treats every non-WAV file as raw).
- **Channel**: left, right, or mixed = the mean of all channels (V1.5's mix).
- **Rate**: default 16574 Hz (original pitch at C-3); 2000 Hz … max(16574, the
  file's rate). Windowed-sinc resampling; at the file's own rate nothing is
  resampled, so a WAV imported at its own rate, mixed, is byte-identical to V1.5's
  import. 8-bit conversion is V1.5 `To8Bit` (round half away from zero, clamp).
- **Trim**: start / end handles in the wave view (and number fields); the
  selection is ≥ 2 samples, always even, ≤ 65534 (the per-sample limit).
  *"Whole trimming area should be able to be moved around by dragging"*: a drag
  inside the band (mouse or one finger) moves the selection, same length, kept
  inside the sample.
  *"those should not autotrim but the system should complain if user tries to add
  too many samples and not allow to export and give error about too big sample
  block"*: going over the 32767-byte block is allowed while editing; the popup
  shows "Sample block too big" and EXPORT refuses `.asm` / `.bin` / UNZ / ARM /
  `Isamp.raw` until it fits (V1.5 only turns the total red).
- **Space / ▶** play the trimmed part at the C-3 rate, 8-bit, ADPCM-decoded when
  ADPCM is on. **Save** stores it in the selected slot with the typed name (a
  name another slot uses gets a number — V1.5 `RenameImport` refuses duplicates);
  **✕** clears a slot (V1.5 `ClearImport`); the row box toggles ADPCM.
- An ADPCM slot plays its ADPCM round trip (V1.5 `Renderer.PrepareImports`); the
  patch keeps the 8-bit data. The imported-sample op (20) is in the picker.

Enforced by [src/ui/sample-import.ts](../src/ui/sample-import.ts),
[src/ui/sample-library-modal.ts](../src/ui/sample-library-modal.ts),
[src/patch/queries.ts](../src/patch/queries.ts) (`maxImportLength`),
[src/patch/model.ts](../src/patch/model.ts) (`setImport`) and
[src/dsp/adpcm.ts](../src/dsp/adpcm.ts).

## 2026-11-29 — SAMPLES popup: live slot editing (supersedes Save / number fields above)

User, 2026-11-29 (feedback on the popup): no intro text in the panel (*"no need
to explain that"*); *"Sample rate field should use our field value slider
component like everything else. Always use those unless there are special reason
to not to."*; the note select is *"same note select component that the top bar is
using"* and only picks the note the popup's preview plays at — it does not set the
stored rate; *"Scrolling should scroll up and down sample list"*; *"When slot is
selected, also waveform, trims, samplerate, etc should be updated in UI"*; *"When
file is loaded, it should be automatically written to the selected slot"*;
*"Sample should be able to be moved to different slot with dragndrop"*. The
original audio need not be saved in the .akp: to re-convert, load it again.

Derived:
- Numeric inputs are the shared knob (slider) unless there is a real reason not
  to: the rate (2000 Hz … max(16574, the file's rate), pow scale, default 16574)
  and the trim start / end are knobs. The name stays a text field.
- **Load** writes the selected slot at once (no Save): mixed, 16574 Hz, the whole
  file (up to 65534 samples, not clamped to the budget), named after the file; nothing selected = the first
  empty slot (slot 1 when none is empty). One undo step.
- **Live edits**: channel, rate, trim, ADPCM and name write the slot as they
  change; one undo step per gesture (a drag, a knob move, a typed name).
- **Selecting a slot** loads it into the editor. While the session has the slot's
  original audio (memory only), channel / rate / trim come back. Without it the
  stored 8-bit data is shown and can be trimmed; channel and rate are disabled
  ("load the original audio to change") — the stored data is never re-rated.
- **Space / ▶** play the slot's data (ADPCM-decoded when on) at the popup's own
  note (default C-3), independent of the top bar's NOTE.
- A mono file shows the channel radios disabled with "mono".
- The slot list is a bounded scroll region. *"wheel on top of slot list should
  select prev / next slot and if there is scroll bar it should behave the same way
  with the instrument list"*: the wheel steps the selected slot (wrapping) and the
  list scrolls to keep it in view; a finger still scrolls the list.
  *"when slot is selected it should also play it back"*: a click or wheel step
  that selects a slot plays it (at the popup's note); an empty slot is silent.
- **Drag** a slot's ⠿ handle (with a mouse, anywhere on the row — *"I did hope
  dragndrop would allow reorganize"*) onto another slot: the two swap (a move when the
  target is empty); every imported op (fn 20, slot index in `gain`) is remapped so
  the patch renders bit-identically; a sample still named after its old slot's
  default (`Sample_<n>`) takes the new slot's default. One undo step. funklang's
  rule (V1.5 has no slot move).

Enforced by [src/ui/sample-library-modal.ts](../src/ui/sample-library-modal.ts),
[src/ui/sample-session.ts](../src/ui/sample-session.ts) and
[src/patch/model.ts](../src/patch/model.ts) (`editImport`, `swapImports`).

## 2026-11-29 — Sample-file exports and the test `.mod`

User, 2026-11-29 (spec §5): WAV of the current / all used instruments as 8-bit
mono 16574 Hz with a `smpl` loop chunk; XM from the 16-bit render, new or into an
existing XM keeping its song; `.mod` into an existing module overwriting all
sample data and keeping the song; the new-module `.mod` aligned with V1.5
`ModFile.ExportSamples` (*"upstream wins"*). And the funklang extra: *EXPORT →
"test .mod" — every non-empty instrument baked into its sample slot, plus
patterns that play the instruments one by one at C-3 (speed 1, 20 ms rows): each
plays once, a looped one then plays its loop twice before a C00 volume cut, then
0.5 s of silence.*

Derived:
- **WAV / XM / `.mod` are V1.5's bytes** (`Wav.WriteInstrument`,
  `XmFile.WithSamples` over `Renderer.RenderWide`, `ModFile.WithSamples`), warts
  included: the `.mod` length word is `sampleLength >> 1` while all
  `sampleLength` bytes are copied; a one-shot keeps the loop words the uploaded
  module had; every new-module slot has volume 64 / loop length 1; `.mod` names
  are 7-bit ASCII with `?`, XM names go through .NET's Latin-1 best fit
  (`—` → `-`), space-padded.
- **"Used" = longer than 2 samples** (V1.5 `NumberOfInstruments` /
  `HighestInstrument`): what "all .wav", the XM's samples and the test song play.
- **"All .wav" is one `.zip`** of V1.5-named files (`AmigaKlang NN name.wav`) —
  a phone browser refuses a burst of separate downloads.
- **Into existing**: the result downloads under the uploaded file's name (V1.5
  overwrites the file you pick). A file that is no M.K. / M!K! module, no XM
  1.04, or a damaged XM is refused with V1.5's message.
- **Test `.mod`**: speed 1 (`F01` on track 2, row 0) at the default 125 BPM, so a
  row is one 20 ms tick (50 rows/s); notes on track 1 at C-3 (period 214 ≈ 16574
  Hz). An instrument lasts `ceil(bytes · 50 / 16574)` rows, bytes = what the `.mod`
  header plays (whole words); a loop-generator instrument (loop > 1 word) plays
  `offset + loop` then the loop twice, then `C00`; 25 rows (0.5 s) before the next.
  64 rows per pattern, at most 64 patterns (M.K.); an instrument that no longer
  fits is left out of the song together with every later one, and the panel
  lists them — their samples are still baked in. The samples are baked by V1.5's
  `WithSamples` into this song, so they are the `.mod` export's.

Enforced by [src/codegen/wav.ts](../src/codegen/wav.ts),
[src/codegen/mod.ts](../src/codegen/mod.ts), [src/codegen/xm.ts](../src/codegen/xm.ts),
[src/codegen/test-mod.ts](../src/codegen/test-mod.ts),
[src/dsp/engine.ts](../src/dsp/engine.ts) (`renderPatchWide`) and
[src/ui/export-samples.ts](../src/ui/export-samples.ts).

## 2026-11-29 — The C export is back, updated to AmigaKlang V1.5

> "That should be put back, since it is useful for compiling functions to other
>  platforms"
>
> "implement missing / changes to updated Inst.h"

(The C export had been removed from `main` because V1.5 dropped its C generators.)

- **EXPORT → ⬇ C (.zip)** (and **⬇ Inst.h** alone) is a funklang extra on `main`:
  it does not change the synth, it writes it down. Compiled with any C99 compiler,
  every instrument renders **exactly like AmigaKlang V1.5** — not V1.00: the
  user who compiles it must get V1.5's sound.
- **Layout = upstream's V1.00 `exe_creator`**: `Inst.h` (`if (instrument == k) {
  vN = op(args); }`, included per sample inside the instrument loop), `Ilen.h`,
  `Iset.h`, `synthnodes.h`; plus `synth.c` (the `main-binary.c` loop), a host
  `main.c` + `Makefile` (each instrument as `.raw` and V1.5's `.wav`) and V1.5's
  `Isamp.raw` when the patch has imports.
- **V1.5 semantics** (as the V1.5 renderer, i.e. what `src/dsp` plays): every slot
  with a function runs, also with output variable 0 (the scratch `v0`; input 0
  reads it); instruments of 1–2 samples render too; exactly `sampleLength` samples;
  noise seeded once per pass, delay / comb positions carried; enva / envd literals;
  onepole unsigned cutoff + mode-1 clamp; chordgen voices past the source end
  silent; clone 16.16 + transpose + reverse (+ hold for other modes); a reverb
  bank per slot (16 + slot·8); V1.5 loop generator; 12 imports with ADPCM decoded
  in C; bytebeat as a C expression; the Sample Mixer as an event table.
- **Refused only where it can't be expressed:** the vocoder (unsupported, see
  2026-05-29). A bytebeat formula that doesn't parse or a mixer naming a later
  instrument export (silent there, as in V1.5).
- Where funklang's own preview differs from V1.5 (found by fuzzing the C against
  the V1.5 oracle: `sh` with a varying step, `reverb` with a gain over 128), the C
  follows **V1.5**.

Enforced by [src/codegen/c-export.ts](../src/codegen/c-export.ts),
[src/codegen/c/](../src/codegen/c/) and
[tests/codegen/c-export-native.test.ts](../tests/codegen/c-export-native.test.ts).

## Keyboard playback (2026-11-29)

*"we could add same kind of keyboard playback features that the aklang has. C-3 did seem to play from ,"*

- As V1.5 `MainForm.noteKeys` / `NoteOn` / `NoteOff`: lower row Z S X D C V G B H N J M , L . ; / = 0…16, upper
  row Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P = 12…28; note = (octave − 1)·12 + key, only below 36 (B-3 is the top).
  "," at octave 2 = C-3. Physical keys (`KeyboardEvent.code`), so any layout works.
- A loop-generator instrument (final output) loops [offset, offset + length) while the key is held and stops on
  release; anything else plays once. Key repeat is ignored; Ctrl / Alt / Meta / Shift and text fields don't play.
- funklang extras: the octave is the top bar's **OCT** select (remembered); the played note becomes NOTE.
- Rates are V1.5 `Paula.Rate` exactly: `(int)(7093789.2 / period * 2)`, octave 2 / 1 = integer ÷ 2 / ÷ 4.

Enforced by [tests/ui/note-keys.test.ts](../tests/ui/note-keys.test.ts),
[tests/ui/note-keyboard.test.ts](../tests/ui/note-keyboard.test.ts),
[tests/ui/note-table.test.ts](../tests/ui/note-table.test.ts) and
[tests-e2e/keyboard-notes.spec.ts](../tests-e2e/keyboard-notes.spec.ts).

## Bytebeat formula plays as you type (2026-11-30)

*"When formula is changed to anything that compiles it should be played back immediately without leaving the field."*

- Every edit of the formula box that parses (trimmed, capped at 120 as V1.5 `SetBytebeatFormula`) is applied as a
  param edit and auditioned at once; the box keeps the focus and what was typed is left alone.
- An edit that doesn't parse shows its error under the box and leaves the last good formula playing.
- Enter / leaving the box still applies it as it is, like V1.5 (a broken formula then silences the slot);
  Esc puts back the formula from before the typing. The instrument's red marker follows the live formula.

Enforced by [tests/ui/v15-op-widgets.test.ts](../tests/ui/v15-op-widgets.test.ts) and
[tests-e2e/bytebeat-live.spec.ts](../tests-e2e/bytebeat-live.spec.ts).
