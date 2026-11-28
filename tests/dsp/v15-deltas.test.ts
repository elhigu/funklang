// The ops AmigaKlang V1.5 changed, each checked byte-exact against the real
// V1.5 renderer on a patch built to exercise the change.
import { describe, it, expect } from 'vitest';
import { runBothBytes, fp, oracleReady } from './_dsp_helpers';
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

});
