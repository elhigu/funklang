// Seeded random patches for the real-oracle sweep (check-real.ts --fuzz N): every op the
// editor offers (plus the Sample Mixer), each parameter drawn from its editor range
// (op-metadata), variables or constants, imports (delta / ADPCM), loops and patterns.
import { OP_DEFS } from '../../../src/schema/op-metadata';
import { emptyPatch, emptySlot } from '../../../src/patch/types';
import type { Patch, Slot } from '../../../src/patch/types';
import { BYTEBEAT_EXAMPLES } from '../../../src/dsp/bytebeat';
import { BYTEBEAT_ASM_FORMULAS } from './cases';

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FORMULAS = [...BYTEBEAT_EXAMPLES, ...BYTEBEAT_ASM_FORMULAS];

export function fuzzPatch(seed: number): Patch {
  const r = rng(seed);
  const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]!;
  const p = emptyPatch();
  const ops = OP_DEFS.filter((d) => !d.unsupported && !d.postRender);
  for (let k = 0; k < 12; k++) {
    if (r() < 0.3) {
      p.importedSamples[k]!.data = Int8Array.from({ length: int(1, 3000) }, () => int(-128, 127));
      p.importedSamples[k]!.adpcm = r() < 0.4;
    }
  }
  for (let pt = 0; pt < 3; pt++) {
    p.patterns[pt]!.speed = int(1, 31);
    for (let n = int(0, 8); n > 0; n--) {
      p.patterns[pt]!.rows[int(0, 15)]![int(0, 3)] = { note: int(0, 36), instrument: int(0, 8), volume: int(0, 64) };
    }
  }
  const count = int(1, 8);
  for (let i = 0; i < count; i++) {
    const ins = p.instruments[i]!;
    ins.name = `fz${seed}_${i + 1}`;
    ins.sampleLength = r() < 0.15 ? int(0, 8) : int(100, r() < 0.2 ? 40000 : 5000);
    if (r() < 0.15) continue; // an empty instrument
    const slots: Slot[] = [];
    for (let n = int(1, 7); n > 0; n--) {
      const d = pick(ops);
      const s: Slot = { ...emptySlot(), fn: d.code, outVar: int(1, 4) };
      for (const prm of d.params) {
        const t = prm.type;
        switch (t.kind) {
          case 'const-int': s[prm.field] = int(t.min, t.max); break;
          case 'var-source': s[prm.field] = int(t.allowNone ? 0 : 1, 4); break;
          case 'var-or-const':
            s[prm.selector!] = r() < 0.6 ? 0 : int(1, 4);
            s[prm.field] = r() < 0.2 ? pick([t.min, t.max, 0, 1, 2, 64, 128, 256, 255, 8, 9]) : int(t.min, t.max);
            if (s[prm.field] < t.min || s[prm.field] > t.max) s[prm.field] = t.min;
            break;
          case 'enum': s[prm.field] = pick(t.options).value; break;
          case 'instr-ref': s[prm.field] = int(0, 8); break;
          case 'sample-ref': s[prm.field] = int(0, 11); break;
          case 'pattern-info': s[prm.field] = int(0, 3); break;
        }
      }
      if (d.code === 26) s.formula = pick(FORMULAS);
      slots.push(s);
    }
    ins.slots = slots;
    if (r() < 0.3 && ins.sampleLength > 10) {
      ins.loopOffset = int(0, ins.sampleLength);
      ins.loopLength = int(0, ins.sampleLength - ins.loopOffset);
      while (ins.slots.length < 16) ins.slots.push({ ...emptySlot() });
      ins.slots[15] = { ...emptySlot(), fn: 22, outVar: 1 };
    }
  }
  return p;
}
