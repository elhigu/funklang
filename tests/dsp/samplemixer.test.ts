// Op 25 — Sample Mixer. Port of AmigaKlang V1.5 `Renderer.samplemixer` +
// `Sequencer` / `Paula`: a pattern (gainval % 16) of 16 rows × 4 tracks triggers
// one-shot plays of EARLIER instruments (pitch relative to C-3, volume 0..64);
// the sum of the tracks is clamped. Checked against the real V1.5 renderer.
import { describe, it, expect } from 'vitest';
import { makeMultiPatch, runBothBytes, fp, oracleReady } from './_dsp_helpers';
import { renderPatch } from '../../src/dsp/engine';
import { paulaRate, rowLength, noteStep, patternEvents, BASE_RATE } from '../../src/dsp/sequencer';
import { emptySlot, emptyPattern } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';

const mixer = (pattern: number, outVar = 1): Slot => ({ ...emptySlot(), fn: 25, outVar, gainVal: pattern });
const saw: Slot = { ...emptySlot(), fn: 2, outVar: 1, freqVal: 1500, gainVal: 100 };
const sine: Slot = { ...emptySlot(), fn: 4, outVar: 1, freqVal: 700, gainVal: 128 };

function note(p: Patch, pat: number, row: number, track: number, n: number, instrument: number, volume: number): void {
  p.patterns[pat]!.rows[row]![track] = { note: n, instrument, volume };
}

describe('sequencer maths (V1.5 Sequencer / Paula)', () => {
  it('Paula rates, C-3 base, row length, note steps', () => {
    expect(paulaRate(24)).toBe(Math.trunc(7093789.2 / 856 * 2));
    expect(BASE_RATE).toBe(paulaRate(24));
    expect(paulaRate(0)).toBe(Math.trunc(Math.trunc(7093789.2 / 856 * 2) / 4));
    expect(paulaRate(13)).toBe(Math.trunc(Math.trunc(7093789.2 / 808 * 2) / 2));
    expect(rowLength(6)).toBe(Math.trunc(6 * BASE_RATE / 50));
    expect(rowLength(0)).toBe(rowLength(1));
    expect(noteStep(25)).toBe(65536); // C-3 plays at the original speed
    expect(noteStep(13)).toBe(32768); // C-2 an octave down
  });

  it('events latch the instrument per track; a source at/after the mixer is -1', () => {
    const p = emptyPattern();
    p.rows[0]![0] = { note: 25, instrument: 1, volume: 64 };
    p.rows[1]![0] = { note: 13, instrument: 0, volume: 32 }; // latched instrument 1
    p.rows[2]![1] = { note: 25, instrument: 3, volume: 64 }; // instrument 3 = index 2 ≥ mixer index 2
    p.rows[3]![2] = { note: 0, instrument: 2, volume: 64 };  // latch only
    p.rows[4]![2] = { note: 1, instrument: 0, volume: 10 };
    expect(patternEvents(p, 2)).toEqual([
      { row: 0, track: 0, source: 0, step: 65536, volume: 64 },
      { row: 1, track: 0, source: 0, step: 32768, volume: 32 },
      { row: 2, track: 1, source: -1, step: 65536, volume: 64 },
      { row: 4, track: 2, source: 1, step: noteStep(1), volume: 10 },
    ]);
  });
});

describe('samplemixer (op 25)', () => {
  it('plays an earlier instrument at C-3 / full volume as a copy, then silence', () => {
    const p = makeMultiPatch({ sampleLength: 500, slots: [saw] }, { sampleLength: 4000, slots: [mixer(0)] });
    note(p, 0, 0, 0, 25, 1, 64);
    const [src, mix] = renderPatch(p, 1);
    expect(Array.from(mix!.bytes.slice(0, 500))).toEqual(Array.from(src!.bytes));
    expect(mix!.bytes.slice(500).every((b) => b === 0)).toBe(true);
  });

  it('a pattern naming the mixer itself or a later instrument is silent', () => {
    const p = makeMultiPatch({ sampleLength: 500, slots: [mixer(0)] }, { sampleLength: 500, slots: [saw] });
    note(p, 0, 0, 0, 25, 1, 64);
    note(p, 0, 0, 1, 25, 2, 64);
    expect(renderPatch(p, 1)[0]!.bytes.every((b) => b === 0)).toBe(true);
  });

  it('re-renders when the source changes (render cache)', () => {
    const p = makeMultiPatch({ sampleLength: 500, slots: [saw] }, { sampleLength: 1000, slots: [mixer(0)] });
    note(p, 0, 0, 0, 25, 1, 64);
    const cache = { entries: new Map() };
    const a = renderPatch(p, 1, cache)[1]!.bytes.slice();
    p.instruments[0]!.slots = [sine];
    const b = renderPatch(p, 1, cache)[1]!.bytes;
    expect(Array.from(b.slice(0, 500))).toEqual(Array.from(renderPatch(p, 0)[0]!.bytes));
    expect(Array.from(b)).not.toEqual(Array.from(a));
    note(p, 0, 0, 0, 25, 1, 32); // and when the pattern changes
    expect(Array.from(renderPatch(p, 1, cache)[1]!.bytes)).not.toEqual(Array.from(b));
  });
});

describe.skipIf(!oracleReady())('samplemixer (op 25) vs the real V1.5', () => {
  it('4 tracks, speeds, notes, volumes, a looped source, the sum clamped', () => {
    const p = makeMultiPatch(
      { sampleLength: 3000, slots: [saw] },
      { sampleLength: 4000, slots: [sine, { ...emptySlot(), fn: 22, outVar: 1 }] },
      { sampleLength: 30000, slots: [mixer(18), mixer(3, 2), { ...emptySlot(), fn: 9, outVar: 1, val1: 1, val2: 2 }] },
    );
    p.instruments[1]!.loopOffset = 1000; p.instruments[1]!.loopLength = 3000;
    p.patterns[2]!.speed = 2;
    for (let r = 0; r < 16; r++) for (let tr = 0; tr < 4; tr++) note(p, 2, r, tr, 1 + ((r * 4 + tr) % 36), 1 + (tr & 1), 64);
    p.patterns[3]!.speed = 9;
    note(p, 3, 0, 0, 36, 2, 64); note(p, 3, 5, 3, 20, 1, 7); note(p, 3, 9, 1, 30, 3, 64);
    const { c, js } = runBothBytes(p, 2);
    expect(fp(js)).toEqual(fp(c));
  });
});
