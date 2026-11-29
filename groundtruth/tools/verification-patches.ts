// funklang/groundtruth/tools/verification-patches.ts
// Shared in-memory builders for the P01-P07 verification patches. Used both by
// the .akp generator (gen-verification-patches.ts) and the byte-exact test, so
// they exercise the exact same patches without parsing the gitignored .akp files.
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';

export function ins(p: Patch, k: number, sampleLength: number, slots: Array<Partial<Slot>>, name = `i${k}`) {
  const I = p.instruments[k]!;
  I.name = name; I.sampleLength = sampleLength;
  I.slots = Array.from({ length: 16 }, () => ({ ...emptySlot() }));
  slots.forEach((s, i) => { I.slots[i] = { ...emptySlot(), ...s }; });
}

export function P01(): Patch { const p = emptyPatch(); ins(p, 0, 5000, [{ fn: 2, outVar: 1, freqVal: 1000, gainVal: 64 }]); return p; }

export function P02(): Patch {
  const p = emptyPatch();
  const regular = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,18,19,21];
  regular.forEach((fn, k) => {
    ins(p, k, 6000, [
      { fn: 2, outVar: 1, freqVal: 500, gainVal: 40 },
      { fn, outVar: 1, val1: 1, freqVal: 300, gainVal: 50, widthVal: 20, val2: 0, val2Value: 7 },
    ], `op${fn}`);
  });
  return p;
}

export function P03(): Patch {
  const p = emptyPatch();
  ins(p, 0, 6000, [
    { fn: 2, outVar: 1, freq: 0, freqVal: 700, gain: 0, gainVal: 33 },
    { fn: 2, outVar: 2, freq: 1, freqVal: 700, gain: 1, gainVal: 33 },
    { fn: 5, outVar: 3, width: 2, widthVal: 9, freqVal: 100, gainVal: 12 },
  ], 'modes');
  return p;
}

export function P04(): Patch {
  const p = emptyPatch();
  ins(p, 0, 8000, [
    { fn: 2, outVar: 1, freqVal: 400, gainVal: 60 },
  ], 'loop');
  p.instruments[0]!.slots[15] = { ...emptySlot(), fn: 22 };
  p.instruments[0]!.loopOffset = 0x200; p.instruments[0]!.loopLength = 0x100;
  return p;
}

export function P05(): Patch {
  const p = emptyPatch();
  ins(p, 0, 4000, [{ fn: 20, outVar: 1, gain: 0 }, { fn: 20, outVar: 2, gain: 1 }], 'imports');
  p.importedSamples[0]!.data = Int8Array.from(Array.from({ length: 64 }, (_, i) => (i % 200) - 100));
  p.importedSamples[1]!.data = Int8Array.from(Array.from({ length: 32 }, (_, i) => i - 16));
  return p;
}

export function P06(): Patch {
  const p = emptyPatch();
  ins(p, 0, 5000, [{ fn: 2, outVar: 1, freqVal: 800, gainVal: 50 }], 'src');
  ins(p, 1, 5000, [{ fn: 17, outVar: 1, freqVal: 50, val2Value: 3, gain: 0, gainVal: 0 }], 'clone');
  ins(p, 2, 5000, [{ fn: 18, outVar: 1, gain: 0, freq: 1, width: 2, val1: 3, val2Value: 5 }], 'chord');
  return p;
}

export function P07(): Patch {
  const p = emptyPatch();
  ins(p, 0, 5000, [{ fn: 2, outVar: 1, freqVal: 400, gainVal: 60 }], 'a');
  ins(p, 1, 2, [{ fn: 2, outVar: 1, freqVal: 400, gainVal: 60 }], 'gap');
  ins(p, 2, 5000, [{ fn: 1, outVar: 1, val1: 1, gainVal: 20 }], 'b');
  return p;
}

export const VERIFICATION_PATCHES: Record<string, Patch> = {
  P01: P01(), P02: P02(), P03: P03(), P04: P04(), P05: P05(), P06: P06(), P07: P07(),
};

// ── AmigaKlang V1.5 verification set ─────────────────────────────────────────
// Patches that exercise the behaviour V1.5 changed (or that only the sequential
// whole-patch render reaches). Written by `gen-verification-patches --set v15`
// to external-paths `v15VerificationDir()` (outside the repo).

const saw = (outVar: number, freqVal = 1234, gainVal = 100): Partial<Slot> => ({ fn: 2, outVar, freqVal, gainVal });
const sine = (outVar: number, freqVal: number, gainVal = 128): Partial<Slot> => ({ fn: 4, outVar, freqVal, gainVal });
const noise = (outVar: number, gainVal = 90): Partial<Slot> => ({ fn: 6, outVar, gainVal });
const loopGen = (): Partial<Slot> => ({ fn: 22, outVar: 0 });

function withLoop(p: Patch, k: number, sl: number, off: number, body: Array<Partial<Slot>>, name: string): void {
  const slots: Array<Partial<Slot>> = [...body];
  while (slots.length < 15) slots.push({});
  slots[15] = loopGen();
  ins(p, k, sl, slots, name);
  p.instruments[k]!.loopOffset = off;
  p.instruments[k]!.loopLength = sl - off;
}

export function V15_TWO_REVERBS(): Patch {
  const p = emptyPatch();
  ins(p, 0, 8000, [
    saw(2, 700, 90),
    { fn: 13, outVar: 1, val1: 2, val2Value: 100, gainVal: 60 },
    { fn: 13, outVar: 3, val1: 1, val2Value: 80, gainVal: 50 },
    { fn: 9, outVar: 1, val1: 1, val2: 3 },
  ], 'two reverbs');
  ins(p, 1, 4000, [saw(2, 300), { fn: 13, outVar: 1, val1: 2, val2Value: 90, gainVal: 70 }], 'one reverb after');
  return p;
}

export function V15_CHORD_OVERRUN(): Patch {
  const p = emptyPatch();
  ins(p, 0, 1000, [saw(1, 900, 110)], 'short source');
  ins(p, 1, 4000, [{ fn: 18, outVar: 1, gain: 0, freq: 4, width: 7, val1: 12, val2Value: 10 }], 'chord past source end');
  ins(p, 2, 600, [{ fn: 18, outVar: 1, gain: 0, freq: 3, width: 0, val1: 0, val2Value: 0 }], 'chord within source');
  return p;
}

export function V15_CLONE_TRANSPOSE(): Patch {
  const p = emptyPatch();
  ins(p, 0, 4000, [saw(2, 800, 120), { fn: 8, outVar: 3, val1Value: 20, val2Value: 0, gainVal: 128 },
    { fn: 10, outVar: 1, val1: 2, val2: 3 }], 'source');
  ins(p, 1, 4000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 0, freqVal: -32768 }], 'octave down');
  ins(p, 2, 4000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 0, freqVal: -16384 }], 'transpose -16384');
  ins(p, 3, 4000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 0, freqVal: 16384 }], 'transpose +16384');
  ins(p, 4, 4000, [sine(2, 40), { fn: 17, outVar: 1, gain: 0, gainVal: 0, freq: 2 }], 'vibrato from v2');
  return p;
}

export function V15_CLONE_REVERSE(): Patch {
  const p = emptyPatch();
  ins(p, 0, 3000, [saw(1, 600, 120)], 'source');
  ins(p, 1, 3000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 1, val2Value: 0 }], 'reverse');
  ins(p, 2, 3000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 1, val2Value: 100 }], 'reverse offset 100');
  ins(p, 3, 3000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 0, val2Value: 500 }], 'forward offset 500');
  ins(p, 4, 3000, [{ fn: 17, outVar: 1, gain: 0, gainVal: 1, val2Value: 0, freqVal: 8000 }], 'reverse transposed');
  return p;
}

export function V15_LOOP_LOW_OFFSET(): Patch {
  const p = emptyPatch();
  const body = [saw(2, 1500, 100), noise(3, 30), { fn: 9, outVar: 1, val1: 2, val2: 3 }];
  withLoop(p, 0, 8192, 0, body, 'loop from 0');
  withLoop(p, 1, 8192, 2, body, 'loop from 2');
  withLoop(p, 2, 8192, 2048, body, 'loop from len/4');
  withLoop(p, 3, 8192, 4095, body, 'odd offset 4095');
  withLoop(p, 4, 600, 500, body, 'short loop (RL < 256)');
  return p;
}

export function V15_NOISE_CHAIN(): Patch {
  const p = emptyPatch();
  for (let k = 0; k < 8; k++) {
    ins(p, k, 1500 + 100 * k, k === 0 || k === 3 || k === 7 ? [noise(1, 60 + k)] : [sine(1, 500 + 50 * k)], `n${k}`);
  }
  return p;
}

export function V15_SELF_CLONE(): Patch {
  const p = emptyPatch();
  ins(p, 0, 2000, [saw(2, 900, 100), { fn: 17, outVar: 3, gain: 0, gainVal: 0, freqVal: -32768 },
    { fn: 9, outVar: 1, val1: 2, val2: 3 }], 'self clone octave down');
  ins(p, 1, 2000, [saw(2, 700, 100), { fn: 17, outVar: 3, gain: 1, gainVal: 1 },
    { fn: 9, outVar: 1, val1: 2, val2: 3 }], 'self clone reversed');
  return p;
}

export const V15_VERIFICATION_PATCHES: Record<string, () => Patch> = {
  'two-reverbs': V15_TWO_REVERBS,
  'chord-overrun': V15_CHORD_OVERRUN,
  'clone-transpose': V15_CLONE_TRANSPOSE,
  'clone-reverse': V15_CLONE_REVERSE,
  'loop-low-offset': V15_LOOP_LOW_OFFSET,
  'noise-chain': V15_NOISE_CHAIN,
  'self-clone': V15_SELF_CLONE,
};
