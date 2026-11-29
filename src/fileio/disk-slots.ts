// The one place that maps funklang's in-memory slot list to AmigaKlang's
// 16(+4)-slot layout, and applies AmigaKlang V1.5's load rules.
//
// In memory an instrument's slots are a dense list and the loop generator
// (op 22, a post-render op) simply sits last. AmigaKlang only runs it from slot
// 16 (index 15), so everything that leaves the editor — .akp / .aki save, the
// dan-script for aklang2asm, the .mod loop words — uses `diskSlots`.
import { N_SLOTS_MAX, emptySlot } from '../patch/types';
import type { Instrument, Slot } from '../patch/types';
import { isPostRenderOp } from '../schema/op-metadata';
import { normalizeLoop } from '../codegen/loop-norm';

/**
 * The N_SLOTS_MAX slots as AmigaKlang stores them: non-loop slots keep their
 * index; a loop generator moves to index 15 (which it reserves).
 */
export function diskSlots(ins: Instrument): Slot[] {
  const out: Slot[] = [];
  for (let i = 0; i < N_SLOTS_MAX; i++) out.push(emptySlot());
  const loopIdx = ins.slots.findIndex((s) => isPostRenderOp(s.fn));
  for (let i = 0; i < Math.min(N_SLOTS_MAX, ins.slots.length); i++) {
    if (i === loopIdx) continue;            // loop_gen handled below
    if (loopIdx >= 0 && i === 15) continue; // reserve slot 15 when a loop_gen exists
    out[i] = ins.slots[i]!;
  }
  if (loopIdx >= 0) out[15] = ins.slots[loopIdx]!;
  return out;
}

/**
 * AmigaKlang V1.5 load rules, applied to the raw slots read from a file (before
 * trimming): a loop generator stored outside slot 16 is inert there, so it
 * becomes an empty slot; the loop is normalised (`CheckLoopParams`).
 */
export function applyLoadRules(ins: Instrument, rawSlots: Slot[]): void {
  for (let i = 0; i < rawSlots.length; i++) {
    if (i !== 15 && isPostRenderOp(rawSlots[i]!.fn)) rawSlots[i] = emptySlot();
  }
  const loop = normalizeLoop(ins.sampleLength, ins.loopOffset);
  ins.loopOffset = loop.off;
  ins.loopLength = loop.len;
}
