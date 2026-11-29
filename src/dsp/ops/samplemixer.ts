// Op 25 — Sample Mixer. Port of AmigaKlang V1.5 `Renderer.samplemixer` (8-bit path):
//
//   pattern = patterns[gainval % 16];  rl = RowLength(speed);  row = smp / rl
//   on the first sample of row 0..15, per track: an instrument latches
//     (mixlast); a note restarts the track: src = latched−1 when it is rendered
//     before this instrument, else −1; pos = 0; step = NoteStep(note); vol = volume
//   out = clamp(Σ tracks src[pos >> 16] * vol * 4), pos += step; a track whose
//     pos passes the source's length stops (one-shot).
//
// Mixer state is per slot and reset per instrument (`Dsp.ResetMixer`). The
// engine hands in the earlier instruments' 8-bit results (after their loop
// generator), like V1.5's `sample[]`.
import type { OpFn } from '../types';
import { rowLength, noteStep, mixerPattern } from '../sequencer';

const clamp = (v: number): number => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

export const op_samplemixer: OpFn = (state, slotIdx, _vars, slot, smp) => {
  const m = state.mixer;
  const pattern = state.patterns[mixerPattern(slot.gainVal)];
  const base = slotIdx * 4;
  if (pattern) {
    const rl = rowLength(pattern.speed);
    const row = Math.floor(smp / rl);
    if (row < 16 && smp % rl === 0) {
      for (let i = 0; i < 4; i++) {
        const cell = pattern.rows[row]![i]!;
        if (cell.instrument !== 0) m.last[base + i] = cell.instrument;
        if (cell.note !== 0) {
          const src = m.last[base + i]! - 1;
          m.src[base + i] = src >= 0 && src < state.instrIdx ? src : -1;
          m.pos[base + i] = 0;
          m.step[base + i] = noteStep(cell.note);
          m.vol[base + i] = cell.volume;
        }
      }
    }
  }
  let sum = 0;
  for (let j = 0; j < 4; j++) {
    const src = m.src[base + j]!;
    if (src < 0) continue;
    const p = Math.floor(m.pos[base + j]! / 65536);
    const buf = state.mixSources[src];
    if (!buf || p >= buf.length) { m.src[base + j] = -1; continue; }
    sum += buf[p]! * m.vol[base + j]! * 4;
    m.pos[base + j] = m.pos[base + j]! + m.step[base + j]!;
  }
  return clamp(sum);
};
