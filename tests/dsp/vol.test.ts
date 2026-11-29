// op 1 — vol: scales the input VARIABLE by an unsigned byte gain (>>7).
// V1.5 (Renderer case 1) has no literal input: `variable[val1]`. val1 = 0 reads
// the scratch variable[0], which a slot with output variable 0 writes.

import { describe, it, expect } from 'vitest';
import { emptySlot } from '../../src/patch/types';
import { makePatch, runBoth, fp, oracleReady } from './_dsp_helpers';

describe.skipIf(!oracleReady())('op vol (code 1)', () => {
  it.each([
    { name: 'gain 64',  gainVal: 64 },
    { name: 'gain 127', gainVal: 127 },
    { name: 'gain 255', gainVal: 255 },
    { name: 'gain 0',   gainVal: 0 },
    { name: 'gain 200', gainVal: 200 },
  ])('matches V1.5 for $name of a saw in v2', ({ gainVal }) => {
    const saw = { ...emptySlot(), outVar: 2, fn: 2, freqVal: 1234, gainVal: 128 };
    const slot = { ...emptySlot(), outVar: 1, fn: 1, val1: 2, gainVal };
    const { c, js } = runBoth(makePatch(512, [saw, slot]));
    expect(fp(js)).toEqual(fp(c));
  });

  it('val1 = 0 reads the scratch variable written by an output-0 slot', () => {
    const saw = { ...emptySlot(), outVar: 0, fn: 2, freqVal: 999, gainVal: 128 };
    const slot = { ...emptySlot(), outVar: 1, fn: 1, val1: 0, gainVal: 100 };
    const { c, js } = runBoth(makePatch(512, [saw, slot]));
    expect(c.some((v) => v !== 0)).toBe(true);
    expect(fp(js)).toEqual(fp(c));
  });
});
