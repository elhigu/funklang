// src/codegen/test-mod.ts
//
// The test .mod (a funklang extra, not in AmigaKlang): every instrument baked into
// its sample slot exactly like the .mod export (V1.5 `ModFile.WithSamples`, here into
// a song of our own), plus patterns that play the instruments one by one at C-3:
//   - speed 1 (F01 on track 2 of the first row) at the default 125 BPM: one 20 ms tick
//     per row, 50 rows a second;
//   - each instrument longer than 2 samples, in order, triggers on track 1 at C-3
//     (period 214 = 16574 Hz, the rate it was rendered for) and plays once; a
//     loop-generator instrument then plays its loop twice and is cut with C00;
//   - 25 empty rows (0.5 s) before the next one.
// Any tracker plays funklang's rendered samples with it; fed to the original
// AmigaKlang's "Export Amiga Exe", the Amiga renders them itself and plays the same
// sequence, for a by-ear comparison. 64 rows per pattern, at most 64 patterns
// (ProTracker M.K.); instruments that no longer fit are left out of the song (their
// samples are still baked in) and reported.
import type { Patch } from '../patch/types';
import { modWithSamples, newModuleHeader, renderedBytes } from './mod';
import { normalizeLoop } from './loop-norm';
import { usesLoopGenerator, isExportedInstrument } from '../patch/queries';

export const ROWS_PER_PATTERN = 64;
export const MAX_PATTERNS = 64;
/** Speed 1 at 125 BPM: a tick (= a row) is 2.5 / 125 s = 20 ms. */
export const ROWS_PER_SECOND = 50;
/** 0.5 s of silence between two instruments. */
export const GAP_ROWS = 25;
/** ProTracker C-3: period 214 → 3546895 / 214 ≈ 16574 Hz. */
export const C3_PERIOD = 214;
export const C3_RATE = 16574;

/** Rows (20 ms each) that `bytes` samples last at the C-3 rate, rounded up. */
export const rowsFor = (bytes: number): number => Math.ceil((bytes * ROWS_PER_SECOND) / C3_RATE);

export interface TestEvent {
  /** Instrument index (0-based); sample number = instrument + 1. */
  instrument: number;
  /** Absolute row (pattern = row >> 6) of the C-3 note. */
  triggerRow: number;
  /** Absolute row of the C00 cut after the loop played twice; null for a one-shot. */
  cutRow: number | null;
}

export interface TestSequence {
  events: TestEvent[];
  /** Rows the song needs, the last gap included. */
  totalRows: number;
  /** Instruments that did not fit in 64 patterns (not played; still baked in). */
  skipped: number[];
}

/** Where every instrument plays in the test song. */
export function planTestSequence(patch: Patch): TestSequence {
  const capacity = ROWS_PER_PATTERN * MAX_PATTERNS;
  const events: TestEvent[] = [];
  const skipped: number[] = [];
  let row = 0;
  for (let i = 0; i < 31; i++) {
    const ins = patch.instruments[i];
    if (!ins || !isExportedInstrument(ins)) continue;
    if (skipped.length) { skipped.push(i); continue; }
    // What the tracker plays: the .mod header's word counts (V1.5 WriteSampleHeaders).
    const lenWords = (ins.sampleLength >> 1) & 0xffff;
    const loop = normalizeLoop(ins.sampleLength, ins.loopOffset);
    const offWords = (loop.off >> 1) & 0xffff;
    const loopWords = (loop.len >> 1) & 0xffff;
    const looped = usesLoopGenerator(ins) && loopWords > 1;
    const bytes = looped ? (offWords + loopWords) * 2 + 2 * loopWords * 2 : lenWords * 2;
    const rows = rowsFor(bytes);
    if (row + rows + GAP_ROWS > capacity) { skipped.push(i); continue; }
    events.push({ instrument: i, triggerRow: row, cutRow: looped ? row + rows : null });
    row += rows + GAP_ROWS;
  }
  return { events, totalRows: row, skipped };
}

/** One ProTracker cell: sample number, period, effect command + parameter. */
function putCell(m: Uint8Array, row: number, track: number, sample: number, period: number, cmd: number, param: number): void {
  const o = 1084 + (row >> 6) * 1024 + (row & 63) * 16 + track * 4;
  m[o] = (sample & 0xf0) | ((period >> 8) & 0x0f);
  m[o + 1] = period & 0xff;
  m[o + 2] = ((sample & 0x0f) << 4) | (cmd & 0x0f);
  m[o + 3] = param & 0xff;
}

/** The test song without samples: V1.5's new-module header, our orders and patterns. */
export function buildTestSong(patch: Patch): Uint8Array {
  const seq = planTestSequence(patch);
  const patterns = Math.max(1, Math.ceil(seq.totalRows / ROWS_PER_PATTERN));
  const m = newModuleHeader(patch, patterns);
  const title = 'funklang test';
  for (let i = 0; i < title.length; i++) m[i] = title.charCodeAt(i);
  m[950] = patterns;
  for (let k = 0; k < patterns; k++) m[952 + k] = k;
  putCell(m, 0, 1, 0, 0, 0x0f, 0x01); // F01: speed 1
  for (const e of seq.events) {
    putCell(m, e.triggerRow, 0, e.instrument + 1, C3_PERIOD, 0, 0);
    if (e.cutRow !== null) putCell(m, e.cutRow, 0, 0, 0, 0x0c, 0x00); // C00: volume 0
  }
  return m;
}

/** The test .mod: the song plus every instrument's rendered sample (V1.5 WithSamples). */
export function emitTestMod(patch: Patch): { bytes: Uint8Array; skipped: number[]; played: number } {
  const seq = planTestSequence(patch);
  return {
    bytes: modWithSamples(buildTestSong(patch), patch, renderedBytes(patch)),
    skipped: seq.skipped,
    played: seq.events.length,
  };
}
