// .aki (single-instrument) parser & serializer.
//
// On-disk layout: see funklang/docs/format-notes.md.
//
//   magic Int32 = 0x02CEDAA0
//   sampleLength Int32
//   20 slots × 33 bytes (same slot layout as .akp; loopOffset/loopLength embedded)
//
// The body is 668 bytes (4 + 4 + 20*33). AmigaKlang V1.5 may append an AKBB
// section with the instrument's bytebeat formulas (PatchFile.SaveInstrument /
// LoadInstrument). The .aki does not store the instrument name on disk (the
// original GUI takes the name from the filename); parseAki sets name = ''.

import { BinReader, BinWriter } from './binio';
import { diskSlots, applyLoadRules } from './disk-slots';
import { TAG_FORMULAS, attachFormula, readFormulas, writeFormulas } from './sections';
import { trimSlots } from './akp';
import { AKI_MAGIC, N_SLOTS_MAX, emptyInstrument } from '../patch/types';
import type { Instrument, Slot } from '../patch/types';
import { instrumentHasBytebeat } from '../patch/queries';

const AKI_SIZE = 4 + 4 + N_SLOTS_MAX * 33; // 668

function readSlot(r: BinReader, ins: Instrument): Slot {
  const slot: Slot = {
    outVar: r.i32(),
    fn: r.i32(),
    instance: r.u8(),
    freq: r.i16(),
    freqVal: r.i16(),
    gain: r.u8(),
    gainVal: r.u8(),
    width: r.u8(),
    widthVal: r.u8(),
    val1: r.i16(),
    val1Value: r.i16(),
    val2: r.i16(),
    val2Value: r.i16(),
  };
  ins.loopOffset = r.i32();
  ins.loopLength = r.i32();
  return slot;
}

function writeSlot(w: BinWriter, slot: Slot, ins: Instrument): void {
  w.i32(slot.outVar);
  w.i32(slot.fn);
  w.u8(slot.instance);
  w.i16(slot.freq);
  w.i16(slot.freqVal);
  w.u8(slot.gain);
  w.u8(slot.gainVal);
  w.u8(slot.width);
  w.u8(slot.widthVal);
  w.i16(slot.val1);
  w.i16(slot.val1Value);
  w.i16(slot.val2);
  w.i16(slot.val2Value);
  w.i32(ins.loopOffset);
  w.i32(ins.loopLength);
}

export function parseAki(bytes: Uint8Array): Instrument {
  if (bytes.length < AKI_SIZE) {
    throw new Error(`Error, wrong file or corrupted (.aki is ${bytes.length} bytes, needs at least ${AKI_SIZE})`);
  }
  const r = new BinReader(bytes);
  const magic = r.i32();
  if (magic !== AKI_MAGIC) {
    throw new Error(
      `bad magic: got 0x${(magic >>> 0).toString(16)} expected 0x${AKI_MAGIC.toString(16)} (.aki)`,
    );
  }
  const ins = emptyInstrument('');
  ins.sampleLength = r.i32();
  const slots: Slot[] = [];
  for (let i = 0; i < N_SLOTS_MAX; i++) slots.push(readSlot(r, ins));
  // V1.5 LoadInstrument: anything after the body must be the AKBB section; its
  // entries all belong to this instrument whatever instrument byte they carry.
  if (!r.eof) {
    if (r.i32() !== TAG_FORMULAS) throw new Error('Error, wrong file or corrupted (unknown data after the .aki body)');
    readFormulas(r, (_k, l, f) => attachFormula(slots, l, f), 0);
  }
  // Same V1.5 rules as a patch load (LoadInstrument → CheckLoopParams).
  applyLoadRules(ins, slots);
  ins.slots = trimSlots(slots);
  return ins;
}

/**
 * V1.5 `SaveInstrument`: the 668-byte body, plus an AKBB section when the
 * instrument has a bytebeat slot. `index` is the instrument's position in the
 * patch (V1.5 stores it in each formula entry; loaders ignore it).
 */
export function serializeAki(ins: Instrument, index = 0): Uint8Array {
  const w = new BinWriter();
  w.i32(AKI_MAGIC);
  w.i32(ins.sampleLength);
  for (const s of diskSlots(ins)) writeSlot(w, s, ins);
  if (w.length !== AKI_SIZE) {
    throw new Error(`serializeAki produced ${w.length} bytes, expected ${AKI_SIZE}`);
  }
  if (instrumentHasBytebeat(ins)) writeFormulas(w, [[index, ins]]);
  return w.toUint8();
}
