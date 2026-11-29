# V1.5 sync — Phase 5b (16-bit UNZ asm + Archimedes ARM asm) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the EXPORT panel offers AmigaKlang V1.5's two extra asm exports — `exemusic16.asm`
(aklang2asm `-unz`, 16-bit samples for Platon42's UNZ player) and `arcmusic.asm` (aklang2asm
`-arm`, ARM code for the Acorn Archimedes) — both text byte-identical to aklang2asm 1.23.

**Architecture:** UNZ is the 68000 generator with two flags (`wide`, `unz`) threaded through
the existing port (`framework.ts` / `ops.ts`) exactly where `Program.cs` tests them, plus the
four UNZ helpers (`UnzHeaderCode`, `UnzMap`, `UnzVarsCode`, `UnzGeneratorsCode`) in a new
`unz.ts`. ARM is an independent class in 1.23 (`ArmGenerator.cs`, its own script parser), so
it becomes its own module `arm.ts`. Both are verified like the 68000 path: frozen oracle
fixtures (vitest, no mono) + a real-oracle sweep (`check-real.ts`).

**Tech Stack:** TypeScript (strict), Vitest, mono + aklang2asm 1.23 (oracle, dev only), vasm-WASM.

**Spec:** [docs/superpowers/specs/2026-11-28-amigaklang-v15-sync-design.md](../specs/2026-11-28-amigaklang-v15-sync-design.md) §5 (last bullet), "Smaller parity items" (credits).

**Branch:** `v15/5b-asm-targets`, stacked on `v15/4-sample-library` (PR #8). A parallel branch
(`v15/5-exports`) edits the same EXPORT panel / help / CHANGELOG: keep those edits small and additive.

**Reference (read-only, outside repo):** `../reference/AmigaKlang-new-decompiled/aklang2asm/Aklang2Asm/`
`Program.cs` (every `wide` / `unz` branch; `UnzHeaderCode` 2717, `UnzMap` 2787, `UnzVarsCode`
2836, `UnzGeneratorsCode` 2873), `ArmGenerator.cs` (whole file);
`AmigaKlang.Core/…/ExeCreator.cs` (`BuildAsm16Bat`: `aklang2asm script.txt exemusic16.asm -unz`,
`BuildAsmArmBat`: `aklang2asm script.txt arcmusic.asm -arm`); `exe_creator/UNZ_PLAYER.md`.

## Global Constraints

- Byte-exactness is sacred: output text identical to aklang2asm 1.23 run the way V1.5 runs it
  (`-unz` alone, `-arm` alone, script argument `script.txt` — the ARM header prints it).
- Refreezing must not change any existing 68000 fixture (`git diff --stat tests/asm/akgen/fixtures/*.json` empty).
- Red test first; commit per task with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No `.akp` / `.aki` committed; shipped code never imports `groundtruth/`.
- UX change ⇒ help modal + CHANGELOG `[Unreleased]` in the same commit; About credits gain kieran/Bitshifters (ArchieKlang).
- Gate: `npm run typecheck`, `npx vitest run`, `npm run build`, `check-real.ts` for 68k + UNZ + ARM.

## Review Focus

1. **A patch 1.23 refuses** (bad bytebeat formula; an ARM `Bad(...)` parse failure; a UNZ
   `a2/a3` / "not mapped" error): the emitter throws, the panel disables only that button with
   the reason in its title. Pinned by freezing refusals as `{ error }` fixtures and by the
   check-real refusal/acceptance agreement per target.
2. **Empty instruments under UNZ** get no routine and length 0 in `AK_SamLengths` / the mapped
   `#len` immediates and chord checks (instrument 0 empty, trailing empty, empty clone source):
   covered by the `empty` case and the V1.5 verification set; add a `unz_empty_source` case.
3. **ARM label counters** (`labelNr` is global over instruments, ADSR labels use `instNr_instance`):
   two ADSRs / mixers / ADPCM reads in several instruments — covered by `adsr`, `samplemixer`, `adpcm_mixed`.
4. **C# nullable formatting in ARM** (`{num3}` of a null `int?` prints nothing; `null != 0` is true):
   reachable only through malformed input; the port keeps `number | null` and a `fmt()` helper.
5. **ARM constants** (`Const`: rotated-immediate test, `mvn`, byte-wise `orr`) for steps and row
   lengths ≥ 256 and negative transposes: covered by `samplemixer`, `clone_transpose`, `v15-clone-transpose`.

---

### Task 1: Oracle harness + fixtures for the two targets

**Files:**
- Modify: `groundtruth/harness/asm-bin.ts` — add `aklang2asmText(patch, flag: '-unz' | '-arm'): AsmTextResult`
  (`{ ok, asm?, error? }`), running mono with `cwd` = the temp dir and the relative `script.txt`
  argument (as V1.5's batch files do); no output file ⇒ `ok: false`.
- Modify: `tests/asm/akgen/cases.ts` — add `unz_empty_source` (instrument 1 empty, instrument 2
  clones / chords it, a looped instrument after an empty one).
- Modify: `tests/asm/akgen/freeze.ts` — `--target 68k|unz|arm|all` (default `all`); 68k keeps its
  files in `fixtures/*.json`, the others in `fixtures/unz/*.json` and `fixtures/arm/*.json`
  (`{ name, asm }` or `{ name, error }` for an oracle refusal). Each target clears only its own files.

- [ ] Freeze UNZ + ARM with `--force` (oracle only — no emitter yet), refreeze 68k without force: 68k fixtures unchanged.
- [ ] Commit fixtures + harness + freeze.

### Task 2: UNZ (`emitAkGenerateUnz`)

**Files:**
- Modify: `src/asm/akgen/state.ts` — `wide`, `unz`, `unzInstruments: number[]`, `unzDepends: Map<number, number[]>`.
- Create: `src/asm/akgen/unz.ts` — `unzHeaderCode(st)`, `unzMap(st, code)`, `unzVarsCode(st)`, `unzGeneratorsCode(st)`.
- Modify: `src/asm/akgen/framework.ts` — the `wide` / `unz` branches of `Main` (header, empty instrument,
  `%UNZBUFFERS%`, store, loop stash, `rts` + depends, epilogue, `%SAMPLESIZE%` × 2).
- Modify: `src/asm/akgen/ops.ts` — `chordGenWide`, wide `readSample`, `sampleMixer`, `importedSampleAdpcm`
  (no `clr.b`), `loopGenerator`; `importedSample` keeps its own 8-bit read (1.23 inlines it).
- Modify: `src/asm/akgen/index.ts` — shared script parse; `emitAkGenerateUnz(patch: Patch): string`.
- Test: `tests/asm/akgen/akgen.test.ts` — per case: UNZ text === frozen `fixtures/unz/<case>.json`
  (or throws when frozen as `error`); UNZ text assembles with vasm behind a stub player-data prelude
  (`pd_VirtInstTable`, `pd_ExtSampleTable`, the `IF 0` block's `rs` lines).

- [ ] Red: the UNZ tests fail (`emitAkGenerateUnz` missing). Green: all UNZ cases identical; 68k cases still identical.
- [ ] `freeze.ts --target unz` without `--force` succeeds and `git diff` on fixtures is empty. Commit.

### Task 3: ARM (`emitArmGenerate`)

**Files:**
- Create: `src/asm/akgen/arm.ts` — `emitArmGenerate(patch: Patch, source = 'script.txt'): string`,
  a line-for-line port of `ArmGenerator` (own `Parse` regex builder, `V`/`C`, `Const`/`Rotated`,
  every `Func*`, `WriteHeader` / `WriteInstruments` / `WriteVars`); bytebeat via `tryParseBytebeat`.
  Failures throw `Error('-arm: <what>: \'<text>\'')` like `Bad`.
- Modify: `src/asm/akgen/index.ts` — re-export.
- Test: `tests/asm/akgen/akgen.test.ts` — per case: ARM text === frozen `fixtures/arm/<case>.json`.

- [ ] Red, then green; `freeze.ts --target arm` without `--force` leaves fixtures unchanged. Commit.

### Task 4: Real-oracle sweep over all three targets

**Files:** `tests/asm/akgen/check-real.ts` — per patch, per target (68k text + bytes as today, UNZ
text, ARM text); a refusal on one side must be a refusal on the other. Summary line per target.

- [ ] Run it under mono: every patch matches for every target. Commit.

### Task 5: EXPORT panel, help, About, docs

**Files:** `src/ui/code-export-modal.ts` (buttons `#dl-asm16` "⬇ exemusic16.asm (UNZ 16-bit)" and
`#dl-asm-arm` "⬇ arcmusic.asm (Archimedes)"; disabled with the reason as `title` when CanExport
fails or that generator throws), `tests/ui/code-export-modal.test.ts` (present; disabled on
"Error in instruments"; a click downloads `exemusic16.asm` / `arcmusic.asm` whose text equals
the emitter's), `src/ui/help-modal.ts`, `src/ui/about-modal.ts` (kieran/Bitshifters — ArchieKlang,
the ARM generator; Platon42 for the UNZ player), `THIRD-PARTY-NOTICES.md`, `CHANGELOG.md`,
`README.md`, `docs/architecture.md`.

- [ ] Red UI test, implement, green. Commit.
- [ ] Gate, push, PR against `v15/4-sample-library`.
