import { describe, it, expect } from 'vitest';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import { emitDanScript, highestInstrument } from '../../src/codegen/emit-inst';
import type { Slot } from '../../src/patch/types';

function instr(p: ReturnType<typeof emptyPatch>, k: number, sampleLength: number, slots: Array<Partial<Slot>>) {
  const ins = p.instruments[k]!;
  ins.sampleLength = sampleLength;
  ins.slots = Array.from({ length: 16 }, () => ({ ...emptySlot() }));
  slots.forEach((s, i) => { ins.slots[i] = { ...emptySlot(), ...s }; });
}

describe('highestInstrument', () => {
  it('is highest index with sampleLength>2, plus one', () => {
    const p = emptyPatch();
    p.instruments[0]!.sampleLength = 100;
    p.instruments[3]!.sampleLength = 100;
    p.instruments[5]!.sampleLength = 2; // not counted (<=2)
    expect(highestInstrument(p)).toBe(4);
  });
});

describe('emitDanScript slot statements', () => {
  it('emits regular-op slot lines under the instrument header', () => {
    const p = emptyPatch();
    p.instruments[0]!.name = 'lead';
    instr(p, 0, 5000, [{ fn: 2, outVar: 1, freqVal: 1000, gainVal: 64 }]);
    const out = emitDanScript(p);
    expect(out).toContain('$ lead, 5000,');
    expect(out).toContain('v1 = osc_saw(0, 1000, 64);\r\n');
  });

  it('skips slots with outVar 0 or fn 22', () => {
    const p = emptyPatch();
    instr(p, 0, 5000, [
      { fn: 2, outVar: 0, freqVal: 5 },
      { fn: 22, outVar: 1 },
      { fn: 1, outVar: 2, val1: 1, gainVal: 10 },
    ]);
    const out = emitDanScript(p);
    expect(out).toContain('v2 = vol(v1, 10);\r\n');
    expect(out).not.toContain('osc_saw');
  });

  it('uses variable args when a selector is set', () => {
    const p = emptyPatch();
    instr(p, 0, 5000, [{ fn: 2, outVar: 3, freq: 2, freqVal: 999, gain: 0, gainVal: 50 }]);
    expect(emitDanScript(p)).toContain('v3 = osc_saw(0, v2, 50);\r\n');
  });

  it('throws on an unknown/unsupported op (e.g. vocoder 24)', () => {
    const p = emptyPatch();
    instr(p, 0, 5000, [{ fn: 24, outVar: 1 }]);
    expect(() => emitDanScript(p)).toThrow(/unsupported op/i);
  });

});
