// Per-instrument validation. Used by the sidebar to flash a row RED when
// any of its slots reference a variable that NO slot writes (true silence),
// or when a clone/chordgen targets an out-of-order source instrument, or a
// V1.5 Sample Mixer / Bytebeat slot has V1.5's error (see slotError).
//
// A read of a variable written only by a LATER slot is NOT an error: the DSP
// variable bank persists across samples, so it picks up that slot's previous-
// sample value — a deliberate one-sample feedback loop (see var-refs.ts, shown
// cyan in the row dropdowns). So we validate against EVERY writer in the
// instrument, not just earlier ones — only a var with no writer at all is red.

import { opByCode } from '../schema/op-metadata';
import { isValidCloneSource } from './clone-graph';
import type { Patch, Slot } from './types';
import { bytebeatError } from '../dsp/bytebeat';
import { highestPatternInstrument, mixerPattern } from '../dsp/sequencer';

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/**
 * AmigaKlang V1.5 `Validation.SlotError` for its two new ops (the message V1.5
 * shows), or null:
 * - Sample Mixer (25): its pattern may only name instruments rendered before it;
 * - Bytebeat (26): the formula must parse.
 */
export function slotError(patch: Patch, instrIdx: number, slot: Slot): string | null {
  if (slot.fn === 25) {
    const num3 = mixerPattern(slot.gainVal);
    const pattern = patch.patterns?.[num3];
    const num4 = pattern ? highestPatternInstrument(pattern) : 0;
    if (num4 > instrIdx) {
      return instrIdx !== 0
        ? `Pattern ${hex2(num3)} uses instrument ${hex2(num4)}, which is rendered after this one. Use instruments 01-${hex2(instrIdx)}.`
        : 'The Sample Mixer can only mix instruments rendered before it: not available in instrument 1.';
    }
  }
  if (slot.fn === 26) {
    const error = bytebeatError(slot.formula);
    if (error !== null) return `Formula: ${error}.`;
  }
  return null;
}

/**
 * Every V1.5 slot error (`slotError`) in the patch as "Instrument NN, slot k: …".
 * Like V1.5 `CanExport` / `PatchHasErrors`, the editor refuses the asm / bin export
 * while there is one.
 */
export function patchSlotErrors(patch: Patch): string[] {
  const out: string[] = [];
  patch.instruments.forEach((ins, i) => {
    ins.slots.forEach((slot, k) => {
      const msg = slotError(patch, i, slot);
      if (msg !== null) out.push(`Instrument ${String(i + 1).padStart(2, '0')}, slot ${k + 1}: ${msg}`);
    });
  });
  return out;
}

export function isInstrumentValid(patch: Patch, instrIdx: number): boolean {
  const ins = patch.instruments[instrIdx];
  if (!ins) return true;
  // Every variable written by any non-empty slot (earlier OR later = feedback).
  const written = new Set<number>();
  for (const slot of ins.slots) {
    if (slot.fn !== 0 && slot.outVar > 0) written.add(slot.outVar);
  }
  for (const slot of ins.slots) {
    if (slot.fn === 0) continue;       // empty slot — UI hides it
    if (!slotIsValid(slot, instrIdx, written)) return false;
    if (slotError(patch, instrIdx, slot) !== null) return false;
  }
  return true;
}

function slotIsValid(slot: Slot, instrIdx: number, written: ReadonlySet<number>): boolean {
  const op = opByCode(slot.fn);
  if (!op) return true;                // unknown op — don't claim invalidity
  for (const p of op.params) {
    switch (p.type.kind) {
      case 'var-source': {
        const v = slot[p.field] as number;
        if (v === 0) {
          // A REQUIRED input (allowNone:false — reverb, add, the filters, …) must
          // be wired: the generator can't produce code without it (the patch
          // won't even assemble / size), so an unset one is a hard error.
          if (p.type.allowNone === false) return false;
          break;                          // optional input left "—" is fine
        }
        if (!written.has(v)) return false; // points at a variable no slot writes
        break;
      }
      case 'var-or-const': {
        if (!p.selector) break;
        const sel = slot[p.selector] as number;
        if (sel > 0 && !written.has(sel)) return false;
        break;
      }
      case 'instr-ref': {
        // Both clone (17) and chordgen (18) carry the cross-instrument
        // ordering constraint: source must be a LOWER-indexed instrument.
        const src = slot[p.field] as number;
        if (!isValidCloneSource(instrIdx, src)) return false;
        break;
      }
      default:
        break;
    }
  }
  return true;
}
