// Op 18 — chordgen(int sample, void* BaseAdr, BYTE n1, BYTE n2, BYTE n3, UBYTE shift)
//   int buf = *(BYTE*)(BaseAdr + sample) << 7;
//   if (n1==1 || n2==1 || n3==1) buf += *(BYTE*)(shift + BaseAdr + ((mulsw(sample, 271)) >> 8)) << 7;
//   if (n1==2 || ...)            buf += *(BYTE*)(shift + BaseAdr + ((mulsw(sample, 287)) >> 8)) << 7;
//   ... up to n==12 ...
//   if (n*==8|9|10) uses >>7 instead of >>8.
//   if (n*==12)     uses sample<<1 (no mulsw).
//   return clamp(buf);
//
// Origin (V1.00 C core, historical): exe_creator/synthnodes.h line 180-195.
// V1.00 harness args (historical, refrender.c case 18):
//   sample = smp (tick index)
//   BaseAdr = pre-rendered source instrument's sample bytes (BYTE-truncated v1).
//             Source instrument index is `slot.gain`.
//   n1 = (BYTE)slot.freq
//   n2 = (BYTE)slot.width
//   n3 = (BYTE)slot.val1
//   shift = (UBYTE)slot.val2Value
//
// Subtleties:
//   - BaseAdr+sample reads RAW signed-byte. We use Int8Array.
//   - Out-of-bounds reads in C UB — but in practice the source bytes are a
//     contiguous block within ModAdr. refrender.c case 18 doesn't bounds-
//     check at all (matches C exactly), so we mimic: if address falls
//     beyond `cloneBuffers[src].length`, we read 0 (mirrors how a calloc-
//     allocated buffer's tail bytes would be 0). This is the only safe
//     interpretation in JS.
//   - mulsw truncates each arg to int16; sample fits in int16 only for
//     sampleLength < 32768. For longer instruments the C code is buggy
//     (mulsw wraps); we reproduce the wrap exactly via toI16.
//   - "shift + BaseAdr + …" — shift is UBYTE (0..255), added to the
//     address. `*(BYTE*)(shift+ ...)` = signed-byte read.
//   - `<< 7` is short → int promotion then shift; result <= 127*128 = 16256.
//   - The buf accumulator is int; final clamp to short.

import type { OpFn } from '../types';
import { clampI16 } from './_helpers';

// Walking pattern: (note → (multiplier, shift-amount)). When mult==-1 the
// "sample<<1" form is used. Order matches synthnodes.h ascending n.
const STEPS: ReadonlyArray<[note: number, mult: number, shr: number]> = [
  [1,  271, 8],
  [2,  287, 8],
  [3,  304, 8],
  [4,  322, 8],
  [5,  342, 8],
  [6,  362, 8],
  [7,  383, 8],
  [8,  203, 7],
  [9,  215, 7],
  [10, 228, 7],
  [11, 483, 8],
  [12, -1,  0],   // sample << 1
];

/** The chord sum over a source; `at(pos)` reads one voice (0 at / past the end). */
function chord(slot: Parameters<OpFn>[3], vars: Int16Array, t: number, at: (pos: number) => number): number {
  const n1 = slot.freq & 0xff;
  const n2 = slot.width & 0xff;
  const n3 = slot.val1 & 0xff;
  const shift = (slot.val2 > 0 && slot.val2 <= 4) ? (vars[slot.val2]! & 0xff) : (slot.val2Value & 0xff);
  let buf = at(t);
  for (const [note, mult, shr] of STEPS) {
    if (n1 !== note && n2 !== note && n3 !== note) continue;
    const offset = mult === -1 ? (t << 1) : (Math.imul(t, mult) >> shr);
    buf = (buf + at(offset + shift)) | 0;
  }
  return clampI16(buf);
}

export const op_chordgen: OpFn = (state, _slotIdx, vars, slot, t) => {
  // V1.5 Dsp.chordgen: n1/n2/n3/shift are unsigned bytes, `sample` is an int,
  // and a voice whose position is at or past the source length reads 0 (At()).
  const src = state.cloneBuffers.get(slot.gain);
  if (!src) return 0;
  const length = src.length;
  return chord(slot, vars, t, (pos) => (pos >= length || pos < 0 ? 0 : src[pos]! << 7));
};

/** V1.5 `RenderWide` chordgen (the `short[]` overload): each voice reads `sample16 >> 1`. */
export const op_chordgen_wide: OpFn = (state, _slotIdx, vars, slot, t) => {
  const src = state.cloneWide.get(slot.gain);
  if (!src) return 0;
  const length = src.length;
  return chord(slot, vars, t, (pos) => (pos >= length || pos < 0 ? 0 : src[pos]! >> 1));
};
