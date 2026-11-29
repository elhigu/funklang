# Sync funklang `main` with AmigaKlang V1.5 / aklang2asm 1.23 — design

Date: 2026-11-28 · Status: draft for approval

## Intent

funklang's `main` is the public, released mirror of the *real* AmigaKlang. The
rule (user, 2026-11-28): **`main` contains exactly the features of the actual
AmigaKlang; anything funklang-only and still in progress lives on its own
feature branch until upstream has it.**

Upstream has moved: Virgill released the **AmigaKlang ImGui editor V1.5**
(October 2026, .NET 8 rewrite) together with **aklang2asm V1.23** (Dan/Lemon).
funklang still mirrors **GUI V1.00** (audio checked against the old C
`synthnodes.h`) and **aklang2asm V1.1** (byte-exact asm port). This project brings
`main` up to V1.5 / 1.23 in behaviour *and* features.

What the rule covers (user, 2026-11-28): *"funklang is a better UX for
supporting all softsynth features that the OG app provides. So those extra
features, which do not change synth functionality, are ok to have."*

- **In scope of the mirror rule:** what instruments can do and how they sound,
  the ops, the patch/instrument file formats, and the generated Amiga code.
- **Free to differ:** editor UX and tooling that leave the synth unchanged.
  Examples are the exact-size footer and breakdown, the in-browser `.bin`
  (vasm assembling upstream's asm), feedback marking for variable references,
  and the touch tuner. These stay on `main`.

## Goals

1. **Fidelity references move to V1.5.** Audio is bit-exact against the V1.5
   renderer (`AmigaKlang.Core.dll`), generated asm is byte-exact against
   aklang2asm 1.23. "Byte-exactness is sacred" (AGENTS.md rule 2) keeps its
   meaning, re-pointed at the new oracles.
2. **Every V1.5 synth/patch feature is available in funklang**, except the
   non-goals below: new ops, new file sections, 12 imports + ADPCM, sample
   import, the pattern sequencer the Sample Mixer needs, and the new sample/asm
   exports.
3. **`.akp`/`.aki` written by V1.5 round-trip losslessly** through funklang, and
   funklang's saves load in V1.5.

## Non-goals

- Amiga `.exe` and Atari `.prg` builders (user, 2026-11-28: "this is fine" to
  keep them out). Consequently the **exe text** (`AKTX` section) is preserved on
  load/save but gets no editor UI.
- V1.5's look-and-feel: the Amiga/Atari/Archimedes designs, Topaz-font toggle,
  window behaviour and command-line flags.
- **Vocoder stays unsupported**, per the user's earlier rule (klang-behavior.md,
  2026-05-29). V1.5 still has it; it remains loadable and no-op, as today.
- Supporting both V1.00 and V1.5 behaviour side by side. No version switch.
- **No pattern sequencer editor** (user, 2026-11-29: "no need to implement the
  sequencer"). Patterns load/save losslessly and the Sample Mixer *plays* them, but
  funklang offers no way to author patterns, so the Sample Mixer op is not offered in
  the op picker (an existing one shows and works).
- **The C export is not a non-goal** (user, 2026-11-29): it is back on `main`,
  updated to V1.5 (bit-exact when compiled); only the gcc/wine "Export Amiga
  Binary" builder stays out.
- **No Amiga `.exe` / test-exe builder and no bundled emulator** (user, 2026-11-29:
  running a downloaded file on an Amiga happens outside funklang). For by-ear
  verification funklang exports a **test `.mod`** instead (Phase 5).

## Anti-goals

- `main` drifting from upstream, in either direction: funklang-only features
  appearing on `main`, or upstream behaviour being "improved" instead of mirrored.
- Losing data from a V1.5 patch silently (unknown sections dropped on save).
- Shipped code depending on the oracles (`groundtruth/` isolation stays).

## Constraints

- AGENTS.md golden rules: version bump + CHANGELOG on release, byte-exactness,
  no `groundtruth/` imports from `src/`, help modal updated in the same commit as
  any UX change, `npm run typecheck && npm test && npm run build` green per
  feature.
- Working agreements: red test before every fix, user-stated Klang rules
  appended to `docs/klang-behavior.md`, work lands via GitHub PRs (branch +
  `gh pr create`), the user merges and deploys.
- Original-tool artefacts stay **outside the repo**. Oracles are resolved via
  `tools/external-paths.ts` (env-overridable, sibling-relative defaults); suites
  that need a missing artefact skip cleanly.
- `main` currently has an uncommitted relocation of the test tooling
  (`tools/external-paths.ts` and friends) and one unpushed commit (`.mod`
  export). Both are main-track: V1.5 has "Export Samples to mod", and the tooling
  is not a feature. They land first, in their own PR, untouched by this design.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Re-point the oracles to V1.5, then add features in ordered PRs** | Old patches change sound where upstream changed (loop gen etc.), exactly like in the real tool; the frozen fixtures are regenerated once | **Chosen.** It is the only option where `main` == upstream. |
| B. Keep V1.00 behaviour, bolt the new features on | Cheaper now, but `main` would match neither release; new ops need 1.17+ asm anyway | Rejected. |
| C. A "target version" switch supporting both | Doubles the surface and the test matrix; the user doesn't want V1.00 kept | Rejected. |

## The oracles (decided)

**Audio oracle: the real V1.5 renderer.** A tiny .NET 8 console harness (out of
`src/`, under `tools/refrender-v15/`) references the user's local
`AmigaKlang.Core.dll` (extracted from the V1.5 single-file bundle; it is *not*
committed). It does `PatchFile.LoadPatch` → `new Renderer(p).RenderAll()` and
writes `sample[instr]` (8-bit), and `Renderer.RenderWide` (16-bit) when asked, to
stdout. Spiked on 2026-11-28: it builds offline with the nix `dotnet-sdk-8.0.414`
and renders `Virgill - colombia.akp` correctly. It replaces the `synthnodes.h`
`tools/refrender` C harness as the bit-exact reference. The C harness and
`synthnodes.h` are retired.

The real DLL, extracted from the release bundle and not rebuilt from decompiled
sources, is kept at `../reference/AmigaKlang-v15-bundle/AmigaKlang.Core.dll`.
That path is the default for `AKLANG_V15_CORE_DLL`. The extractor
(`../reference/AmigaKlang-new-decompiled/unbundle.py`) re-creates it from
`AmigaKlang.exe`. *(builder's call)*

**Asm oracle: aklang2asm 1.23** (`.NET Framework 4.8` exe; runs under `mono`,
verified) through the existing `groundtruth/harness/asm-bin.ts`. A new
`external-paths` entry points at the V1.5 `exe_creator/aklang2asm.exe`.

**Reading material (not oracles):** the decompiled V1.5 sources at
`../reference/AmigaKlang-new-decompiled/` (`AmigaKlang.Core/…`, `aklang2asm/…`).
New `external-paths` entries: `AKLANG_V15_DIR` (default
`../AmigaKlang_2026-11`), `AKLANG_V15_CORE_DLL`, `AKLANG2ASM_V123_EXE`.

**Corpus:** the 17 V1.5 example patches are byte-identical to the existing
corpus. Because no example uses the new sections, the builder generates
verification patches that exercise every new feature (bytebeat, mixer, clone
transpose, 12 imports, ADPCM, loop offsets below len/2, two reverbs, an
over-running chordgen). They go through the existing
`groundtruth/tools/gen-verification-patches.ts` route and live outside the repo
like the rest of the corpus. Only their frozen *outputs* (hashes/asm) are
committed, as today.

## Phases (one PR each, in order)

Each phase is its own PR against `main` and leaves `main` consistent and
releasable. Until a phase adds an op, its slots load and are kept on save,
but render silent and are marked unsupported in the picker, the same way
vocoder is today. *(builder's call)*

### 0. Land the pending main-track work
The `external-paths` tooling relocation plus the `.mod` export commit. This PR
is independent of V1.5.

### 0b. Move the C export off `main` (later reversed: see below)
> **Superseded 2026-11-29.** The user asked for the C export back ("useful for
> compiling functions to other platforms") with V1.5's semantics; it returned to
> `main` as a funklang extra that renders V1.5's sound exactly when compiled
> (plan `docs/superpowers/plans/2026-11-29-v15-c-export.md`, klang-behavior.md
> 2026-11-29). The removal below is history.
V1.5 removed the C generators and "Export Amiga Binary". Once the sound
reference switches to V1.5, the C output would synthesise with V1.00 behaviour,
which changes what the synth does. It therefore leaves `main` (applying the
user's rule above; this is my reading, not their explicit choice).
- **Branch:** push `feature/c-export` from the current `main` first, so the
  work is preserved there.
- **Remove from `main`:** the C generator (`emitInst` and its C-only helpers in
  `src/codegen/`), the CODE panel's C entries, `groundtruth/exporter/`, the
  wine/gcc harness (`export-bin.ts`, `compile.ts`, `build-sandbox.ts`,
  `wine-env.ts`) and the `export:bin` / `compile:smoke` scripts.
- **Docs:** remove the README / `docs/bin-format.md` asm-vs-gcc material.
- **Keep:** `emitDanScript` (the asm route needs it) and everything that
  shares code with it.
- **Help modal and CHANGELOG:** updated in the same PR.

### 1. Re-point fidelity to V1.5 (behaviour of the existing 25 ops)
DSP (`src/dsp/`), port from `AmigaKlang.Core` and verify against the harness:
- **loop_gen:** crossfade length `fd = min(loopLength, loopOffset)`, start
  `loopOffset + loopLength − fd`, mix `(a*fall + b*rise)*2 >> 16`, no 2-byte
  overrun. `fd == 0` means no crossfade.
- **Loop normalisation** (`NormalizeLoop`): offset rounded up to even and
  clamped to `0..len−2`; length = len − offset. Applied on load and render.
  This **replaces the 2026-05-26 loop rule** (minimum offset len/2) in
  `docs/klang-behavior.md`, `src/patch/loop-rules.ts`, `src/codegen/loop-norm.ts`
  and the help text. The doc gets a dated entry recording that upstream changed
  the rule.
- **reverb:** per-slot comb bank (`16 + slot*8`), so two reverbs in one
  instrument have independent state.
- **chordgen:** a voice past the end of its source reads 0.
- **clone:** transpose via a 16.16 phase accumulator,
  `step = 65536 + (t<0 ? t : 2t)`, range −32768..32830, modulatable from V1–V4.
  The reverse 8-bit path keeps its upstream off-by-one.
- Anything else the harness shows differing from today's engine is ported the
  same way. The ops listed above are the known deltas, not a ceiling.

akgen (`src/asm/akgen/`), port from aklang2asm 1.23 and verify against the oracle:
- **Header:** V1.23 banner plus changelog block, `a0` comment, the
  `AK_TMP_LEN` / `AK_VERSION equ 123` / `AK_16BIT equ 0` equs.
- **LoopGenerator** rewrite (constant step `8388352/fd`, `lea -RL(a0),a1`, the
  `AK_FINE_PROGRESS_LEN` change).
- `onepole_flt` mode-1 overflow clamp.
- `dly_cyc` power-of-two gain becomes `asr.w #n,d4`. The deliberate `@d4`
  reproduction in `ops.ts` goes away.
- `chordgen` end-of-source checks (`ChordChecks`).
- Label renames `NoCloneR_` / `NoCloneIS_`.
- External-sample loop changes for more than 8 imports and for ADPCM; these
  only matter once phases 2 and 4 exist but must be byte-exact when they do.
- `CloneTranspose` (needed now, because clone transpose becomes reachable).
- The README / `docs/bin-format.md` temp-buffer size: `a1` is now
  `AK_TMP_LEN` bytes, not a fixed 36864.

Regenerate every frozen fixture (`tests/asm/akgen/fixtures`, `bit-exact`
hashes) from the new oracles in this PR. The diff of regenerated fixtures is
reviewed as part of the PR.

### 2. File format: V1.5 `.akp` / `.aki`
- **Tagged sections after the 8 legacy imports.** Each is int32 tag, int32
  version (1), payload. Tags are LE int32:
  - `AKSQ` (`1364413249`): patterns.
  - `AKIM` (`1296649025`): 12 ADPCM flags plus imports 9–12.
  - `AKBB` (`1111640897`): bytebeat formulas.
  - `AKTX` (`1481919297`): exe text.
- **Write rules:** each section is written only when needed, in the order
  above. Readers accept any order. A version above 1 or an unknown tag is a
  clear error, as in V1.5.
- **Layout and validation source:** `PatchFile.cs`, `Patch.cs`, `Pattern.cs`.
  This covers clamping pattern values on load.
- **`.aki`:** an optional `AKBB` tail after the 668-byte body.
- **Patch model:** `N_IMPORTS` becomes 12, plus ADPCM flags per import, 16
  patterns, formulas per slot, and the exe text.
- **Round-trip tests:** a V1.5-written file with every section is byte-identical
  after load → save. Old V1.00 files are still byte-identical, since no section
  is written for default data.

### 3. New ops: Bytebeat (26), then Sample Mixer (25) playback (no sequencer editor)
- **`op-metadata` entries:** add both ops with their params and the editor
  rules from `Validation.cs`. The mixer may only use earlier instruments and is
  not allowed in instrument 1; a bytebeat formula must parse. Add the
  "more than 8 work buffers" warning.
- **Bytebeat:**
  - Expression parser and evaluator over unsigned 16-bit `t`, with C operators
    including `?:`, hex literals, `x/0 = 0`, shifts ≥ 16 giving 0, and at most
    120 characters.
  - Output `(short)(((v&0xFF)−128)<<8)*gain>>7`.
  - Formula editor with an error line, plus the examples list.
  - DSP, akgen `BytebeatOp`/`BytebeatExpr`, and dan-script
    `bytebeat(gain,formula)` must all be byte-exact.
- **Sample Mixer:**
  - DSP per `Renderer.cs` / `Sequencer.cs`, and the akgen `SampleMixer`.
  - The dan-script `samplemixer(...)` line per `ExeCreator.BuildScript`.
  - **No pattern sequencer UI** (scope change 2026-11-29). The mixer renders and
    exports the patterns already in a loaded patch; the op is not offered in the
    picker. Its slot shows its pattern number read-only. Instrument reordering
    re-points pattern instrument references the way V1.5 does.

### 4. Imports: the sample library and ADPCM

**Sample library** (user, 2026-11-29: "sample library should be implemented …
as a popup window from menu so that it works ok also in mobile devices"; upload
"wav, raw, mp3 or basically any encoded audio and trimming it before saving";
"take either left, right or mixed … space / play button should playback the
trimmed area"; "allow to select speed up if necessary to tune the sample rate …
slowdown is also fine if the original samplerate is over 16k").

- **SAMPLES** in the top menu opens a popup (same modal pattern as EXPORT / HELP,
  usable on a phone) listing the 12 import slots: name, length, ADPCM flag, and
  the import budget (used / 32767 bytes, ADPCM counts half).
- **Load** any audio the browser can decode (`decodeAudioData`: WAV, MP3, OGG,
  FLAC, M4A …) or RAW (8-bit signed, as V1.5).
- **Channel:** left, right or mixed (mono average) for multi-channel sources.
- **Rate:** the decoded audio is resampled to a chosen target rate before it is
  stored. Default 16574 Hz (the C-3 rate: the sample plays at its original pitch
  at C-3). The user can speed it up (lower target rate → fewer bytes, higher
  pitch at C-3) or, when the source is above 16 kHz, slow it down (higher target
  rate, up to the source rate; storing at the source rate = V1.5's
  no-resampling import). The popup shows the resulting pitch / speed at C-3.
- **Trim** in funklang's existing wave view (zoom, pan, drag handles) with a
  start and an end handle. The selection is clamped: minimum 2 samples (even),
  maximum min(65535, what is left of the 32767-byte budget for this slot, ADPCM
  counting half) — the handles stop at the limits.
- **Space / ▶** plays the trimmed area as the Amiga will (8-bit, at the C-3 rate,
  ADPCM-decoded when ADPCM is on).
- **Save** writes the trimmed 8-bit data to the chosen slot with an editable
  name; **Clear** empties a slot; **ADPCM** toggles 4-bit storage (the patch keeps
  the 8-bit data, as V1.5).
- The imported-sample op (20) leaves "unsupported" and offers slots 1–12.

**ADPCM** (V1.5 `Adpcm.cs`, aklang2asm 1.23 `ImportedSampleAdpcm` / `AdpcmCode`):
- Yamaha-style 4-bit encoder/decoder per `Adpcm.cs`; the renderer plays the
  decoded data (bit-exact vs V1.5), the 16-bit path uses `DecodeWide`.
- akgen: the ADPCM ext-address branch in `Main`, `ImportedSampleAdpcm`,
  `AdpcmCode`, the `Isamp`-equivalent layout (delta samples first, then the ADPCM
  blobs) — byte-exact (text + bytes).
- Size readout / budget count ADPCM imports at half size.

### 5. Exports
- **WAV:** the current instrument, and all used instruments, as 8-bit mono at
  16574 Hz with a `smpl` loop chunk when loop_gen is used.
- **XM:** 16-bit samples from the wide render. Either a new 12-channel module,
  or replace the samples in an existing XM and keep its song.
- **`.mod` into an existing module:** overwrite all sample data and keep the
  song.
- **New-module path:** align it with V1.5's `ModFile.ExportSamples`. If the
  phase-0 export's bytes differ from upstream's new module, upstream wins.
- **Byte-exact checks:** the WAV, XM and `.mod` writers are byte-exact against
  the Core DLL harness (extra harness modes). *(builder's call)*
- **Test `.mod`** (funklang extra, 2026-11-29): EXPORT → "test .mod" — every
  non-empty instrument baked into its sample slot (as the `.mod` export), plus
  patterns that play the instruments one by one at C-3 (speed 1, 20 ms rows):
  each plays once, a looped one then plays its loop twice before a C00 volume
  cut, then 0.5 s of silence. Any tracker plays funklang's rendered samples;
  the original AmigaKlang's "Export Amiga Exe" with this `.mod` makes the Amiga
  render the samples itself and play the same sequence, for by-ear comparison.
- **16-bit UNZ asm** (`-unz`, `exemusic16.asm`) and **Archimedes ARM asm**
  (`-arm`, `arcmusic.asm`). Both are byte-exact ports with oracle fixtures.
  These are text exports in the EXPORT panel; ARM has no assembler or `.bin`
  route in funklang.

## Smaller parity items

Small parity items go into whichever phase touches them; the builder checks each
against V1.5:
- The oscillator note picker: C-3 = 2048, ProTracker tuning.
- Tooltip and help texts for the new ops.
- Chip-budget presets (256K, 512K, 1M, 2M).
- Wiring-error markers.

The help modal and the About credits are updated with each phase. The credits
gain kieran/Bitshifters (ArchieKlang) for the ARM generator.

## Left to the builder

- Module layout inside `src/` for the parser, sequencer and ADPCM.
- The UI shape of the sequencer and import screen, within funklang's existing
  look.
- How the harness exchanges data with the tests: stdout bytes like today's
  `refrender`, or a batch mode for speed.
- Version numbers per release. Release and deploy remain the user's.
