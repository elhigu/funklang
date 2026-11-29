// How AmigaKlang V1.5 reads patch data that funklang must mirror on load.
import { describe, it, expect } from 'vitest';
import { parseAkp, serializeAkp } from '../../src/fileio/akp';
import { parseAki, serializeAki } from '../../src/fileio/aki';
import { emitDanScript } from '../../src/codegen/emit-inst';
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

  it('.aki load normalises the loop like V1.5 LoadInstrument (CheckLoopParams)', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.sampleLength = 8192;
    ins.loopOffset = 4095;
    ins.loopLength = 0;
    ins.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 100 }];
    const back = parseAki(serializeAki(ins));
    expect(back.loopOffset).toBe(4096);
    expect(back.loopLength).toBe(4096);
  });

  it('an in-memory loop_gen (dense slot list) exports as the slot-16 loop, like the saved file', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.name = 'lp';
    ins.sampleLength = 1000;
    ins.loopOffset = 500;
    ins.loopLength = 500;
    ins.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 100 }, { ...emptySlot(), fn: 22 }];
    expect(emitDanScript(p)).toBe(emitDanScript(parseAkp(serializeAkp(p))));
    expect(emitDanScript(p)).toContain('$ lp, 1000, 500, 500, Y');
  });

  it('.aki load applies the same V1.5 rules (loop normalised, misplaced loop_gen inert)', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.sampleLength = 8192;
    ins.loopOffset = 4095;
    ins.loopLength = 4097;
    ins.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 100 }, emptySlot(), { ...emptySlot(), fn: 9, outVar: 1, val1: 1 }];
    const bytes = serializeAki(ins);
    new DataView(bytes.buffer).setInt32(8 + 2 * SLOT_BYTES + 4, 22, true); // .aki: magic + sampleLength, then slots
    const back = parseAki(bytes);
    expect(back.loopOffset).toBe(4096);
    expect(back.loopLength).toBe(4096);
    expect(back.slots.some((s) => s.fn === 22)).toBe(false);
  });
});
