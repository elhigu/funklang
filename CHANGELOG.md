# Changelog

All notable changes to **funklang** are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Release process:** bump `version` in `package.json` and add a dated entry here
> *before* publishing (`./deploy.sh`). `deploy.sh` refuses to publish if the current
> `package.json` version has no matching `## [x.y.z]` heading in this file.

## [Unreleased]

### Changed
- The bytebeat **formula** plays as you type: every edit that parses is applied
  and auditioned without leaving the box (one that doesn't shows its error and
  the last good formula keeps playing). Enter / leaving still applies the box as
  it is, like V1.5; Esc puts back the formula from before the typing.

## [1.5.1] — 2026-11-30

### Added
- **Keyboard playback like AmigaKlang's:** Z…M and Q…P play the instrument at a
  note (the lower row from C of the new top-bar **OCT** 1–3, the upper row one
  octave higher; "," is C-3 at OCT 2). A loop-generator instrument loops while
  the key is held. The played note becomes NOTE, so Space replays it.
- **AmigaKlang's 15 example songs** ship with funklang: EXPORT → .mod row →
  **example song** + ⬇ into song writes the patch's samples into the chosen song
  (the loaded example patch's own song is preselected), as V1.5's *Export samples
  to amiga mod* does with a song.

### Fixed
- Note playback rates are exactly AmigaKlang V1.5's (`Paula.Rate` truncates):
  20 of the 36 notes were 1 Hz high.
- The mouse wheel steps through the bytebeat **examples** list like every other
  select (it skips the "examples…" label).

## [1.5.0] — 2026-11-29

funklang now mirrors **AmigaKlang V1.5 / Aklang2Asm 1.23**: bit-exact audio, byte-exact `.asm` / `.bin`, V1.5's files, ops, sample library and exports (the version follows AmigaKlang's).

### Added
- **AmigaKlang V1.5 `.akp` / `.aki` files load and save intact.** The V1.5
  sections — Sample Mixer patterns, import slots 9–12 and their ADPCM flags,
  bytebeat formulas and the Amiga exe text — are read and written exactly as
  V1.5 does (only when needed, so V1.00 files are unchanged). A V1.5 `.aki` with
  bytebeat formulas imports and exports with them. Files from a newer AmigaKlang
  (or with unknown data) are refused with V1.5's message instead of being
  half-loaded.
- **12 import slots**, like V1.5: the imported-sample op can play slots 9–12, and
  the exported `.asm` / `.bin` handles more than 8 external samples (identical to
  Aklang2Asm 1.23).
- **Bytebeat** (AmigaKlang V1.5 op): a formula over the sample number t makes
  the sound. Formula box with V1.5's examples and error line; the audio, the
  dan-script and the exported `.asm` / `.bin` are identical to V1.5 / Aklang2Asm
  1.23. A formula that doesn't parse is silent and flags the instrument red.
- **Sample Mixer** (AmigaKlang V1.5 op) **playback**: a V1.5 patch's mixer slots
  render and export exactly like V1.5 (bit-exact audio, identical `.asm` /
  `.bin`). There is no pattern editor, so the op isn't offered in the picker; a
  mixer slot shows its pattern read-only, turns red when its pattern names an
  instrument that isn't rendered before it, and its pattern follows instruments
  you reorder.
- **SAMPLES — a sample library** (top menu; works on a phone): the patch's 12
  import slots with their names, lengths, ADPCM flags and the 32767-byte import
  budget, in a list the mouse wheel steps through slot by slot (like the
  instrument list; selecting a slot plays it), above an editor for the selected slot. Load any
  audio the browser can decode (WAV, MP3, OGG, FLAC, M4A …) or a RAW file and it
  is written into the selected slot at once; every edit then goes into the slot
  live, one undo step per gesture: left / right / mixed (a mono file says so),
  the rate on a slider (16574 Hz = original pitch at C-3; lower = smaller and
  duller), start / end trim handles in the wave view or sliders, or drag inside the
  band to move the whole selection (nothing is trimmed
  to fit the budget: over 32767 bytes the popup says the sample block is too big
  and EXPORT refuses the code), ADPCM and the name. Selecting a slot brings its settings back while
  the original audio is in memory. A slot from a patch file shows its stored data
  (channel and rate hidden): select a part and ✂ TRIM cuts the slot to it. ▶ /
  Space play the slot as the Amiga will, at the popup's own note. Drag a slot by
  its ⠿ handle (with a mouse, the whole row) to move or swap it; imported ops follow. The imported-sample op is
  now available in the op picker.
- **ADPCM imports** (AmigaKlang V1.5): an import slot flagged ADPCM plays its
  4-bit ADPCM-decoded sound, bit-exact with V1.5, and the exported `.asm` /
  `.bin` decodes it on the Amiga exactly like Aklang2Asm 1.23. It takes half the
  bytes: the size readout and the 32767-byte import budget count it half.
- **EXPORT offers `Isamp.raw`** when the patch has imports: the external sample
  data the `.bin`'s `a2` points at (delta-coded imports, then the ADPCM data —
  identical to V1.5's). Layout in `docs/bin-format.md`.
- **EXPORT · sample files** (AmigaKlang V1.5's sample exports, byte-identical to
  V1.5's files): the current instrument or all instruments as **WAV** (8 bit,
  16574 Hz = C-3, the loop in a `smpl` chunk; "all" is one `.zip`), **XM** with
  16-bit samples from V1.5's 16-bit render (a new 12-channel module, or upload an
  XM: its song and instrument settings stay, the samples are replaced), and
  **`.mod` into an existing module** (upload a `.mod`: its song stays, all sample
  data is replaced). V1.5's messages for files that aren't modules.
- **Test `.mod`** (funklang extra): EXPORT → ⬇ test .mod bakes the instruments
  like the `.mod` export and adds a song that plays them one by one at C-3
  (speed 1, 20 ms rows): once, a looped one then its loop twice before a C00 cut,
  0.5 s apart. Play it in any tracker, or feed it to the original AmigaKlang's
  *Export Amiga Exe* to hear the Amiga render the same sounds.
- Like V1.5, **EXPORT refuses the `.asm` / `.bin`** while a bytebeat formula
  doesn't parse or a mixer names a later instrument, and lists the errors.
- **EXPORT offers `exemusic16.asm` and `arcmusic.asm`**, AmigaKlang V1.5's
  "Export ASM Source (16 bit)" and "(Archimedes)": Aklang2Asm 1.23's `-unz`
  (16-bit samples, one routine per instrument, for Platon42's UNZ player) and
  `-arm` (ARM code for the Acorn Archimedes, by kieran/Bitshifters' ArchieKlang
  generator) output, identical to Aklang2Asm's, as text. Refused like the `.asm`
  while an instrument has an error, and where Aklang2Asm refuses the patch for
  that target (the button's tooltip says why).

- **The C export is back, updated to AmigaKlang V1.5** (funklang extra — V1.5
  itself dropped its C generators): EXPORT → **⬇ C (.zip)** is the patch as
  portable C99 that, compiled with any C compiler, renders every instrument sample
  for sample like AmigaKlang V1.5 — use the instruments on other platforms. Same
  file layout as the original AmigaKlang C framework (`Inst.h`, `Ilen.h`, `Iset.h`,
  a V1.5 `synthnodes.h` derived from Virgill's), plus `synth.c`, a host `main.c` +
  `Makefile` (`make && ./render` writes each instrument's `.raw` and V1.5's `.wav`)
  and `Isamp.raw` when there are imports. Every op is in: bytebeat, the Sample
  Mixer, clone with transpose / reverse, 12 imports with ADPCM. **⬇ Inst.h**
  downloads the per-instrument statements alone. Only the vocoder is refused.
  Checked by compiling it natively against funklang's engine and the real V1.5
  renderer.

### Changed
- **funklang now mirrors AmigaKlang V1.5** (October 2026) and its generator
  **Aklang2Asm 1.23**. The audio is bit-exact with the V1.5 renderer and the
  exported `.asm` / `.bin` is identical to Aklang2Asm 1.23 (header now carries
  `AK_TMP_LEN`, `AK_VERSION equ 123`, `AK_16BIT`). Existing patches sound as they
  do in V1.5, which differs from V1.00 for:
  - **loop generator** — the crossfade is `min(loop length, loop offset)` long and
    ends at the loop end; loop offsets are normalised on load (odd → even, e.g.
    4095 → 4096) and may now start anywhere from 0 (0 = no crossfade);
  - **instruments with two or more reverbs** — each reverb keeps its own state;
  - **chordgen** voices that run past the end of their source are silent;
  - **clone transpose** — now a real pitch (−32768 = one octave down, 32767 = one
    octave up), modulatable from v1–v4;
  - **noise / delay / comb** state carries from instrument to instrument (the whole
    patch renders in order), and the envelope decay table has V1.5's corrected
    values.
- **The `.mod` export writes V1.5's bytes** (`ModFile.ExportSamples`): every
  sample slot of a new module has volume 64 / loop length 1 (also the empty
  ones), an odd-length instrument keeps all its bytes, and name characters
  outside 7-bit ASCII become `?`.
- The sample-length / loop editor follows the V1.5 rule (any even loop offset from
  0; a new loop generator starts at half the sample).
- `enva` attack and `envd` decay / sustain are plain numbers (V1.5 ignores a
  v1–v4 wiring there), so the editor no longer offers v1–v4 for them.
- A clone of its own instrument reads the samples already rendered (feedback),
  like V1.5, instead of silence.
- Importing an `.aki` applies the V1.5 load rules (loop normalised).

### Fixed
- **Sample & hold with a changing step** and **reverb / comb filter with a
  variable gain above 128** now sound exactly like AmigaKlang V1.5 (found by the
  C export's random sweep against the real V1.5 renderer).
- A loop generator added in the editor is now in the exported `.asm` / `.bin` /
  `.mod` (and the size readout) straight away, not only after save + reload.

## [1.3.0] — 2026-11-29

### Fixed
- **LOAD EXAMPLE works again.** AmigaKlang's GitHub repository (where the examples
  were fetched from) is gone, so every click showed "Couldn't reach GitHub". The 17
  example patches now ship with funklang (with their authors' permission) and load
  from the site itself; the dead "AmigaKlang on GitHub" link is removed and the
  example authors are credited in ABOUT.

### Added
- **`.mod` export.** The EXPORT panel can now download an empty ProTracker
  module with every instrument's rendered 8-bit sample baked into the matching
  sample slot (name, length, volume, loop) — so the synthesized samples drop
  straight into a tracker. (`src/codegen/mod.ts`)

## [1.2.1] — 2026-06-11

### Added
- The footer shows the **build version** (e.g. `v1.2.1`), left-aligned at the
  start of the bar.

### Changed
- The top-menu **CODE** item is now **EXPORT**; **HELP** sits between EXPORT and
  ABOUT and reads as text (was a `?` icon).
- The **OUTPUT / MASTER V1** routing control moved from the top menu to the
  footer — a per-instrument toggle, now always visible (including on mobile).
- Lighter, more legible status-bar text.
- About modal links: label the Pouët link **AmigaKlang Pouët**, and link the
  **funklang source + issue tracker** repo (dropped the published-site link).
- Reworded the sample-import note: samples already in a loaded `.akp` are read,
  played, and exported — only importing a *new* sample (wav/raw/mic) isn't built
  in the editor yet.

### Fixed
- **AmigaKlang GitHub links** now point at the real source,
  `github.com/virgill1974/AmigaKlang` (they pointed at an Archimedes-family
  port). **LOAD EXAMPLE** fetches that repo's `examples/patches` folder.

## [1.2.0] — 2026-06-10

### Added
- **ABOUT / credits modal.** A new `ABOUT` item in the top menu opens a modal
  with the build version, a curated credits/links block, and the changelog
  rendered live from `CHANGELOG.md`. It also notes that other output routes
  (Amiga `.exe`, Atari `.prg`) are done by loading the `.akp` in the original
  AmigaKlang.
- **Touch waveform zoom/pan.** Two-finger drag on the top waveform now zooms
  (up/down, around the gesture centroid) and pans (side-to-side) — previously
  the waveform had no touch zoom/pan at all.

### Changed
- The **PLAY button is now always visible**, right-aligned in the header with a
  `▶ PLAY` label (it was a phone-only ▶ in the menu).

### Removed
- The footer's **selected-instrument / output readout** — it overflowed and
  broke the footer layout in narrow windows, and duplicated what the sidebar and
  OUTPUT chip already show.

### Fixed
- **Mobile audio (iOS).** Declared a `'playback'` audio session so sound plays
  through the phone speaker even with the hardware mute switch on — previously
  audio was audible only with headphones plugged in.
- The instrument length **knob bar no longer collapses to nothing** — it had
  shrunk to ~0px (only the label + number showed); it's a proper draggable bar
  again.

## [1.1.0] — 2026-06-10

### Added
- **Packed size.** Shrinkler (Blueberry's Amiga cruncher) is now compiled to
  WebAssembly and run in the size worker, so the footer shows the
  Shrinkler-packed `.bin` size (after `→`) next to the raw size — the rough
  shipped cost. Size-identical to native Shrinkler. (`src/asm/shrinkler/`)
  The **size breakdown** and the **op picker** now show the shrinkled delta too
  (raw → shrinkled) per phase / per op, not just the raw `.bin` delta.
- The op picker explains, in its description strip, **why** an op is disabled
  (e.g. loop_gen must be last / only one allowed).
- **More phone tuning.** Selected instrument stays centered in the collapsed
  rail (all 31 reachable); top waveform is shorter to free room for phases;
  `dvh` + safe-area inset so the last phase's `[+]` clears Safari's bottom bar;
  an always-visible ▶ play button in the top bar; auto-play forced on (the mute
  toggle is hidden on phones).
- **`LICENSE`** — MIT for funklang's own code (bundled vasm + the AmigaKlang/
  Aklang2Asm-derived parts stay under their own terms; see THIRD-PARTY-NOTICES).
  `package.json` license/author/description/keywords filled in.
- **Mobile / portrait support.** Added the `viewport` meta tag (which lets the
  existing editor container-queries and sidebar-collapse actually fire on a
  phone) and phone-tuned the surrounding chrome (footer, modals, touch targets).
- **LOAD EXAMPLE.** The help modal's intro box now has a `LOAD EXAMPLE` button
  that fetches the archieklang patches folder live from GitHub, lists the
  patches, and loads the chosen one straight into the editor — no
  download-then-OPEN PATCH round-trip. Lazy + session-cached; loading a remote
  patch shows on the footer activity light.
- **Footer activity light.** The bottom-right badge is now a real status light:
  it blinks `ASSEMBLING` / `SHRINKLING` while the `.bin` is built or packed,
  `PLAYING` while audio sounds, and rests at a steady `READY` when idle (it used
  to just blink `READY` meaninglessly).
- `THIRD-PARTY-NOTICES.md` — attribution + terms for vasm, the Emscripten runtime,
  and the reimplemented AmigaKlang/Aklang2Asm work.

### Changed
- **Footer size readout.** The exact and packed `.bin` figures now show plain
  byte counts (no redundant kB rounding), the packed figure is labelled
  **shrinkled**, and the two are colour-coded (amber = exact, green = shrinkled).
- New-instrument default sample length is now **8 KB** (was 12 KB).
- The op picker now **prefills every op's exact size delta** when it opens (was
  computed lazily on hover). When **changing** an existing slot's op it shows the
  signed delta of *replacing* it — so e.g. reverb → add reads as a **negative**
  value (the patch shrinks); inserting a new op is still add-only (≥0).
- Trimmed the help modal (it had grown very verbose).
- Renamed `sizelab/` → `groundtruth/` (it's the oracle/fixtures/verification layer
  now, not the deleted size estimator).
- Corrected the vasm license wording (source-available freeware, not "free for use").

### Removed
- The audio mute / autoplay toggle. **Audio now always plays on every edit**, on
  desktop and mobile alike (Space or the top-bar ▶ replay on demand).

### Fixed
- The collapsed top-menu (hamburger) dropdown now opens anchored to the ☰
  button instead of floating off in the top-right corner.
- A REQUIRED input left unwired (e.g. reverb/add/filters with no var-source) now
  flags the instrument red and the dropdown red — that patch can't assemble at
  all, so the size correctly reads "unavailable" rather than silently failing.
- Removed the misleading "· shared" tag from op costs. This build inlines each op
  at every use (no shared subroutines), so an op is *not* cheaper when already in
  the patch — e.g. each reverb costs ~485 B every time. The cost shown is simply
  that op's own size in context.
- Op-picker add-costs showed `+0 B` for every op (the trial slot lacked an output
  variable, so codegen skipped it). Now they reflect real byte deltas.
- Instruments using a feedback variable (read of a var written by a later slot) are
  no longer flagged red — only a variable no slot writes is invalid.
- loop_gen is enforced as the single, last op across insert / op-change / drag.

## [1.0.0] — 2026-06-09

First public release. A browser reimplementation of Jochen "Virgill"
Feldkötter's **AmigaKlang** synthesizer/editor.

### Added
- **Patch editor** — instruments × phases (ops) with live knobs, drag-reorder,
  clone expansion, per-note audition, autosave, undo/redo, `.akp`/`.aki`
  load & save. Hamburger menu collapse on narrow screens.
- **Bit-exact audio engine** (`src/dsp/`) — a from-scratch reimplementation of the
  AmigaKlang rendering core, verified sample-for-sample against reference renders.
- **In-browser Amiga code generation:**
  - `emitAkGenerate` (`src/asm/akgen/`) — a **byte-exact** TypeScript port of
    *Aklang2Asm V1.1 by Dan/Lemon*; produces the `AK_Generate` m68k routine.
  - **vasm-WebAssembly** (`src/asm/vasm/`) — vasm 2.0e compiled to WASM, assembles
    the m68k source to a raw `.bin` entirely client-side.
  - **CODE** export panel — downloads the `.asm`, the C generators, and the exact
    Amiga `.bin` for the current patch.
- **Exact size readout** — the footer shows the patch's real assembled `.bin`
  byte count (assembled off-thread in a Web Worker), not an estimate. Click for a
  per-phase breakdown ("bytes freed by deleting this phase"); the op picker shows
  each op's exact add-cost on hover. Unassemblable patches read "size unavailable".
- **Docs** — `docs/bin-format.md` (the `.bin` format + calling convention),
  `docs/architecture.md` (module map), `docs/klang-behavior.md`,
  `docs/dsp-reference.md`.

### Known limitations
- **No sample import.** funklang targets fully synthetic instruments; imported
  raw samples (`.raw` in the original tool) are not supported. The C/asm
  generators reference an external-samples pointer but the editor never populates
  it.
