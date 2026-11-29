// AmigaKlang V1.5 renders the whole patch in instrument order (Renderer.RenderAll):
// the noise LFSR is seeded once per patch and the delay / comb write positions
// carry from one instrument to the next. funklang's renderPatch mirrors that, and
// its cache must re-render downstream instruments when the carried state changes.
import { describe, it, expect } from 'vitest';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';
import { renderPatch, renderInstrument, createRenderCache } from '../../src/dsp/engine';

function setInstr(p: Patch, i: number, sampleLength: number, slots: Partial<Slot>[]): void {
  const ins = p.instruments[i]!;
  ins.sampleLength = sampleLength;
  ins.slots = Array.from({ length: 16 }, (_, k) => ({ ...emptySlot(), ...(slots[k] ?? {}) }));
}

const noise: Partial<Slot> = { fn: 6, outVar: 1, gainVal: 128 };
const comb = (delay: number): Partial<Slot> => ({ fn: 12, outVar: 1, val1: 2, freqVal: delay, val2Value: 100, gainVal: 128 });
const saw: Partial<Slot> = { fn: 2, outVar: 2, freqVal: 1500, gainVal: 100 };

describe('renderPatch — V1.5 sequential semantics', () => {
  it('noise continues from one instrument to the next', () => {
    const two = emptyPatch();
    setInstr(two, 0, 100, [noise]);
    setInstr(two, 1, 100, [noise]);
    const one = emptyPatch();
    setInstr(one, 0, 200, [noise]);
    const seq = renderPatch(two);
    const long = renderPatch(one)[0]!.bytes;
    expect(Array.from(seq[1]!.bytes)).toEqual(Array.from(long.slice(100, 200)));
  });

  it('comb write position carries across instruments', () => {
    // Instrument 0 leaves the slot-1 comb position at 10 % 7 = 3. With a zeroed
    // line the start position is only audible when it is >= the next delay, so
    // instrument 1 uses delay 3: it writes at 3 first, then wraps to 0.
    const withPrev = emptyPatch();
    setInstr(withPrev, 0, 10, [saw, comb(7)]);
    setInstr(withPrev, 1, 50, [saw, comb(3)]);
    const alone = emptyPatch();
    setInstr(alone, 1, 50, [saw, comb(3)]);
    const a = renderPatch(withPrev)[1]!.bytes;
    const b = renderPatch(alone)[1]!.bytes;
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });

  it('a clone whose source is a later instrument reads silence (no throw)', () => {
    const p = emptyPatch();
    setInstr(p, 0, 64, [{ fn: 17, outVar: 1, gain: 1 }]);
    setInstr(p, 1, 64, [saw, { fn: 1, outVar: 1, val1: 2, gainVal: 128 }]);
    const r = renderPatch(p);
    expect(r[0]!.bytes.every((v) => v === 0)).toBe(true);
  });

  it('renders exactly sampleLength samples', () => {
    const p = emptyPatch();
    setInstr(p, 3, 1234, [saw]);
    expect(renderInstrument(p, 3).bytes.length).toBe(1234);
    expect(renderInstrument(p, 3).sample.length).toBe(1234);
  });

  it('an empty instrument mid-patch does not disturb later ones', () => {
    const a = emptyPatch();
    setInstr(a, 0, 100, [noise]);
    setInstr(a, 1, 0, []);
    setInstr(a, 2, 100, [noise]);
    const b = emptyPatch();
    setInstr(b, 0, 100, [noise]);
    setInstr(b, 2, 100, [noise]);
    expect(renderPatch(a)[1]).toBeNull();
    expect(Array.from(renderPatch(a)[2]!.bytes)).toEqual(Array.from(renderPatch(b)[2]!.bytes));
  });

  it('cache re-renders downstream state changes and reuses untouched instruments', () => {
    const p = emptyPatch();
    setInstr(p, 0, 100, [noise]);
    setInstr(p, 1, 100, [noise]);
    for (let i = 2; i <= 5; i++) setInstr(p, i, 100, [saw]);
    const cache = createRenderCache();
    const first = renderPatch(p, 30, cache);
    const firstI1 = Array.from(first[1]!.bytes);

    p.instruments[0]!.sampleLength = 150; // more noise consumed before instrument 1
    const second = renderPatch(p, 30, cache);
    expect(Array.from(second[1]!.bytes)).not.toEqual(firstI1);

    p.instruments[5]!.slots[0]!.freqVal = 999; // unrelated, no carried state
    const third = renderPatch(p, 30, cache);
    for (let i = 0; i <= 4; i++) expect(third[i]).toBe(second[i]);
    expect(third[5]).not.toBe(second[5]);
  });
});
