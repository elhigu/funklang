// .akp (whole-patch) parser & serializer.
//
// On-disk layout: see funklang/docs/format-notes.md.
//
// Highlights:
//   - magic Int32 = 0x02CEDA9F
//   - 31 instruments × { name (LEB128+UTF-8), sampleLength i32, 20 slots × 33 bytes }
//   - each slot embeds loopOffset+loopLength (i32 each) at +25/+29; written 20×,
//     last-write-wins on load
//   - then optionally 8 imported-sample entries (length i32 + bytes). The original
//     loader only reads them if stream.Position < stream.Length; we mirror that.
//     The original saver ALWAYS writes them; we also always write 8 entries so
//     freshly-saved files round-trip exactly even if the loaded patch didn't have
//     the block.
//   - then AmigaKlang V1.5's optional tagged sections (patterns, imports 9–12 +
//     ADPCM flags, bytebeat formulas, exe text) — see sections.ts.

import { BinReader, BinWriter } from './binio';
import { diskSlots, applyLoadRules } from './disk-slots';
import { readImport, readSections, writeImport, writeSections } from './sections';
import {
  AKP_MAGIC,
  N_IMPORTS,
  N_INSTRUMENTS,
  N_LEGACY_IMPORTS,
  N_SLOTS_MAX,
  emptyInstrument,
  emptyPatch,
} from '../patch/types';
import type { Instrument, Patch, Slot } from '../patch/types';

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
  // loopOffset/loopLength live INSIDE the slot loop (per format-notes.md);
  // last-write-wins on load.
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

function isEmptySlot(s: Slot): boolean {
  return (
    s.outVar === 0 &&
    s.fn === 0 &&
    s.instance === 0 &&
    s.freq === 0 &&
    s.freqVal === 0 &&
    s.gain === 0 &&
    s.gainVal === 0 &&
    s.width === 0 &&
    s.widthVal === 0 &&
    s.val1 === 0 &&
    s.val1Value === 0 &&
    s.val2 === 0 &&
    s.val2Value === 0
  );
}

/** Reads one instrument; returns its 20 raw on-disk slots (trimmed later by `trimSlots`). */
function readInstrument(r: BinReader): { ins: Instrument; raw: Slot[] } {
  const ins = emptyInstrument(r.cstr());
  ins.sampleLength = r.i32();
  const raw: Slot[] = [];
  for (let i = 0; i < N_SLOTS_MAX; i++) {
    raw.push(readSlot(r, ins));
  }
  // AmigaKlang V1.5 load rules (loop normalised, misplaced loop_gen inert).
  applyLoadRules(ins, raw);
  return { ins, raw };
}

/** Trim trailing all-zero slots from the in-memory model so the editor only
 *  surfaces filled rows. The serializer always re-pads back to 20. */
export function trimSlots(slots: Slot[]): Slot[] {
  let end = slots.length;
  while (end > 0 && isEmptySlot(slots[end - 1]!)) end--;
  return slots.slice(0, end);
}

function writeInstrument(w: BinWriter, ins: Instrument): void {
  w.cstr(ins.name);
  w.i32(ins.sampleLength);
  // On disk the loop generator always sits in slot 16 (see disk-slots.ts).
  const out = diskSlots(ins);
  for (const s of out) writeSlot(w, s, ins);
}

export function parseAkp(bytes: Uint8Array): Patch {
  const r = new BinReader(bytes);
  const magic = r.i32();
  if (magic !== AKP_MAGIC) {
    throw new Error(
      `bad magic: got 0x${(magic >>> 0).toString(16)} expected 0x${AKP_MAGIC.toString(16)} (.akp)`,
    );
  }
  // V1.5 LoadPatch starts from a cleared patch: default import names, patterns
  // and exe text unless a section says otherwise.
  const patch = emptyPatch();
  const raw: Slot[][] = [];
  for (let i = 0; i < N_INSTRUMENTS; i++) {
    const got = readInstrument(r);
    patch.instruments[i] = got.ins;
    raw.push(got.raw);
  }
  // Optional block: only present if more bytes remain.
  if (!r.eof) {
    for (let k = 0; k < N_LEGACY_IMPORTS; k++) readImport(r, patch.importedSamples[k]!);
  }
  readSections(r, patch, raw);
  for (let i = 0; i < N_INSTRUMENTS; i++) patch.instruments[i]!.slots = trimSlots(raw[i]!);
  return patch;
}

export function serializeAkp(patch: Patch): Uint8Array {
  const w = new BinWriter();
  w.i32(AKP_MAGIC);
  if (patch.instruments.length !== N_INSTRUMENTS) {
    throw new Error(
      `expected ${N_INSTRUMENTS} instruments, got ${patch.instruments.length}`,
    );
  }
  for (const ins of patch.instruments) writeInstrument(w, ins);
  // Always write the 8 legacy imported-sample entries (matches the original
  // saver, which writes them unconditionally); slots 9–12 go in AKIM.
  if (patch.importedSamples.length !== N_IMPORTS) {
    throw new Error(
      `expected ${N_IMPORTS} imported samples, got ${patch.importedSamples.length}`,
    );
  }
  for (let k = 0; k < N_LEGACY_IMPORTS; k++) writeImport(w, patch.importedSamples[k]!);
  writeSections(w, patch);
  return w.toUint8();
}
