// The ops AmigaKlang V1.5 changed, each checked byte-exact against the real
// V1.5 renderer on a patch built to exercise the change.
import { describe, it, expect } from 'vitest';
import { runBothBytes, fp, oracleReady, makePatch } from './_dsp_helpers';
import { emptySlot } from '../../src/patch/types';
import {
  V15_TWO_REVERBS, V15_CHORD_OVERRUN, V15_CLONE_TRANSPOSE, V15_CLONE_REVERSE, V15_LOOP_LOW_OFFSET,
  V15_SELF_CLONE,
} from '../../groundtruth/tools/verification-patches';

const instrs = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

describe.skipIf(!oracleReady())('AmigaKlang V1.5 op deltas', () => {
  it('loop_gen low offset uses fd=min(len,off) and no overrun', () => {
    for (const i of instrs(5)) {
      const { c, js } = runBothBytes(V15_LOOP_LOW_OFFSET(), i);
      expect(fp(js), `instr ${i}`).toEqual(fp(c));
    }
  });

  it('two reverbs keep independent comb state', () => {
    for (const i of instrs(2)) {
      const { c, js } = runBothBytes(V15_TWO_REVERBS(), i);
      expect(fp(js), `instr ${i}`).toEqual(fp(c));
    }
  });

  it('chordgen voice past source end is silent', () => {
    for (const i of instrs(3)) {
      const { c, js } = runBothBytes(V15_CHORD_OVERRUN(), i);
      expect(fp(js), `instr ${i}`).toEqual(fp(c));
    }
  });

  it('clone negative transpose -32768 is one octave down', () => {
    for (const i of [1, 2, 3]) {
      const { c, js } = runBothBytes(V15_CLONE_TRANSPOSE(), i);
      expect(fp(js), `instr ${i}`).toEqual(fp(c));
    }
  });

  it('clone modulated transpose integrates phase', () => {
    const { c, js } = runBothBytes(V15_CLONE_TRANSPOSE(), 4);
    expect(fp(js)).toEqual(fp(c));
  });

  it('clone reverse reads from the end (with offset and transpose)', () => {
    for (const i of instrs(5)) {
      const { c, js } = runBothBytes(V15_CLONE_REVERSE(), i);
      expect(fp(js), `instr ${i}`).toEqual(fp(c));
    }
  });

  it('a clone of its own instrument reads the samples already rendered (feedback)', () => {
    for (const i of [0, 1]) {
      const { c, js } = runBothBytes(V15_SELF_CLONE(), i);
      expect(fp(js), `instr ${i}`).toEqual(fp(c));
    }
  });

  // Found by the C export's random sweep: two places funklang's preview differed from V1.5.
  it('sample & hold with a step that changes over time (V1.5 counts up, resets on equality)', () => {
    const p = makePatch(6000, [
      { ...emptySlot(), fn: 2, outVar: 2, freqVal: 900, gainVal: 128 },  // the input
      { ...emptySlot(), fn: 2, outVar: 3, freqVal: 37, gainVal: 128 },   // the step, sweeping
      { ...emptySlot(), fn: 19, outVar: 1, val1: 2, gain: 3 },
    ]);
    const { c, js } = runBothBytes(p, 0);
    expect(fp(js)).toEqual(fp(c));
  });

  it('comb filter with a variable gain above 128 matches too', () => {
    const p = makePatch(6000, [
      { ...emptySlot(), fn: 2, outVar: 2, freqVal: 700, gainVal: 128 },
      { ...emptySlot(), fn: 2, outVar: 3, freqVal: 23, gainVal: 128 },
      { ...emptySlot(), fn: 12, outVar: 1, val1: 2, freqVal: 300, val2Value: 110, gain: 3 },
      { ...emptySlot(), fn: 12, outVar: 4, val1: 2, freqVal: 200, val2Value: 90, gain: 3 },
      { ...emptySlot(), fn: 9, outVar: 1, val1: 1, val2: 4 },
    ]);
    const { c, js } = runBothBytes(p, 0);
    expect(fp(js)).toEqual(fp(c));
  });

  it('reverb with a variable gain above 128 (each comb result is cut to 16 bits before the sum)', () => {
    const p = makePatch(6000, [
      { ...emptySlot(), fn: 2, outVar: 2, freqVal: 700, gainVal: 128 },
      { ...emptySlot(), fn: 2, outVar: 3, freqVal: 23, gainVal: 128 },   // the gain, sweeping 0..255
      { ...emptySlot(), fn: 13, outVar: 1, val1: 2, val2Value: 110, gain: 3 },
    ]);
    const { c, js } = runBothBytes(p, 0);
    expect(fp(js)).toEqual(fp(c));
  });

});
