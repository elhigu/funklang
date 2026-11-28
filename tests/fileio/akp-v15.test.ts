// How AmigaKlang V1.5 reads patch data that funklang must mirror on load.
import { describe, it, expect } from 'vitest';
import { parseAkp, serializeAkp } from '../../src/fileio/akp';
import { emptyPatch, emptySlot } from '../../src/patch/types';

// On-disk layout of instrument 0 when its name is empty: magic(4) + name(1) +
// sampleLength(4), then 20 slots of 33 bytes; a slot starts with outVar(i32), fn(i32).
const SLOT0 = 9;
const SLOT_BYTES = 33;

describe('parseAkp — V1.5 load semantics', () => {
  it('a loop generator stored outside slot 16 is inert (V1.5 loops only from slot 16)', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.name = '';
    ins.sampleLength = 1000;
    ins.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 100 },
      emptySlot(), emptySlot(), emptySlot(), { ...emptySlot(), fn: 9, outVar: 1, val1: 1 }];
    const bytes = serializeAkp(p);
    new DataView(bytes.buffer).setInt32(SLOT0 + 4 * SLOT_BYTES + 4, 22, true); // slot 4 fn → loop_gen
    const back = parseAkp(bytes);
    expect(back.instruments[0]!.slots.some((s) => s.fn === 22)).toBe(false);
    expect(back.instruments[0]!.slots[0]!.fn).toBe(2);
  });

  it('normalises loop offset / length on load like V1.5 (odd 4095 → 4096)', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.sampleLength = 8192;
    ins.loopOffset = 4095;
    ins.loopLength = 4097;
    const back = parseAkp(serializeAkp(p));
    expect(back.instruments[0]!.loopOffset).toBe(4096);
    expect(back.instruments[0]!.loopLength).toBe(4096);
  });
});
