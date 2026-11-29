// AmigaKlang V1.5 ops funklang loads and saves but does not render yet:
// samplemixer (25) and bytebeat (26) arrive in Phase 3. Like vocoder (24) they
// write silence to their output variable, so a slot after them is unaffected and
// a v1 they overwrite goes quiet.
import { describe, it, expect } from 'vitest';
import { renderInstrument } from '../../src/dsp/engine';
import { emptyPatch, emptySlot } from '../../src/patch/types';

describe('unported V1.5 ops render silent', () => {
  for (const fn of [24, 25, 26]) {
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
