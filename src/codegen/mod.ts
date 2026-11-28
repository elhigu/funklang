// src/codegen/mod.ts
//
// Bake a patch's rendered instrument samples into an empty ProTracker "M.K."
// module, so the code-generated samples can be loaded straight into a tracker.
// Each of the 31 Klang instruments maps to the matching .mod sample slot; the
// patterns are silent — the samples just appear in the tracker's sample list,
// ready to play. Empty / un-renderable instruments leave an empty slot.
import type { Patch } from '../patch/types';
import { renderPatch } from '../dsp/engine';
import { normalizeLoop } from './loop-norm';
import { diskSlots } from '../fileio/disk-slots';

const HEADER = 1084;     // 31-sample ProTracker header
const PATTERN = 1024;    // one empty (silent) 4-channel pattern

/** Build a 31-sample ProTracker `.mod` with each instrument's rendered 8-bit
 *  sample baked into its sample slot. */
export function emitMod(patch: Patch): Uint8Array {
  // Render the whole patch once (V1.5 renders in instrument order); each
  // RenderResult.bytes is the instrument's 8-bit Amiga sample (v1 >> 8).
  const rendered = renderPatch(patch);
  const samples: (Int8Array | null)[] = [];
  for (let i = 0; i < 31; i++) {
    const ins = patch.instruments[i];
    const len = ins ? Math.max(0, ins.sampleLength | 0) : 0;
    const r = rendered[i];
    samples.push(!ins || len < 2 || !r ? null : r.bytes.subarray(0, len));
  }

  const dataLen = samples.reduce((n, s) => n + (s ? s.length : 0), 0);
  const mod = new Uint8Array(HEADER + PATTERN + dataLen);

  // Header scaffolding (title + order table + pattern stay zero → 1 silent pattern).
  mod[950] = 1;     // song length = 1 position
  mod[951] = 127;   // restart byte (ProTracker default)
  mod[1080] = 0x4d; mod[1081] = 0x2e; mod[1082] = 0x4b; mod[1083] = 0x2e; // "M.K."

  // mod lengths/loops are stored as big-endian WORD counts.
  const beWords = (off: number, bytes: number): void => {
    const w = (bytes >> 1) & 0xffff;
    mod[off] = (w >> 8) & 0xff;
    mod[off + 1] = w & 0xff;
  };

  for (let n = 0; n < 31; n++) {
    const ins = patch.instruments[n];
    const base = 20 + 30 * n;             // sample header n
    if (ins) writeName(mod, base, ins.name);
    const s = samples[n];
    if (!s) continue;
    beWords(base + 22, s.length);         // length (words)
    mod[base + 24] = 0;                    // finetune
    mod[base + 25] = 64;                   // volume (max)
    if (ins && diskSlots(ins)[15]?.fn === 22) { // loop_gen (always slot 16 on disk) → looped
      const { off, len } = normalizeLoop(ins.sampleLength, ins.loopOffset);
      beWords(base + 26, off);
      beWords(base + 28, len);
    } else {
      mod[base + 28] = 0; mod[base + 29] = 1; // one-shot: loop length 1 word
    }
  }

  // Sample data (raw signed 8-bit), concatenated in slot order, after the pattern.
  let p = HEADER + PATTERN;
  for (const s of samples) {
    if (!s) continue;
    for (let k = 0; k < s.length; k++) mod[p++] = s[k]! & 0xff;
  }
  return mod;
}

/** Write a sample name into the 22-byte name field (7-bit ASCII, null-padded). */
function writeName(mod: Uint8Array, base: number, name: string): void {
  const s = (name ?? '').slice(0, 22);
  for (let i = 0; i < s.length; i++) mod[base + i] = s.charCodeAt(i) & 0x7f;
}
