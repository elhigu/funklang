// Op 1 — vol(short val, UBYTE gain) → mulsw(val, gain) >> 7
//
// Origin (V1.00 C core, historical): exe_creator/synthnodes.h line 23-25.
// V1.00 harness args (historical, refrender.c case 1):
//   val  = pick_short(slot.val1, slot.val1Value, vars)
//   gain = pick_byte (slot.gain, slot.gainVal,   vars)

import type { OpFn } from '../types';
import { inVar, pickByte, vol } from './_helpers';

export const op_vol: OpFn = (_state, _slotIdx, vars, slot, _t) => {
  const val = inVar(vars, slot.val1);
  const gain = pickByte(slot.gain, slot.gainVal, vars);
  return vol(val, gain);
};
