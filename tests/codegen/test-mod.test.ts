// @vitest-environment node
//
// The test .mod (funklang extra): every instrument baked into its sample slot exactly
// like the .mod export (V1.5 WithSamples), plus a song that plays the instruments one
// by one at C-3 (period 214) at speed 1 / 125 BPM — 20 ms rows: once, a looped one then
// its loop twice and a C00 cut, then 0.5 s (25 rows) of silence before the next.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch } from '../../src/patch/types';
import {
  rowsFor, planTestSequence, buildTestSong, emitTestMod,
  ROWS_PER_PATTERN, MAX_PATTERNS, GAP_ROWS, C3_PERIOD,
} from '../../src/codegen/test-mod';
import { modSongLength, emitMod } from '../../src/codegen/mod';
import { refModV15, hasRefrenderV15 } from '../_helpers/refrender-v15';
import { exportPatch, exportPatchLoaded, writeTmpAkp } from '../_helpers/export-patch';
import { writeTmp } from '../_helpers/module-synth';
import { parseAkp, serializeAkp } from '../../src/fileio/akp';

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const saw = { ...emptySlot(), fn: 2, outVar: 1, freqVal: 900, gainVal: 64 };
const loopGen = { ...emptySlot(), fn: 22, outVar: 1 };

function patch(specs: Array<{ i: number; len: number; loopAt?: number }>): Patch {
  const p = emptyPatch();
  for (const s of specs) {
    const ins = p.instruments[s.i]!;
    ins.name = `i${s.i}`; ins.sampleLength = s.len;
    ins.slots = s.loopAt === undefined ? [saw] : [saw, loopGen];
    ins.loopOffset = s.loopAt ?? 0; ins.loopLength = s.len - (s.loopAt ?? 0);
  }
  return parseAkp(serializeAkp(p));
}

/** Cell `ch` of absolute row `row`. */
function cell(mod: Uint8Array, row: number, ch: number): { sample: number; period: number; cmd: number; param: number } {
  const o = 1084 + (row >> 6) * 1024 + (row & 63) * 16 + ch * 4;
  return { sample: (mod[o]! & 0xf0) | (mod[o + 2]! >> 4), period: ((mod[o]! & 0x0f) << 8) | mod[o + 1]!, cmd: mod[o + 2]! & 0x0f, param: mod[o + 3]! };
}
const EMPTY = { sample: 0, period: 0, cmd: 0, param: 0 };

describe('test .mod — row math', () => {
  it('a row is 20 ms: 16574 Hz × 0.02 s = 331.48 samples, rounded up', () => {
    expect([ROWS_PER_PATTERN, MAX_PATTERNS, GAP_ROWS, C3_PERIOD]).toEqual([64, 64, 25, 214]);
    expect(rowsFor(0)).toBe(0);
    expect(rowsFor(1)).toBe(1);
    expect(rowsFor(3315)).toBe(11); // 3315 * 50 / 16574 = 10.0006
    expect(rowsFor(3314)).toBe(10);
    expect(rowsFor(16574)).toBe(50);
  });

  it('a one-shot plays once, then 25 empty rows; a looped one plays once + its loop twice, then C00', () => {
    const seq = planTestSequence(patch([{ i: 0, len: 3314 }, { i: 2, len: 4000, loopAt: 1000 }]));
    expect(seq.events).toEqual([
      { instrument: 0, triggerRow: 0, cutRow: null },
      { instrument: 2, triggerRow: 10 + 25, cutRow: 35 + rowsFor(4000 + 2 * 3000) },
    ]);
    expect(rowsFor(10000)).toBe(31);
    expect(seq.totalRows).toBe(35 + 31 + 25);
    expect(seq.skipped).toEqual([]);
  });

  it('skips empty instruments and ones of 2 samples or fewer', () => {
    const seq = planTestSequence(patch([{ i: 1, len: 2 }, { i: 3, len: 500 }]));
    expect(seq.events.map((e) => e.instrument)).toEqual([3]);
  });

  it('an odd length plays its whole words (the .mod header says length >> 1)', () => {
    expect(planTestSequence(patch([{ i: 0, len: 3317 }])).totalRows).toBe(rowsFor(3316) + 25);
  });

  it('stops at 64 patterns: the instruments that no longer fit are skipped, all of the rest too', () => {
    const specs = Array.from({ length: 31 }, (_, i) => ({ i, len: 65534, loopAt: 2 }));
    const seq = planTestSequence(patch(specs));
    const per = rowsFor(65534 + 2 * 65532) + GAP_ROWS;
    const fit = Math.floor(64 * 64 / per);
    expect(seq.events.length).toBe(fit);
    expect(seq.skipped).toEqual(Array.from({ length: 31 - fit }, (_, k) => fit + k));
    expect(seq.totalRows).toBeLessThanOrEqual(64 * 64);
  });
});

describe('test .mod — the song', () => {
  it('speed 1 on track 2 of the first row, notes at C-3 on track 1, C00 at the cut, rows across patterns', () => {
    const p = patch([{ i: 0, len: 20000 }, { i: 4, len: 30000, loopAt: 10000 }, { i: 6, len: 500 }]);
    const seq = planTestSequence(p);
    const song = buildTestSong(p);
    const patterns = Math.ceil(seq.totalRows / 64);
    expect(patterns).toBe(Math.ceil((rowsFor(20000) + 25 + rowsFor(30000 + 40000) + 25 + rowsFor(500) + 25) / 64));
    expect(song.length).toBe(1084 + patterns * 1024);
    expect(song[950]).toBe(patterns);
    expect([...song.subarray(952, 952 + patterns)]).toEqual(Array.from({ length: patterns }, (_, k) => k));
    expect(modSongLength(song)).toBe(song.length);
    expect(String.fromCharCode(...song.subarray(1080, 1084))).toBe('M.K.');
    expect(cell(song, 0, 1)).toEqual({ ...EMPTY, cmd: 0x0f, param: 1 });
    const [a, b, c] = seq.events;
    expect(cell(song, a!.triggerRow, 0)).toEqual({ sample: 1, period: 214, cmd: 0, param: 0 });
    expect(cell(song, b!.triggerRow, 0)).toEqual({ sample: 5, period: 214, cmd: 0, param: 0 });
    expect(b!.triggerRow).toBeGreaterThan(63); // in pattern 1
    expect(cell(song, b!.cutRow!, 0)).toEqual({ ...EMPTY, cmd: 0x0c, param: 0 });
    expect(cell(song, c!.triggerRow, 0)).toEqual({ sample: 7, period: 214, cmd: 0, param: 0 });
    let used = 0;
    for (let r = 0; r < patterns * 64; r++) for (let ch = 0; ch < 4; ch++) if (cell(song, r, ch).sample || cell(song, r, ch).cmd) used++;
    expect(used).toBe(1 + 3 + 1);
  });

  it('a sample number above 15 uses the high nibble', () => {
    const song = buildTestSong(patch([{ i: 20, len: 1000 }]));
    expect(cell(song, 0, 0)).toEqual({ sample: 21, period: 214, cmd: 0, param: 0 });
  });

  it('a patch without instruments is one silent pattern (with the speed)', () => {
    const song = buildTestSong(emptyPatch());
    expect(song.length).toBe(1084 + 1024);
    expect(song[950]).toBe(1);
    const t = emitTestMod(emptyPatch());
    expect(t.bytes.length).toBe(1084 + 1024);
    expect(t.skipped).toEqual([]);
  });

  it('bakes the samples exactly like the .mod export (headers + data after the song)', () => {
    const p = exportPatchLoaded();
    const { bytes } = emitTestMod(p);
    const plain = emitMod(p);
    const song = modSongLength(bytes);
    expect(bytes.subarray(20, 950)).toEqual(plain.subarray(20, 950));
    expect(bytes.subarray(song)).toEqual(plain.subarray(1084 + 1024));
  });

  it.skipIf(!hasRefrenderV15())('is V1.5 WithSamples of the test song, byte for byte', () => {
    const p = exportPatchLoaded();
    const ref = refModV15(writeTmpAkp(exportPatch()), writeTmp(buildTestSong(p), 'test-song.mod'));
    expect(ref.ok && sha(ref.bytes)).toBe(sha(emitTestMod(p).bytes));
  });
});
