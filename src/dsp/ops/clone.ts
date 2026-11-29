// Op 17 — Clone Sample. Port of AmigaKlang V1.5 `Renderer.generate` case 17 and
// `Dsp.CloneStep`.
//
//   len  = samplelength[src]              (uint)
//   t    = transpose (freqVal or variable[freq])
//   pos  = clonepos[slot] >> 16           (16.16 phase, reset per instrument)
//   offs = (ushort)val2Value
//   if (pos + offs < len):
//       gainVal == 0 → forward : src[pos + offs] << 8
//       gainVal == 1 → reverse : src[len - pos - offs] << 8   (len itself is one
//                                past the end → reads the zeroed buffer → 0)
//       otherwise     → the output variable keeps its previous value
//       clonepos[slot] += CloneStep(t) = 65536 + (t < 0 ? t : 2*t)
//   else → 0
//
// So transpose −32768 plays at half speed (one octave down), 0 at the original
// speed and +32767 at almost double speed. A modulated transpose integrates
// the phase (a real pitch bend).
import type { OpFn } from '../types';
import { pickShort } from './_helpers';

export const cloneStep = (t: number): number => 65536 + (t < 0 ? t : 2 * t);

export const op_clone: OpFn = (state, slotIdx, vars, slot, _t) => {
  const src = state.cloneBuffers.get(slot.gain);
  const len = src ? src.length : 0;
  const transpose = pickShort(slot.freq, slot.freqVal, vars);
  const pos = Math.floor(state.clonepos[slotIdx]! / 65536);
  const offs = slot.val2Value & 0xffff;
  if (!src || pos + offs >= len) return 0;
  let out: number;
  if (slot.gainVal === 0) {
    out = src[pos + offs]! << 8;
  } else if (slot.gainVal === 1) {
    const r = len - pos - offs;
    out = r < len ? src[r]! << 8 : 0;
  } else {
    out = slot.outVar >= 0 && slot.outVar <= 4 ? vars[slot.outVar]! : 0;
  }
  state.clonepos[slotIdx] = state.clonepos[slotIdx]! + cloneStep(transpose);
  return out;
};

/**
 * V1.5 `RenderWide` clone (`Source` with `sample16`): reads the source's 16-bit
 * samples; the reverse read is `len - pos - offs - 1` (the 8-bit path's index is one
 * further, past the end, on its first sample).
 */
export const op_clone_wide: OpFn = (state, slotIdx, vars, slot, _t) => {
  const src = state.cloneWide.get(slot.gain);
  const len = src ? src.length : 0;
  const transpose = pickShort(slot.freq, slot.freqVal, vars);
  const pos = Math.floor(state.clonepos[slotIdx]! / 65536);
  const offs = slot.val2Value & 0xffff;
  if (!src || pos + offs >= len) return 0;
  let out: number;
  if (slot.gainVal === 0) out = src[pos + offs]!;
  else if (slot.gainVal === 1) out = src[len - pos - offs - 1]!;
  else out = slot.outVar >= 0 && slot.outVar <= 4 ? vars[slot.outVar]! : 0;
  state.clonepos[slotIdx] = state.clonepos[slotIdx]! + cloneStep(transpose);
  return out;
};
