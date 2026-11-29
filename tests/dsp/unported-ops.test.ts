// Vocoder (24) is deliberately unsupported (klang-behavior.md, 2026-05-29): it
// loads and saves, and writes silence to its output variable, so a slot after it is
// unaffected and a v1 it overwrites goes quiet.
import { describe, it, expect } from 'vitest';
import { renderInstrument } from '../../src/dsp/engine';
import { emptyPatch, emptySlot } from '../../src/patch/types';

describe('vocoder renders silent', () => {
  for (const fn of [24]) {
    it(`op ${fn} writes 0 to its output`, () => {
      const p = emptyPatch();
      const ins = p.instruments[0]!;
      ins.sampleLength = 200; ins.loopLength = 200;
      ins.slots = [
        { ...emptySlot(), fn: 2, outVar: 1, freqVal: 1000, gainVal: 100 },
        { ...emptySlot(), fn, outVar: 1, gainVal: 100, formula: 't' },
      ];
      const r = renderInstrument(p, 0);
      expect(r.bytes.every((b) => b === 0)).toBe(true);
    });
  }
});
