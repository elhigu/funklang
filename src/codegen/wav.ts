// src/codegen/wav.ts
//
// WAV export, byte for byte AmigaKlang V1.5 `Wav.Write` / `Wav.WriteInstrument`
// (AmigaKlang.Core/Wav.cs): the 8-bit Amiga sample as unsigned mono PCM at the C-3
// rate, plus a `smpl` chunk with one forward loop when the instrument uses the loop
// generator. "Export all WAVs" (MainForm `exportAllWavs_Click`) writes one per
// instrument longer than 2 samples, named `AmigaKlang NN name.wav`.
import type { Patch } from '../patch/types';
import { usesLoopGenerator, isExportedInstrument } from '../patch/queries';
import { normalizeLoop } from './loop-norm';

/** V1.5 `Wav.ExportRate` = `Paula.Rate(0, 3)`: C-3, period 214. */
export const WAV_EXPORT_RATE = 16574;

/** V1.5 `Wav.Write`. `loopStart` outside 0..length-1 writes no `smpl` chunk. */
export function writeWav(sample: Int8Array, length: number, rate: number, loopStart = -1): Uint8Array {
  const loop = loopStart >= 0 && loopStart < length;
  const padded = length + (length & 1);
  const smpl = loop ? 60 : 0;
  const out = new Uint8Array(44 + padded + (loop ? 8 + smpl : 0));
  const v = new DataView(out.buffer);
  const tag = (o: number, t: string): void => { for (let i = 0; i < 4; i++) out[o + i] = t.charCodeAt(i); };
  tag(0, 'RIFF'); v.setInt32(4, 36 + padded + (loop ? 8 + smpl : 0), true);
  tag(8, 'WAVE'); tag(12, 'fmt '); v.setInt32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setInt32(24, rate, true); v.setInt32(28, rate, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  tag(36, 'data'); v.setInt32(40, length, true);
  for (let i = 0; i < length; i++) out[44 + i] = ((sample[i] ?? 0) ^ 0x80) & 0xff;
  if (loop) {
    const o = 44 + padded;
    tag(o, 'smpl'); v.setInt32(o + 4, smpl, true);
    // manufacturer, product, sample period (ns), MIDI unity note, pitch fraction,
    // SMPTE format / offset, loop count, sampler data, then the loop: cue id, type
    // (forward), start, end (inclusive), fraction, play count (endless).
    const f = [0, 0, Math.round(1e9 / rate), 60, 0, 0, 0, 1, 0, 0, 0, loopStart, length - 1, 0, 0];
    f.forEach((x, k) => v.setInt32(o + 8 + 4 * k, x, true));
  }
  return out;
}

/** V1.5 `Wav.WriteInstrument`: instrument `idx`'s rendered 8-bit sample. */
export function instrumentWav(patch: Patch, idx: number, bytes: Int8Array): Uint8Array {
  const ins = patch.instruments[idx]!;
  const len = Math.max(0, ins.sampleLength);
  const loopStart = usesLoopGenerator(ins) ? normalizeLoop(ins.sampleLength, ins.loopOffset).off : -1;
  return writeWav(bytes, len, WAV_EXPORT_RATE, loopStart);
}

/** MainForm `SafeFileName` as on Windows (where V1.5 runs): `"<>|:*?\/` and control characters → `_`. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return (name ?? '').replace(/["<>|:*?\\/\u0000-\u001f]/g, '_');
}

/** Two-digit upper-case hex instrument number (`{i + 1:X2}`). */
export const instrumentNumber = (idx: number): string => (idx + 1).toString(16).toUpperCase().padStart(2, '0');

/** V1.5 "Export all WAVs": one file per instrument longer than 2 samples. */
export function allInstrumentWavs(patch: Patch, rendered: ReadonlyArray<Int8Array | null>, base = 'AmigaKlang'): { name: string; bytes: Uint8Array }[] {
  const out: { name: string; bytes: Uint8Array }[] = [];
  for (let i = 0; i < 31; i++) {
    const ins = patch.instruments[i];
    if (!ins || !isExportedInstrument(ins)) continue;
    out.push({
      name: `${base} ${instrumentNumber(i)} ${safeFileName(ins.name)}.wav`,
      bytes: instrumentWav(patch, i, rendered[i] ?? new Int8Array(0)),
    });
  }
  return out;
}
