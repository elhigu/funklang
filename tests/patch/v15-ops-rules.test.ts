// Editor rules for the AmigaKlang V1.5 ops: Validation.SlotError for the Sample
// Mixer (25) and Bytebeat (26), the mixer's sources as cross-instrument
// dependencies, instrument reordering re-pointing pattern instruments, and the
// op-change rules (V1.5 ClearSlot + BytebeatDefaults).
import { describe, it, expect } from 'vitest';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';
import { isInstrumentValid, slotError } from '../../src/patch/validation';
import { buildCloneGraph, allDependentsOf } from '../../src/patch/clone-graph';
import { PatchModel } from '../../src/patch/model';
import { resetSlotForOp, applyInsertDefaults } from '../../src/schema/op-metadata';

const saw: Slot = { ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 64 };
const mixer = (pattern: number): Slot => ({ ...emptySlot(), fn: 25, outVar: 1, gainVal: pattern });

function withMixer(at: number, names: number[], pattern = 0): Patch {
  const p = emptyPatch();
  for (let i = 0; i < 6; i++) { p.instruments[i]!.sampleLength = 1000; p.instruments[i]!.slots = [{ ...saw }]; }
  p.instruments[at]!.slots = [mixer(pattern)];
  names.forEach((n, r) => { p.patterns[pattern % 16]!.rows[r]![0] = { note: 25, instrument: n, volume: 64 }; });
  return p;
}

describe('V1.5 Validation.SlotError for 25 / 26', () => {
  it('a mixer may use instruments rendered before it', () => {
    const p = withMixer(3, [1, 3]);
    expect(slotError(p, 3, p.instruments[3]!.slots[0]!)).toBeNull();
    expect(isInstrumentValid(p, 3)).toBe(true);
  });

  it('a mixer naming itself or a later instrument is an error (V1.5 text, hex numbers)', () => {
    const p = withMixer(3, [2, 4], 17);
    expect(slotError(p, 3, p.instruments[3]!.slots[0]!))
      .toBe('Pattern 01 uses instrument 04, which is rendered after this one. Use instruments 01-03.');
    expect(isInstrumentValid(p, 3)).toBe(false);
  });

  it('a mixer in instrument 1 with a non-empty pattern is an error; with an empty one it is fine', () => {
    const p = withMixer(0, [2]);
    expect(slotError(p, 0, p.instruments[0]!.slots[0]!))
      .toBe('The Sample Mixer can only mix instruments rendered before it: not available in instrument 1.');
    expect(slotError(withMixer(0, []), 0, mixer(0))).toBeNull();
  });

  it('an unparsable bytebeat formula is an error', () => {
    const p = emptyPatch();
    const bad: Slot = { ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula: 't*' };
    p.instruments[0]!.slots = [bad];
    expect(slotError(p, 0, bad)).toBe('Formula: formula incomplete at 3.');
    expect(isInstrumentValid(p, 0)).toBe(false);
    p.instruments[0]!.slots = [{ ...bad, formula: 't*2' }];
    expect(isInstrumentValid(p, 0)).toBe(true);
    expect(slotError(p, 0, { ...bad, formula: undefined as unknown as string })).toBe('Formula: empty formula.');
  });
});

describe('Sample Mixer sources are cross-instrument dependencies', () => {
  it('the clone graph links a mixer to the instruments its pattern names', () => {
    const g = buildCloneGraph(withMixer(4, [1, 3, 0, 5]));
    expect([...g.sources.get(4)!].sort()).toEqual([0, 2]);
    expect(allDependentsOf(g, 2).has(4)).toBe(true);
  });
});

describe('moveInstrument re-points pattern instrument numbers', () => {
  it('cells follow their instrument; empty cells stay 0', () => {
    const p = withMixer(4, [1, 2, 3]);
    p.patterns[7]!.rows[3]![2] = { note: 0, instrument: 5, volume: 0 };
    const m = new PatchModel(p);
    m.moveInstrument(0, 2); // old 1,2,3 → new 3,1,2 (1-based)
    expect(p.patterns[0]!.rows.slice(0, 3).map((r) => r[0]!.instrument)).toEqual([3, 1, 2]);
    expect(p.patterns[0]!.rows[3]![0]!.instrument).toBe(0);
    expect(p.patterns[7]!.rows[3]![2]!.instrument).toBe(5);
    m.moveInstrument(4, 0); // the mixer moves to instrument 1: its pattern now names later instruments
    expect(p.patterns[0]!.rows.slice(0, 3).map((r) => r[0]!.instrument)).toEqual([4, 2, 3]);
    expect(isInstrumentValid(p, 0)).toBe(false);
  });
});

describe('op changes (V1.5 ClearSlot / BytebeatDefaults)', () => {
  it('a new bytebeat starts with the first example at gain 128', () => {
    expect(applyInsertDefaults({ ...emptySlot(), fn: 26, outVar: 1 }, 26)).toMatchObject({ formula: 't*(t>>5|t>>8)', gainVal: 128, gain: 0 });
    const fromClone = resetSlotForOp({ ...emptySlot(), fn: 17, outVar: 1, gain: 5, gainVal: 1 }, 26);
    expect(fromClone).toMatchObject({ fn: 26, formula: 't*(t>>5|t>>8)', gainVal: 128, gain: 0 });
  });

  it('changing away from bytebeat drops the formula', () => {
    const next = resetSlotForOp({ ...emptySlot(), fn: 26, outVar: 1, gainVal: 64, formula: 't>>2' }, 2);
    expect('formula' in next).toBe(false);
  });

  it('the model clears a field set to undefined', () => {
    const p = emptyPatch();
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 26, outVar: 1, formula: 't' }];
    new PatchModel(p).setSlotParam(0, 0, 'formula', undefined);
    expect('formula' in p.instruments[0]!.slots[0]!).toBe(false);
  });
});
