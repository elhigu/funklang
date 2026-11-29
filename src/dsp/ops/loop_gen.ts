// Op 22 — Loop Generator (post-render side-effect, NOT a per-tick op).
//
// In real Klang, op 22 is a flag: when slot[15] of an instrument has fn==22,
// the code-generator (Form1.cs lines 4828, 1471-1474) emits a
// `samplename_flag[i] = 'l'` token. The runtime (main-binary.c lines 83-86)
// checks that flag AFTER the per-tick render loop and, if set, runs
// `loopgen(repeat_length, repeat_offset, BaseAdr)` once over the instrument's
// 8-bit sample buffer. This crossfades the tail of the sample with the bytes
// `repeat_length` before the loop point so the sample loops seamlessly.
//
// `repeat_offset` and `repeat_length` are NOT slot fields — they are
// per-instrument values stored in the .akp (Instrument.loopOffset /
// Instrument.loopLength). The GUI sets them via a separate scrollbar that's
// only visible when op22 is present (Form1.cs case 22, lines 2105-2126).
//
// Origin (V1.00, historical): exe_creator/synthnodes.h lines 200-219.
//
//     void loopgen(WORD repeat_length, WORD repeat_offset, void* BaseAdr) {
//         BYTE* src1 = BaseAdr + repeat_offset;
//         BYTE* src2 = BaseAdr + repeat_offset - repeat_length;
//         int delta = divsw((32767 << 8), repeat_length);
//         int rampup = 0;
//         int rampdown = 32767 << 8;
//         for (smp = 0; smp < repeat_length; smp++) {
//             short a = (rampup >> 8);
//             short b = (rampdown >> 8);
//             BYTE s1 = src1[smp];
//             BYTE s2 = src2[smp];
//             BYTE blend = (mulsw(s1, b) + mulsw(s2, a)) >> 15;
//             src1[smp] = blend;
//             rampup += delta;
//             rampdown -= delta;
//         }
//     }
//
// The result overwrites the 8-bit `sampleBytes` (NOT the int16 `v1` stream).
// So the only audible effect on the rendered instrument itself comes through
// downstream clone/chordgen ops that read its bytes — and through real Amiga
// playback (which reads the same 8-bit buffer).
//
// CAVEATS:
//   - `repeat_offset - repeat_length` can be negative; C pointer arithmetic
//     produces a wild address. The GUI's `checkloopparams()` (Form1.cs lines
//     1400-1410) clamps `loopoffset >= samplelength/2 - 1` and
//     `looplength = samplelength - loopoffset` so this never actually
//     underflows in well-formed patches. We still guard defensively.
//   - `mulsw(s1, b)` truncates both to int16. `s1` is an int8 byte (-128..127)
//     so promotes cleanly; `b` is the high byte of a 0..32767 ramp (so
//     0..127 — fits in int16 trivially).
//   - `divsw` truncates toward zero. For repeat_length == 0 we no-op.
//   - The op runs ONLY if slot[15].fn === 22 (the GUI's exact trigger).

/**
 * Apply the V1.5 loop crossfade to an instrument's 8-bit sample buffer, in
 * place (port of AmigaKlang.Core `Renderer.loopgen` + `Patch.LoopFade`):
 *
 *   fd    = max(0, min(loopLength, loopOffset))   — no crossfade when 0
 *   start = loopOffset + loopLength - fd           — the last fd bytes of the loop
 *   step  = 8388352 / fd; rise 0 → 8388352, fall 8388352 → 0
 *   b[start+i] = (byte)(((sbyte)b[start+i] * (fall>>8) + (sbyte)b[start+i-loopLength] * (rise>>8)) * 2 >> 16)
 *
 * The end of the loop is blended with the part in front of the loop start, so
 * the loop can start anywhere (even at 0, which means no crossfade).
 */
export function applyLoopGen(bytes: Int8Array, loopOffset: number, loopLength: number): void {
  const len = loopLength | 0;
  const fd = Math.max(0, Math.min(len, loopOffset | 0));
  if (fd <= 0) return;
  const start = (loopOffset | 0) + len - fd;
  const step = (8388352 / fd) | 0;
  let rise = 0;
  let fall = 8388352;
  for (let i = 0; i < fd; i++) {
    const a = start + i;
    const b = a - len;
    if (a >= 0 && a < bytes.length && b >= 0) {
      const mix = (Math.imul(bytes[a]!, (fall >> 8) << 16 >> 16) + Math.imul(bytes[b]!, (rise >> 8) << 16 >> 16)) * 2;
      bytes[a] = mix >> 16;
    }
    rise += step;
    fall -= step;
  }
}

/**
 * The 16-bit crossfade V1.5's wide render (`RenderWide`) applies to `sample16`
 * alongside the 8-bit one, over the same samples:
 *   w[start+i] = (short)((w[start+i] * (short)(fall>>8) + w[start+i-loopLength] * (short)(rise>>8)) >> 15)
 */
export function applyLoopGenWide(wide: Int16Array, loopOffset: number, loopLength: number): void {
  const len = loopLength | 0;
  const fd = Math.max(0, Math.min(len, loopOffset | 0));
  if (fd <= 0) return;
  const start = (loopOffset | 0) + len - fd;
  const step = (8388352 / fd) | 0;
  let rise = 0;
  let fall = 8388352;
  for (let i = 0; i < fd; i++) {
    const a = start + i;
    const b = a - len;
    if (a >= 0 && a < wide.length && b >= 0) {
      wide[a] = (Math.imul(wide[a]!, (fall >> 8) << 16 >> 16) + Math.imul(wide[b]!, (rise >> 8) << 16 >> 16)) >> 15;
    }
    rise += step;
    fall -= step;
  }
}

/**
 * Does this instrument trigger loopgen?
 *
 * The Amiga binary (Form1.cs line 4828 codegen) hard-checks slot 15.
 * Funklang accepts loop_gen at ANY slot position so freshly-built
 * dense patches (where loop_gen sits at the last filled index, not
 * necessarily 15) play back with the crossfade live in the editor.
 *
 * Audited every fixture (164/164 loop_gen instances at slot 15), so
 * this is a strict superset of the original behaviour — every patch
 * that used to trigger still does, plus the new "dense in-memory"
 * case. The serializer (`writeInstrument`) ensures loop_gen ends up
 * at on-disk slot 15 so the real Amiga binary still works.
 */
export function shouldRunLoopGen(slots: ReadonlyArray<{ fn: number }>): boolean {
  for (const s of slots) if (s.fn === 22) return true;
  return false;
}
