// Constraints for the loop region (op22 loop_gen) — AmigaKlang V1.5 rules.
//
// The loop always runs from `loopOffset` to the END of the sample, so
// loopLength = sampleLength - loopOffset; the user only picks the offset:
//
//   * loopOffset is even;
//   * 0 <= loopOffset <= sampleLength - 2 (at least 2 samples in the loop).
//
// V1.5 dropped the old V1.00 minimum of half the sample length (see
// docs/klang-behavior.md 2026-11-28): the loop may start anywhere, and the
// loop generator crossfades min(loopLength, loopOffset) samples.

import { normalizeLoop } from '../codegen/loop-norm';

/** Smallest loop offset valid for `sampleLength` (V1.5: always 0). */
export function minLoopOffset(_sampleLength: number): number {
  return 0;
}

/** Largest loop offset valid for `sampleLength` (leaves ≥2 samples in the loop). */
export function maxLoopOffset(sampleLength: number): number {
  if (sampleLength <= 2) return 0;
  return (sampleLength - 2) & ~1;
}

/** Enumerate every valid loop offset (ascending) for a given sample length. */
export function validLoopOffsets(sampleLength: number): number[] {
  if (sampleLength < 2) return [];
  const lo = minLoopOffset(sampleLength);
  const hi = maxLoopOffset(sampleLength);
  if (hi < lo) return [];
  const out: number[] = [];
  for (let v = lo; v <= hi; v += 2) out.push(v);
  return out;
}

/**
 * Snap a proposed loop offset to a VALID value for `sampleLength`, exactly
 * like V1.5 `NormalizeLoop`: odd values round UP to even, then clamp to
 * 0..sampleLength-2. Returns 0 when there is no room for a loop.
 */
export function clampLoopOffset(sampleLength: number, proposed: number): number {
  if (sampleLength <= 2) return 0;
  return normalizeLoop(sampleLength, proposed).off;
}

/**
 * Loop region length implied by a (sampleLength, loopOffset) pair.
 * Always `sampleLength - loopOffset`; no separate length field is needed.
 */
export function loopLengthFor(sampleLength: number, loopOffset: number): number {
  return Math.max(0, sampleLength - loopOffset);
}
