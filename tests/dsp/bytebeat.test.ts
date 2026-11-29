// Op 26 — Bytebeat. Bit-exact against the real V1.5 renderer (Renderer.generate
// case 26): sample = (short)((short)(((Eval(t) & 0xFF) - 128) << 8) * gain >> 7),
// t = (ushort)smp, gain = gainval or (byte)v1..v4; an unparsable formula is silent.
import { describe, it, expect } from 'vitest';
import { makePatch, runBothBytes, runBoth, fp, oracleReady } from './_dsp_helpers';
import { renderInstrument } from '../../src/dsp/engine';
import { emptySlot } from '../../src/patch/types';
import type { Slot } from '../../src/patch/types';

const bb = (formula: string, gainVal = 128, extra: Partial<Slot> = {}): Slot =>
  ({ ...emptySlot(), fn: 26, outVar: 1, gainVal, formula, ...extra });

describe('bytebeat (op 26)', () => {
  it('writes the formula as an 8-bit centred sample', () => {
    const r = renderInstrument(makePatch(300, [bb('t')]), 0);
    expect(Array.from(r.bytes.slice(0, 4))).toEqual([-128, -127, -126, -125]);
    expect(r.bytes[128]).toBe(0);
    expect(r.bytes[256]).toBe(-128);
  });

  it('an unparsable formula is silent', () => {
    const r = renderInstrument(makePatch(300, [bb('t*')]), 0);
    expect(r.bytes.every((b) => b === 0)).toBe(true);
  });

  it('half gain halves', () => {
    const r = renderInstrument(makePatch(4, [bb('t', 64)]), 0);
    expect(Array.from(r.sample)).toEqual([-16384, -16256, -16128, -16000]);
  });
});

describe.skipIf(!oracleReady())('bytebeat (op 26) vs the real V1.5', () => {
  const cases: Array<[string, Slot[], number]> = [
    ['default formula', [bb('t*(t>>5|t>>8)')], 20000],
    ['ternary + div0', [bb('t&4096?t/(t&7):t%0+t>>2', 100)], 9000],
    ['gain from v2 (low byte)', [{ ...emptySlot(), fn: 2, outVar: 2, freqVal: 300, gainVal: 128 }, bb('t*(42&t>>10)', 0, { gain: 2 })], 8000],
    ['t past 65535 wraps', [bb('t>>8|t*t>>14')], 70000],
    ['gain 255 wraps', [bb('t*3', 255)], 3000],
  ];
  for (const [name, slots, len] of cases) {
    it(name, () => {
      const { c, js } = runBothBytes(makePatch(len, slots));
      expect(fp(js)).toEqual(fp(c));
    });
  }
  it('full 16-bit output (RenderWide) matches', () => {
    const { c, js } = runBoth(makePatch(5000, [bb('(t>>7|t|t>>6)*10+4*(t&t>>13|t>>6)', 90)]));
    expect(fp(js)).toEqual(fp(c));
  });
});
