// src/codegen/mod.ts
//
// ProTracker .mod export, byte for byte AmigaKlang V1.5 `ModFile`
// (AmigaKlang.Core/ModFile.cs, "Export samples to amiga mod"). Each of the 31 Klang
// instruments maps to the matching sample slot:
//   - new module (`NewModule`): one empty pattern, the instrument names (7-bit ASCII,
//     '?' for anything else), volume 64 and loop length 1 in every slot;
//   - into an existing `M.K.` / `M!K!` module (`WithSamples`): its song (header,
//     order table, patterns) and sample names / finetunes / volumes stay; the sample
//     lengths, the loops of loop-generator instruments and all sample data are replaced.
// Warts kept: the length word is `sampleLength >> 1` but `sampleLength` bytes are
// copied, and a one-shot keeps the loop words the module already had.
import type { Patch } from '../patch/types';
import { renderPatch } from '../dsp/engine';
import { normalizeLoop } from './loop-norm';
import { usesLoopGenerator } from '../patch/queries';

/** V1.5's `PatchFormatException` for a module it cannot export into. */
export class ModuleFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModuleFormatError';
  }
}

const at = (m: Uint8Array, o: number, s: string): boolean =>
  m.length > 1083 && [...s].every((c, i) => m[o + i] === c.charCodeAt(0));

/** V1.5 `ModFile.IsMK`: "M.K." at 1080. */
export const isMK = (mod: Uint8Array): boolean => at(mod, 1080, 'M.K.');
/** V1.5 `ModFile.IsMKBang`: "M!K!" at 1080 (more than 64 patterns). */
export const isMKBang = (mod: Uint8Array): boolean => at(mod, 1080, 'M!K!');

/** V1.5 `ModFile.SongLength`: header + (highest pattern in the 128 orders + 1) patterns. */
export function modSongLength(mod: Uint8Array): number {
  let max = 0;
  for (let i = 952; i <= 1079; i++) if (mod[i]! > max) max = mod[i]!;
  return 1084 + (max + 1) * 1024;
}

const putWord = (m: Uint8Array, o: number, v: number): void => {
  m[o] = (v >> 8) & 0xff;
  m[o + 1] = v & 0xff;
};

/** V1.5 `NewModule` (`patterns` > 1: room for the test .mod's song, all else the same). */
export function newModuleHeader(patch: Patch, patterns = 1): Uint8Array {
  const m = new Uint8Array(1084 + patterns * 1024);
  for (let i = 0; i < 31; i++) {
    const b = 20 + 30 * i;
    const name = patch.instruments[i]?.name ?? '';
    for (let j = 0; j < 22 && j < name.length; j++) {
      const c = name.charCodeAt(j);
      m[b + j] = c < 0x80 ? c : 63; // '?'
    }
    m[b + 25] = 64;
    putWord(m, b + 28, 1);
  }
  m[950] = 1;
  m[951] = 127;
  m[1080] = 0x4d; m[1081] = 0x2e; m[1082] = 0x4b; m[1083] = 0x2e; // "M.K."
  return m;
}

/** V1.5 `WriteSampleHeaders`. */
function writeSampleHeaders(m: Uint8Array, patch: Patch): void {
  for (let i = 0; i < 31; i++) {
    const ins = patch.instruments[i];
    const len = Math.max(0, ins?.sampleLength ?? 0);
    putWord(m, 42 + 30 * i, (len >> 1) & 0xffff);
    if (ins && usesLoopGenerator(ins)) {
      const loop = normalizeLoop(ins.sampleLength, ins.loopOffset);
      putWord(m, 46 + 30 * i, (loop.off >> 1) & 0xffff);
      putWord(m, 48 + 30 * i, (loop.len >> 1) & 0xffff);
    }
  }
}

/**
 * V1.5 `ModFile.WithSamples`: the rendered 8-bit samples (`bytes[i]`, sampleLength
 * long) in a new module (`src` null) or in `src`. Throws `ModuleFormatError` for a
 * file that is no M.K. / M!K! module.
 */
export function modWithSamples(src: Uint8Array | null, patch: Patch, bytes: ReadonlyArray<Int8Array | null>): Uint8Array {
  const from = src ?? newModuleHeader(patch);
  if (!isMK(from) && !isMKBang(from)) throw new ModuleFormatError('Not an Amiga mod file!!');
  const song = modSongLength(from);
  const lens = Array.from({ length: 31 }, (_, i) => Math.max(0, patch.instruments[i]?.sampleLength ?? 0));
  const total = lens.reduce((n, l) => n + l, 0);
  const out = new Uint8Array(Math.max(from.length, song + total));
  out.set(from);
  writeSampleHeaders(out, patch);
  let o = song;
  for (let i = 0; i < 31; i++) {
    const s = bytes[i];
    for (let k = 0; k < lens[i]!; k++) out[o + k] = (s?.[k] ?? 0) & 0xff;
    o += lens[i]!;
  }
  return out.slice(0, o);
}

/** The 8-bit samples of the whole-patch render (V1.5 `Renderer.RenderAll`). */
export const renderedBytes = (patch: Patch): (Int8Array | null)[] => renderPatch(patch).map((r) => r?.bytes ?? null);

/** A new 31-sample ProTracker module with every instrument baked in (V1.5 bytes). */
export function emitMod(patch: Patch): Uint8Array {
  return modWithSamples(null, patch, renderedBytes(patch));
}
