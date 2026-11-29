# V1.5 sync — Phase 0b (C export off main) + Phase 1 (V1.5 fidelity) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the V1.00-only C export from `main`, then make funklang's audio bit-exact with the AmigaKlang V1.5 renderer and its generated asm byte-exact with aklang2asm 1.23 for the existing 25 ops.

**Architecture:** Two new oracles replace the old ones:
- a .NET 8 console harness (`tools/refrender-v15/`) that drives the real `AmigaKlang.Core.dll` (render, wide render, script.txt);
- the aklang2asm 1.23 exe under mono.

The DSP engine becomes a sequential whole-patch renderer, like `Renderer.RenderAll`, with a per-instrument cache. akgen and the dan-script emitter are ported delta by delta against the decompiled 1.23 / V1.5 sources until the oracles agree.

**Tech Stack:** TypeScript (strict), Vitest, vasm-WASM, .NET 8 SDK (nix `dotnet-sdk_8`, dev-only), mono (dev-only).

**Spec:** [docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](../specs/2026-11-28-amigaklang-v15-sync-design.md)

**Reference sources (read-only, outside repo):**
- V1.5 Core: `../reference/AmigaKlang-new-decompiled/AmigaKlang.Core/AmigaKlang.Core/` (abbreviated `Core/`). Files: `Renderer.cs`, `Dsp.cs`, `Patch.cs`, `ExeCreator.cs`.
- aklang2asm 1.23: `../reference/AmigaKlang-new-decompiled/aklang2asm/Aklang2Asm/Program.cs` (abbreviated `A123`).
- Old aklang2asm 1.1: `../reference/Aklang2Asm-decompiled/Program.cs` (abbreviated `A11`).
- Real binaries: `../reference/AmigaKlang-v15-bundle/AmigaKlang.Core.dll` and `../AmigaKlang_2026-11/exe_creator/aklang2asm.exe`.

## Global Constraints

- `npm run typecheck`, `npm test`, `npm run build` green at every commit. `tests/dsp/perf.test.ts` is known to be timing-flaky under the full parallel run; it must pass when run alone.
- No `groundtruth/` (or `tools/refrender-v15`) imports from `src/` (`groundtruth/isolation.test.ts`).
- Oracle-dependent suites `skipIf` the artefact is absent. Artefacts are resolved only via `tools/external-paths.ts` (env-overridable).
- No `.akp`/`.aki`/`.bin` committed. Frozen oracle *outputs* (hashes, base64 bytes, asm text) may be committed.
- Every UX-visible change updates `src/ui/help-modal.ts` in the same commit. Every user-stated rule goes into `docs/klang-behavior.md`.
- Red test before every behaviour change. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- One PR per phase: Phase 0b → branch `v15/0b-c-export-off`, Phase 1 → `v15/1-fidelity`, stacked on PR #1 (`chore/external-paths`).

## Review Focus

1. **Loading a V1.00 patch with a loop offset below len/2** (e.g. 4095 on 8192). V1.5 normalises it to even (4096) on load, and the crossfade moves. Expect funklang to normalise the same way on load, render to the same bytes as V1.5, and save the normalised value. Test: Task 5.
2. **Editing an early instrument while viewing a later one** that uses noise, delay or comb. The later instrument's sound depends on earlier instruments, through noise seeds and delay/comb buffer positions. Expect the preview to update and match V1.5. Test: Task 3 `cache invalidates downstream state`.
3. **A clone or chordgen whose source is a later instrument or itself** (an old patch; the UI forbids it). Expect no crash and no hang: the source reads as silence, as in a fresh V1.5 renderer. Test: Task 3.
4. **A sample length of 0 or 2, or an instrument with no slots, in the middle of a patch.** Expect it to render as empty and not disturb the state carried to later instruments. Test: Task 3 corpus run includes `ext_empty_patch.akp`; plus a unit case.
5. **Rendering 31 instruments of 65534 samples each.** Expect the UI to stay responsive and later edits to hit the cache. Test: Task 3 perf case (whole-patch render of the largest corpus patch under 400 ms alone; a single-instrument edit of the last instrument re-renders only that one).

---

## Phase 0b — C export off `main` (branch `v15/0b-c-export-off`)

### Task 1: Remove the C generator and gcc route

`feature/c-export` has already been pushed, which preserves the code.

**Files:**
- Delete:
  - `src/codegen/emit-ilen.ts`, keeping `highestInstrument` by moving it to `src/codegen/emit-inst.ts`.
  - `tests/codegen/emit-ilen.test.ts`, moving its `highestInstrument` cases to `tests/codegen/emit-inst.test.ts`.
  - `groundtruth/exporter/`.
  - `groundtruth/harness/export-bin.ts`, `compile.ts`, `compile*.test.ts`, `compile.smoke.test.ts`, `build-sandbox.ts`, `wine-env.ts`.
- Modify:
  - `src/codegen/emit-inst.ts`: remove `emitInst`; keep `OPNAME`, `emitDanScript` and its helpers.
  - `src/ui/code-export-modal.ts`: drop the `.c` button and the C mention in the note.
  - `package.json`: drop the `export:bin` and `compile:smoke` scripts.
  - `src/ui/help-modal.ts`: the EXPORT text.
  - `README.md`, `docs/bin-format.md`, `docs/architecture.md`, `AGENTS.md`: drop the gcc/C sections and the `export:bin` row.
  - `groundtruth/TOOLCHAIN.md`: drop the gcc fix section.
  - `CHANGELOG.md`: add an `## [Unreleased]` "Removed" entry.
- Test: `tests/ui/code-export-modal.test.ts` (new).

- [ ] **Step 1: Write the failing test** in `tests/ui/code-export-modal.test.ts` (jsdom). Mount the modal, open it with `emptyPatch()`, and assert:
  - `#dl-c` is absent;
  - `#dl-asm`, `#dl-bin` and `#dl-mod` exist;
  - the note text does not contain `C `.
- [ ] **Step 2:** Run `npx vitest run tests/ui/code-export-modal.test.ts`. Expected: FAIL (`#dl-c` exists).
- [ ] **Step 3:** Make the deletions and edits listed above. Grep for leftovers with `grep -rn "emitInst\b\|emitIlen\|export-bin\|compile\.ts\|wine-env\|build-sandbox" src tests groundtruth tools docs README.md AGENTS.md package.json`. Expected: no hits except CHANGELOG history.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run && npm run build`. Expected: green, except the known perf flake.
- [ ] **Step 5:** Commit `feat!: remove the C generator export (upstream AmigaKlang V1.5 dropped it)`, push the branch, and open a PR against `chore/external-paths`. The body links the spec §0b and `feature/c-export`.

---

## Phase 1 — V1.5 fidelity (branch `v15/1-fidelity`, stacked on 0b)

### Task 2: V1.5 oracle harness

**Files:**
- Create: `tools/refrender-v15/RefRenderV15.csproj`, `tools/refrender-v15/Program.cs`, `tools/refrender-v15/README.md`, `tests/_helpers/refrender-v15.ts`, `tests/_helpers/refrender-v15.test.ts`.
- Modify:
  - `tools/external-paths.ts`: add the four resolvers below.
  - `package.json`: add `"oracle:build": "nix-shell -p dotnet-sdk_8 --run 'dotnet build tools/refrender-v15 -o tools/refrender-v15/out'"`.
  - `.gitignore`: add `tools/refrender-v15/out/`, `tools/refrender-v15/bin/` and `tools/refrender-v15/obj/`.

**Interfaces:**
- Produces, in `tools/external-paths.ts`:
  - `v15Dir(): string`, from env `AKLANG_V15_DIR`, default `<siblings>/AmigaKlang_2026-11`.
  - `v15CoreDll(): string`, from env `AKLANG_V15_CORE_DLL`, default `<siblings>/reference/AmigaKlang-v15-bundle/AmigaKlang.Core.dll`.
  - `aklang2asmV123Exe(): string`, from env `AKLANG2ASM_V123_EXE`, default `<v15Dir>/exe_creator/aklang2asm.exe`.
  - `hasV15Core(): boolean`.
- Produces, in `tests/_helpers/refrender-v15.ts`:
  - `hasRefrenderV15(): boolean`. True iff `tools/refrender-v15/out/RefRenderV15.dll` exists and `dotnet` resolves (env `DOTNET`, else `dotnet` on PATH, else the newest `/nix/store/*-dotnet-sdk-wrapped-8*/bin/dotnet`).
  - `refRenderV15(akpPath: string): Int8Array[]` returns 31 entries, each of length `samplelength[i]` (0 for empty).
  - `refRenderWideV15(akpPath: string): Int16Array[]` returns 31 entries.
  - `refScriptV15(akpPath: string): string` returns the exact `ExeCreator.BuildScript` text.
- The harness CLI is `dotnet RefRenderV15.dll <mode> <patch.akp>`:
  - mode `render`: stdout is 31 × (int32 LE length, then bytes);
  - mode `wide`: 31 × (int32 LE length, then int16 LE samples);
  - mode `script`: UTF-8 text from `new ExeCreator(p, tmpRoot).BuildScript(new Renderer(p))` after `RenderAll`.
  - The csproj references the DLL through the MSBuild property `CoreDll` (`/p:CoreDll=…`). The npm script passes the `external-paths` default.

- [ ] **Step 1: Write the failing test** `refrender-v15.test.ts`, wrapped in `describe.skipIf(!hasRefrenderV15() || !hasCorpus())`. On `Virgill - colombia.akp`, instrument 1 has length 8192, and its first 16 bytes equal `00 58 A7 AF BC D1 F6 43 94 99 A1 AB B9 D0 F8 4C` as int8. This was observed in the 2026-11-28 spike.
- [ ] **Step 2:** Run `npx vitest run tests/_helpers/refrender-v15.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the harness, the helper and the `external-paths` entries, then run `npm run oracle:build`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `test: V1.5 AmigaKlang.Core oracle harness (render / wide / script)`.

### Task 3: Sequential whole-patch engine (V1.5 framework semantics)

**Files:**
- Modify:
  - `src/dsp/engine.ts` (rewrite of the driver).
  - `src/dsp/types.ts` and `src/dsp/state.ts`: state split into per-instrument and carried.
  - `src/dsp/ops/osc_noise.ts`, `cmb_flt_n.ts`, `dly_cyc.ts`: state location only.
  - The callers of `renderInstrument` in `src/ui/*`, `src/codegen/mod.ts` and `src/audio/*`, for the length change.
  - `tests/dsp/bit-exact.test.ts`: retarget to the V1.5 oracle.
  - `tests/dsp/perf.test.ts`.
- Test: `tests/dsp/bit-exact.test.ts`, `tests/dsp/engine-sequential.test.ts` (new).

**Interfaces:**
- Produces, in `src/dsp/engine.ts`:
  - `export interface RenderCache` (opaque) and `export function createRenderCache(): RenderCache`.
  - `export function renderPatch(patch: Patch, upTo?: number, cache?: RenderCache): (RenderResult | null)[]` renders instruments `0..upTo` (default 30) in order. Empty instruments yield `null`.
  - `export function renderInstrument(patch: Patch, idx: number, cache?: RenderCache): RenderResult` is a wrapper: `renderPatch(patch, idx, cache)[idx]`, with an empty result for `null`.
  - `RenderResult` is unchanged in shape (`sample: Int16Array`, `slotTaps: Int16Array[]`, `bytes: Int8Array`). The length is now **exactly `sampleLength`**, not `+1`.
  - `CyclicCloneError` is deleted.
- Semantics to port, all from `Core/Renderer.cs` `RenderAll` and `generate` and `Core/Dsp.cs` `Reset`:
  - Noise `g_x1`, `g_x2`, `g_x3` are seeded `0x67452301`, `0xEFCDAB89`, `0` once per `renderPatch` and carried through instruments 0→30.
  - Per instrument, `Dsp.Reset()` clears:
    - the oscillator, sample-and-hold, `buffercyc`, `buffern` and filter state;
    - the ADSR state, `clonepos` and the mixer state.
  - The delay and comb write positions (`dci`, `cfi`) are **not** cleared. They carry across instruments.
  - The variables `v1..v4` are zeroed per instrument.
  - The tick loop is `smp < samplelength` (exclusive).
  - `bytes[smp] = (byte)(v1 >> 8)`. There is no zeroing of bytes 0 and 1.
  - Loop gen runs after the instrument when slot 15 is fn 22 (ported in Task 4).
  - A clone or chordgen source `src` reads that instrument's bytes as rendered *earlier in this pass*. A source `>= idx` reads zeros.
- Cache key per instrument:
  - the instrument's slots and params, sample length and loop values;
  - the referenced source instruments' result identities;
  - the used import data;
  - the incoming carried state (noise seeds, `dci`, `cfi`), compared by value.
  - On a hit, the stored outgoing carried state is reused. Editing instrument k therefore re-renders k, and re-renders later instruments only if their incoming state or their sources changed.

- [ ] **Step 1: Retarget `bit-exact.test.ts` (red).**
  - Fixtures are the corpus, plus loctro, plus every `.akp` in `groundtruth/corpus/real/`.
  - Per patch, call `refRenderV15(path)` once and `renderPatch(parseAkp(...))` once.
  - Per non-empty instrument, assert `{len, sha(bytes)}` equal. Name the cases as today.
  - Wrap it in `describe.skipIf(!hasRefrenderV15() || !hasCorpus())`.
  - Delete `tests/_helpers/refrender.ts` and `tests/_helpers/refrender.test.ts`.
- [ ] **Step 2: Write `engine-sequential.test.ts` (red), with these cases:**
  - **noise continuity:** patch with instrument 0 = noise (len 100) and instrument 1 = noise (len 100). Instrument 1's bytes equal what you get from rendering a single instrument of len 200 and taking samples 100..199. (Same LFSR, carried.)
  - **comb position carries:** instrument 0 has `cmb_flt_n` in slot 0 with delay 7, len 10. Instrument 1 has the same comb. Its output differs from instrument 1 rendered alone (`renderPatch` on a patch where instrument 0 is empty).
  - **later source reads silence:** instrument 0 = clone of instrument 1. All its bytes are 0. No throw.
  - **length exact:** `renderInstrument(p, i).bytes.length === sampleLength`.
  - **cache invalidates downstream state:** with a shared cache, change instrument 0's noise length. Instrument 1's bytes change. Change an unrelated param in instrument 5 (no noise, comb or delay). Instruments 0–4 come back as the same `RenderResult` objects (identity).
  - **empty mid-patch:** instrument 1 has len 0. Instrument 2 still matches a reference where instrument 1 is absent.
- [ ] **Step 3:** Run `npx vitest run tests/dsp/bit-exact.test.ts tests/dsp/engine-sequential.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement `renderPatch`, `createRenderCache` and the wrapper, then update the callers. The UI's waveform, audition and size code hold one `RenderCache` per loaded patch, in `src/ui/app.ts`, reset on patch load.
- [ ] **Step 5:** Run the two files. Expected:
  - `engine-sequential` passes.
  - `bit-exact` passes for every instrument that does not use loop gen, reverb, chordgen or clone. Record the remaining failing case names in the commit message; Task 4 closes them.
- [ ] **Step 6:** Update `perf.test.ts`. Whole-patch render of the largest corpus patch must take under 400 ms alone, and a cached re-render after editing only the last instrument under 60 ms.
- [ ] **Step 7:** Commit `feat(dsp): sequential whole-patch renderer matching AmigaKlang V1.5 RenderAll`.

### Task 4: Port the V1.5 op deltas until bit-exact is fully green

**Files:**
- Modify: `src/dsp/ops/loop_gen.ts`, `reverb.ts`, `chordgen.ts`, `clone.ts`, and any other op the bit-exact diff exposes.
- Modify: `src/schema/op-metadata.ts`, setting the clone transpose range to `-32768..32830`.
- Modify: `groundtruth/tools/gen-verification-patches.ts`.
- Test: `tests/dsp/{loop_gen,reverb,chordgen,clone}.test.ts`, `tests/dsp/bit-exact.test.ts`.

**Interfaces:**
- `applyLoopGen(bytes: Int8Array, loopOffset: number, loopLength: number): void` keeps its signature; only the semantics change.
- `gen-verification-patches.ts` gains `--set v15`. It writes, outside the repo, into the `GROUNDTRUTH_SCRATCH/v15-verification/` dir (new `external-paths` resolver `v15VerificationDir()`), these patches:
  - `two-reverbs.akp`;
  - `chord-overrun.akp` (chordgen voices past the source end);
  - `clone-neg-transpose.akp` (−32768, −16384, +16384, and transpose from v2 driven by an `osc_sine`);
  - `clone-reverse.akp`;
  - `loop-low-offset.akp` (offsets 0, 2, len/4, odd 4095 on 8192);
  - `noise-chain.akp` (noise in instruments 0, 3 and 7).

  `bit-exact.test.ts` also runs every `.akp` in that dir when present.

Delta formulas, verbatim from Core:
- **loop_gen** (`Renderer.loopgen`, `Patch.LoopFade`):
  - `fd = max(0, min(loopLength, loopOffset))`; if `fd == 0`, return.
  - `start = loopOffset + loopLength - fd`.
  - For `i in 0..fd-1`: `a = bytes[start+i]`, `b = bytes[start+i-loopLength]`, `rise = i*(32767*256/fd…)`. Port the exact integer ramp from `Renderer.cs:596-623` rather than this paraphrase.
  - `bytes[start+i] = (a*fall + b*rise)*2 >> 16`.
- **reverb:** comb bank base `16 + slotIndex*8`. `buffern` is sized `(16 + 16*8) × 2048`, and `cfi` is sized to match.
- **chordgen:** a voice position `>= sourceLength` contributes 0 (`Dsp.chordgen` `At()`).
- **clone:**
  - Per-slot `clonepos` (16.16), reset per instrument.
  - `CloneStep(t) = 65536 + (t < 0 ? t : 2*t)`.
  - `pos = clonepos >> 16`; advance only while in range.
  - Forward reads `bytes[pos + offset]`. Reverse reads `bytes[len - pos - offset]` with the 8-bit off-by-one kept.
  - Port this from `Renderer.cs:428-455`.

- [ ] **Step 1:** Generate the v15 verification set and add the unit tests below. Each asserts exact bytes against `refRenderV15` on the matching verification patch, with `skipIf` when the oracle is absent:
  - `loop_gen low offset uses fd=min(len,off) and no overrun`
  - `two reverbs keep independent comb state`
  - `chordgen voice past source end is silent`
  - `clone negative transpose -32768 is one octave down`
  - `clone modulated transpose integrates phase`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Port the deltas. For any remaining `bit-exact` failure, diff the first differing sample against the `Core/` source of the ops involved and port the difference.
- [ ] **Step 4:** Run `npx vitest run tests/dsp`. Expected: all green, including the full bit-exact suite.
- [ ] **Step 5:** Commit `feat(dsp): port AmigaKlang V1.5 loop_gen, reverb, chordgen, clone transpose`.

### Task 5: V1.5 loop rules

**Files:**
- Modify:
  - `src/patch/loop-rules.ts`: `minLoopOffset` returns 0.
  - `src/codegen/loop-norm.ts`: becomes the V1.5 `NormalizeLoop`.
  - `src/patch/normalize.ts`: call it per instrument on load.
  - `src/ui/app.ts` and `src/ui/wave-viewer.ts`: the drag clamp, if they hard-code the old minimum.
  - `src/ui/help-modal.ts`, and `docs/klang-behavior.md` (dated entry: upstream V1.5 changed the rule, quoting the 2026-05-26 rule as superseded).
- Test: `tests/patch/loop-rules.test.ts`, `tests/codegen/loop-norm.test.ts`, `tests/fileio/akp.test.ts`.

**Interfaces:**
- `normalizeLoop(sampleLength: number, loopOffset: number): { off: number; len: number }`:
  - `off = clamp((max(0, loopOffset) + 1) & ~1, 0, max(0, (max(0, sampleLength - 2)) & ~1))`;
  - `len = sampleLength - off`.
- `validLoopOffsets(sl)` returns `0, 2, …, sl-2`.

- [ ] **Step 1: Write the failing tests:**
  - `normalizeLoop(8192, 4095)` gives `{off: 4096, len: 4096}`;
  - `(8192, 0)` gives `{0, 8192}`;
  - `(8192, 9000)` gives `{8190, 2}`;
  - `(2, 0)` gives `{0, 2}`;
  - `validLoopOffsets(6)` gives `[0, 2, 4]`;
  - parsing a V1.00 patch whose instrument has offset 4095 yields `loopOffset === 4096`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Update the help text: the loop start can be anywhere, even, from 0 to length−2.
- [ ] **Step 4:** Run `npx vitest run tests/patch tests/codegen tests/fileio tests/ui`. Expected: green.
- [ ] **Step 5:** Commit `feat: V1.5 loop offset rule (any even offset from 0)`.

### Task 6: dan-script parity with V1.5 `ExeCreator.BuildScript`

**Files:**
- Modify: `src/codegen/emit-inst.ts` (`emitDanScript`), `src/codegen/op-args.ts`, `src/codegen/emit-inst-special.ts`.
- Test: `tests/codegen/dan-script-v15.test.ts` (new); `tests/exporter/emit-dan-script.test.ts` (update expectations).

**Interfaces:**
- `emitDanScript(patch: Patch): string` keeps its signature. Its output equals `refScriptV15(path)` for every corpus/verification patch.
- Known deltas, from `Core/ExeCreator.cs:64-219`:
  - `enva`/`envd` arguments are always literals;
  - `clone(smp,src,offs[,transpose])` gets a 4th argument only when the transpose is non-zero (a variable name or a literal);
  - the loop values written are the normalised ones.
- Anything else the diff shows is ported the same way.

- [ ] **Step 1: Write the failing test.** For every corpus, loctro and v15-verification `.akp`, `emitDanScript(parseAkp(f)) === refScriptV15(f)`. On failure, show the first differing line.
- [ ] **Step 2:** Run it. Expected: FAIL (at least for clone transpose and the loop values).
- [ ] **Step 3:** Port the deltas.
- [ ] **Step 4:** Run `npx vitest run tests/codegen tests/exporter`. Expected: green.
- [ ] **Step 5:** Commit `feat(codegen): dan-script matches AmigaKlang V1.5 BuildScript`.

### Task 7: Retarget the asm oracle to aklang2asm 1.23 and freeze text and bytes

**Files:**
- Modify:
  - `groundtruth/harness/asm-bin.ts`: use `aklang2asmV123Exe()`, still with `-pf`.
  - `tests/asm/akgen/freeze.ts`: freeze `{length, base64, asm}`. The `asm` field is the oracle's text with CRLF normalised to LF.
  - `tests/asm/akgen/akgen.test.ts`: assert bytes, **and** `emitAkGenerate(patch) === frozen.asm`.
  - `tests/asm/akgen/check.ts`: add fixtures.
  - `tests/asm/akgen/fixtures/*.json`: regenerated.
- Test: `tests/asm/akgen/akgen.test.ts`.

**Interfaces:**
- `fixture(key)` gains these keys:
  - `loop_gen`: offsets with RO ≥ RL ≥ 256, RL < 256, and RO < RL, in three instruments;
  - `onepole_mode1`;
  - `dly_pow2_gain`: gains 1, 2, 64;
  - `chordgen_checks`: a source shorter than the instrument, and one longer;
  - `clone_transpose`: literal and variable transpose;
  - `clone_reverse`;
  - `imported`: one delta sample.
- The frozen cases are the existing 4 plus these 7.

- [ ] **Step 1:** Run `nix-shell -p mono --run 'npx tsx tests/asm/akgen/freeze.ts --force'`. Add a `--force` flag that freezes the oracle *without* requiring the emitter to match first; it is needed exactly once for the retarget.
- [ ] **Step 2:** Run `npx vitest run tests/asm/akgen`. Expected: FAIL. Every case has at least the header text differing; the new-op cases fail on bytes.
- [ ] **Step 3:** Commit the regenerated fixtures and the stricter test with message `test(akgen): freeze aklang2asm 1.23 oracle output (text + bytes)`. This is the red commit.

### Task 8: Port aklang2asm 1.23 into akgen

**Files:**
- Modify: `src/asm/akgen/framework.ts` (header, ext-sample loop), `src/asm/akgen/ops.ts`, `src/asm/akgen/state.ts`, `src/asm/akgen/index.ts`.
- Test: `tests/asm/akgen/akgen.test.ts`.

Deltas, with line references in A123:
- **Header, L230–320:**
  - the V1.23 banner and the changelog comment block, copied verbatim;
  - `; a0 = Sample Buffer Start Address (AK_SMP_LEN bytes)`;
  - `AK_TMP_LEN equ <maxLargeBuf*4096>`, `AK_VERSION equ 123`, `AK_16BIT equ 0 ; 1 = 16 bit samples (signed words)`.
- **The ext-sample address loop** uses `moveq #<slots>-1,d7`. The delta conversion is gated on the delta length, L386.
- **LoopGenerator, L2288:** `fd = min(RL, RO)`.
  - `fd <= 0` emits only `; no crossfade: the loop starts at the beginning of the sample`.
  - The loop count is `moveq #fd,d7` when ≤127, else `move.l`.
  - `lea -RL(a0),a1`, or `move.l a0,a1 / sub.l #RL,a1` when RL > 32768.
  - `move.l #(8388352/fd),d6`.
  - `fineProgressLength += fd`.
- **`onepole_flt` mode 1, L1693–1697:** the `bvc.s .NoClampOPFMode1_X` / `spl` / `ext.w` / `eor.w #$7fff` block.
- **`dly_cyc` with a power-of-two gain:** `asr.w #n,d4`, L1225. Delete the deliberate `@d4` reproduction.
- **chordgen:** port `ChordChecks` L2589 and its call at L1785 exactly, including the emit condition.
- **Labels:** `.NoCloneR_` (L2070) and `.NoCloneIS_` (L2256).
- **`CloneTranspose`, L2080:** used when the clone 4th argument is non-zero, for both forward and reverse.

- [ ] **Step 1:** Port the deltas in the order above. After each, run `npx vitest run tests/asm/akgen` and watch the failing count shrink.
- [ ] **Step 2:** Run `npx vitest run tests/asm`. Expected: all green, including size-service and assemble-bin.
- [ ] **Step 3:** Run a full sweep: `nix-shell -p mono --run 'npx tsx tests/asm/akgen/check-real.ts'` over the corpus and the v15 verification set. Expected: every patch PASS on bytes **and** text.
- [ ] **Step 4:** Commit `feat(akgen): byte-exact port of aklang2asm 1.23 for the existing ops`.

### Task 9: Retire the old oracles, update the docs, open the PR

**Files:**
- Delete: `tools/refrender/`.
- Modify:
  - `tools/external-paths.ts`: drop `exeCreatorDir` and `aklang2asmExe` if they are now unused; keep the corpus entries.
  - `groundtruth/TOOLCHAIN.md`: the V1.5 oracles and how to build the harness.
  - `docs/dsp-reference.md`: rewrite its citations to `Core/`.
  - `docs/architecture.md`, `README.md` and `docs/bin-format.md`:
    - "Aklang2Asm V1.1" becomes 1.23;
    - "36864-byte temporary work buffer" becomes "`AK_TMP_LEN` bytes (see the equ in the generated asm)";
    - "matches the original" means V1.5.
  - `AGENTS.md`: rule 2 names the V1.5 renderer and aklang2asm 1.23; add an `oracle:build` command row.
  - `src/ui/help-modal.ts` and `src/ui/about-modal.ts`: the version wording.
  - `CHANGELOG.md`, `[Unreleased]` section:
    - Changed: audio and asm now match AmigaKlang V1.5 / aklang2asm 1.23; existing patches with loop gen, two reverbs, an over-running chordgen or a negative clone transpose sound as in V1.5.
    - Changed: the loop offset rule.
- Test: the full gate.

- [ ] **Step 1:** Grep `grep -rn "synthnodes\|refrender\b\|V1\.1\b\|36864" src tests docs README.md AGENTS.md groundtruth tools`. Expected after the edits: only historical mentions in CHANGELOG and old plans/specs.
- [ ] **Step 2:** Run `npm run typecheck && npx vitest run && npm run build`. Expected: green, except the known perf flake.
- [ ] **Step 3:** Commit `docs: point funklang at AmigaKlang V1.5 / aklang2asm 1.23`, push `v15/1-fidelity`, and open a PR against `v15/0b-c-export-off`. The body lists the sound changes users will hear.
