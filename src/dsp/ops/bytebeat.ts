// Op 26 — Bytebeat. Port of AmigaKlang V1.5 `Renderer.generate` case 26:
//
//   b = gainval;  if (gain > 0) b = (byte)variable[gain];
//   out = formula parsed ? Bytebeat.Sample(formula, (ushort)smp, b) : 0
//
// The engine parses each bytebeat slot's formula once per render (V1.5
// `PrepareFormulas`) into `state.bytebeat[slot]`; an unparsable one stays null
// and the slot is silent.
import type { OpFn } from '../types';
import { bytebeatSampleOf } from '../bytebeat';

export const op_bytebeat: OpFn = (state, slotIdx, vars, slot, t) => {
  const f = state.bytebeat[slotIdx];
  if (!f) return 0;
  const gain = slot.gain > 0 ? (vars[slot.gain] ?? 0) & 0xff : slot.gainVal & 0xff;
  return bytebeatSampleOf(f(t & 0xffff), gain);
};
