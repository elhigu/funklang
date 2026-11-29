// The frozen akgen cases: every per-op fixture, the aklang2asm 1.23 deltas, the
// V1.5 verification patches and one real patch. Shared by freeze.ts and the test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './check';
import { parseAkp, serializeAkp } from '../../../src/fileio/akp';
import { emptyPatch, emptySlot } from '../../../src/patch/types';
import type { Patch, Slot } from '../../../src/patch/types';
import { V15_VERIFICATION_PATCHES } from '../../../groundtruth/tools/verification-patches';

const REAL = join(import.meta.dirname, '..', '..', '..', 'groundtruth', 'corpus', 'real');

const OP_KEYS = [
  'empty', 'vol', 'osc_saw', 'osc_tri', 'osc_sine', 'osc_pulse', 'osc_noise', 'add', 'mul', 'ctrl',
  'envd', 'enva', 'sv_flt_n', 'onepole_flt', 'dly_cyc', 'dly_pow2_gain', 'cmb_flt_n', 'reverb', 'sh',
  'distortion', 'adsr', 'chordgen', 'chordgen_checks', 'clone', 'clone_transpose', 'clone_reverse',
  'imported', 'loop_gen',
];

/** Deterministic import data (signed bytes). */
const importData = (len: number, seed: number): Int8Array =>
  Int8Array.from({ length: len }, (_, i) => ((i * 37 + seed * 11 + (i >> 3) * 5) & 0xff) - 128);

/** More than 8 external samples (aklang2asm 1.23 `externalSlots` = the script's
 *  count): imports 1–12 with data, op 20 reading slots 1, 9, 10, 11 and 12. */
function imports12(): Patch {
  const p = emptyPatch();
  for (let k = 0; k < 12; k++) p.importedSamples[k]!.data = importData(40 + 173 * k, k);
  const read = [0, 8, 9, 10, 11];
  read.forEach((slot, j) => {
    const ins = p.instruments[j]!;
    ins.name = `read${slot + 1}`; ins.sampleLength = 1500;
    ins.slots = [{ ...emptySlot(), fn: 20, outVar: 1, gain: slot }];
  });
  const mix = p.instruments[5]!;
  mix.name = 'mix'; mix.sampleLength = 2500;
  mix.slots = [
    { ...emptySlot(), fn: 20, outVar: 2, gain: 9 },
    { ...emptySlot(), fn: 20, outVar: 3, gain: 3 },
    { ...emptySlot(), fn: 9, outVar: 1, val1: 2, val2: 3 },
  ];
  return p;
}

/** Only slot 9 holds data (12 lengths, most of them 0). */
function imports9(): Patch {
  const p = emptyPatch();
  p.importedSamples[8]!.data = importData(700, 3);
  const ins = p.instruments[0]!;
  ins.name = 'nine'; ins.sampleLength = 1000;
  ins.slots = [{ ...emptySlot(), fn: 20, outVar: 1, gain: 8 }, { ...emptySlot(), fn: 1, outVar: 1, val1: 1, gainVal: 100 }];
  return p;
}

const bb = (formula: string, outVar = 1, gainVal = 128, gain = 0): Slot =>
  ({ ...emptySlot(), fn: 26, outVar, gain, gainVal, formula });

/** Bytebeat formulas covering every BytebeatExpr path of aklang2asm 1.23: constants
 *  below / from 128, t, unary ops, ?: (labels), const / t / complex (stacked)
 *  operands, shifts by 0 / < 8 / > 8 / >= 16 / a variable amount, div / mod by 0,
 *  a constant and a variable (Div0 labels), && / || with constants and not. */
export const BYTEBEAT_ASM_FORMULAS: readonly string[] = [
  't*(t>>5|t>>8)', 't*(42&t>>10)', 't*((t>>12|t>>8)&63&t>>4)', '(t*5&t>>7)|(t*3&t>>10)',
  't*(t>>11&t>>8&123&t>>3)', '(t>>7|t|t>>6)*10+4*(t&t>>13|t>>6)',
  '5', '200', 't', '-t', '~t', '!t', '-(t>>3)', '!(t&256)*200',
  't+1', 't-300', 't*t', 't&t>>3', 't|1000', 't^0xFF', 't+(t>>2)', '(t>>1)-(t>>3)',
  't<<0', 't>>0', 't<<3', 't>>8', 't>>9', 't<<12', 't>>15', 't<<16', 't>>40', 't<<64', 't<<(t>>12)', 't>>(t&7)', 't>>t',
  't/0', 't%0', 't/7', 't%300', 't/(t>>8)', 't%(t&15)', 't/t',
  't&&0', 't&&5', 't||0', 't||5', 't&&t>>8', '(t>>3)||(t&1)',
  't<1000', 't<=t>>1', 't>2000', 't>=(t<<1)', 't==4096', 't!=t>>1',
  't>2000?t*2:t/2', 't&4096?t*3:t>>1', 't<500?1:t<1000?t:t>>2', '(t&1?t:t>>2)*(t&256?3:5)', '1?t:2',
];

function bytebeatOps(): Patch {
  const p = emptyPatch();
  BYTEBEAT_ASM_FORMULAS.forEach((f, k) => {
    const ins = p.instruments[k >> 4]!;
    ins.name = `ops${(k >> 4) + 1}`; ins.sampleLength = 2000;
    ins.slots.push(bb(f, 1 + (k & 3)));
  });
  return p;
}

/** Gains: 128 (no scaling), every power of two (asr), other constants (muls #) and v1–v4 (masked). */
function bytebeatGain(): Patch {
  const p = emptyPatch();
  const ins = p.instruments[0]!;
  ins.name = 'gains'; ins.sampleLength = 3000;
  ins.slots = [128, 64, 32, 16, 8, 4, 2, 1, 0, 100, 127, 255].map((g, k) => bb('t*(t>>5|t>>8)', 1 + (k & 3), g));
  const v = p.instruments[1]!;
  v.name = 'var gain'; v.sampleLength = 3000;
  v.slots = [
    { ...emptySlot(), fn: 2, outVar: 2, freqVal: 300, gainVal: 128 },
    bb('t*3', 1, 0, 2), bb('t>>2', 3, 50, 3), bb('t&t>>8', 4, 0, 4), bb('t', 1, 0, 1),
  ];
  return p;
}

/** Sample Mixer: 4 tracks with notes on shared rows, a -1 source, latching, a mixer in
 *  instrument 1, two mixers in one instrument next to other word-instance ops, an empty pattern. */
function sampleMixer(): Patch {
  const p = emptyPatch();
  const note = (pat: number, row: number, tr: number, n: number, instrument: number, volume: number): void => {
    p.patterns[pat]!.rows[row]![tr] = { note: n, instrument, volume };
  };
  p.instruments[0]!.name = 'mix in 1'; p.instruments[0]!.sampleLength = 2000;
  p.instruments[0]!.slots = [{ ...emptySlot(), fn: 25, outVar: 1, gainVal: 5 }];
  note(5, 0, 0, 25, 2, 64);
  p.instruments[1]!.name = 'saw'; p.instruments[1]!.sampleLength = 3000;
  p.instruments[1]!.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 1500, gainVal: 100 }];
  p.instruments[2]!.name = 'sine'; p.instruments[2]!.sampleLength = 2000;
  p.instruments[2]!.slots = [{ ...emptySlot(), fn: 4, outVar: 1, freqVal: 700, gainVal: 128 }];
  p.patterns[0]!.speed = 3;
  note(0, 0, 0, 25, 2, 64); note(0, 0, 1, 13, 3, 40); note(0, 0, 3, 36, 1, 64);
  note(0, 4, 0, 20, 0, 32); note(0, 4, 2, 1, 0, 64); note(0, 9, 1, 30, 4, 64); note(0, 15, 3, 7, 2, 0);
  p.patterns[1]!.speed = 31;
  note(1, 2, 2, 24, 3, 50);
  const m = p.instruments[3]!;
  m.name = 'mixers'; m.sampleLength = 20000;
  m.slots = [
    { ...emptySlot(), fn: 2, outVar: 4, freqVal: 50, gainVal: 64 },
    { ...emptySlot(), fn: 25, outVar: 2, gainVal: 0 },
    { ...emptySlot(), fn: 25, outVar: 3, gainVal: 17 },
    { ...emptySlot(), fn: 9, outVar: 1, val1: 2, val2: 3 },
    { ...emptySlot(), fn: 15, outVar: 1, val1: 1, freqVal: 40, val2Value: 30 },
  ];
  const e = p.instruments[4]!;
  e.name = 'empty pattern'; e.sampleLength = 1000;
  e.slots = [{ ...emptySlot(), fn: 25, outVar: 1, gainVal: 9 }];
  return p;
}

/** ADPCM imports (aklang2asm 1.23 `ImportedSampleAdpcm` / `AdpcmCode`, the per-slot
 *  ext-address branch): `lens[k]` samples in slot k, ADPCM where `adpcm[k]`; instrument j
 *  reads `reads[j]` (several reads in one instrument next to other word-instance ops). */
function adpcmPatch(lens: number[], adpcm: boolean[], reads: number[][]): Patch {
  const p = emptyPatch();
  lens.forEach((n, k) => {
    p.importedSamples[k]!.data = importData(n, k + 1);
    p.importedSamples[k]!.adpcm = adpcm[k] ?? false;
  });
  reads.forEach((slots, j) => {
    const ins = p.instruments[j]!;
    ins.name = `adpcm${j + 1}`; ins.sampleLength = 1200;
    ins.slots = slots.map((g, i) => ({ ...emptySlot(), fn: 20, outVar: 1 + (i % 4), gain: g }));
    if (slots.length > 1) {
      ins.slots.push({ ...emptySlot(), fn: 15, outVar: 1, val1: 1, freqVal: 40, val2Value: 30 });
      ins.slots.push({ ...emptySlot(), fn: 9, outVar: 1, val1: 1, val2: 2 });
    }
  });
  return p;
}

/** Empty instruments around readers (aklang2asm `-unz`: an empty instrument has no routine
 *  and length 0, also for the chord checks and the mapped `#length` immediates): 1 empty,
 *  2 clones and chords 1, 3 empty, 4 looped. */
function emptySource(): Patch {
  const p = emptyPatch();
  p.instruments[0]!.name = 'empty src'; p.instruments[0]!.sampleLength = 2000;
  const r = p.instruments[1]!;
  r.name = 'reader'; r.sampleLength = 3000;
  r.slots = [
    { ...emptySlot(), fn: 17, outVar: 1, gain: 0, gainVal: 0, val2Value: 10 },
    { ...emptySlot(), fn: 18, outVar: 2, gain: 0, freq: 4, width: 7, val1: 12, val2Value: 3 },
    { ...emptySlot(), fn: 9, outVar: 1, val1: 1, val2: 2 },
  ];
  p.instruments[2]!.name = 'empty 3'; p.instruments[2]!.sampleLength = 500;
  const l = p.instruments[3]!;
  l.name = 'looped'; l.sampleLength = 4000; l.loopOffset = 1000; l.loopLength = 2000;
  l.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 700, gainVal: 100 }];
  while (l.slots.length < 16) l.slots.push({ ...emptySlot() });
  l.slots[15] = { ...emptySlot(), fn: 22, outVar: 1 };
  return p;
}

/** A patch as AmigaKlang would see it after loading it from a file. */
const loaded = (p: Patch): Patch => parseAkp(serializeAkp(p));

export const AKGEN_CASES: { name: string; patch: () => Patch }[] = [
  ...OP_KEYS.map((k) => ({ name: k, patch: () => loaded(fixture(k)) })),
  ...Object.entries(V15_VERIFICATION_PATCHES).map(([k, f]) => ({ name: `v15-${k}`, patch: () => loaded(f()) })),
  { name: 'imports12', patch: () => loaded(imports12()) },
  { name: 'imports9', patch: () => loaded(imports9()) },
  { name: 'bytebeat_ops', patch: () => loaded(bytebeatOps()) },
  { name: 'bytebeat_gain', patch: () => loaded(bytebeatGain()) },
  { name: 'samplemixer', patch: () => loaded(sampleMixer()) },
  // Delta and ADPCM slots interleaved (odd lengths, an empty flagged slot), two ADPCM reads + filter.
  { name: 'adpcm_mixed', patch: () => loaded(adpcmPatch([300, 1001, 777, 2000, 0, 0], [false, true, false, true, true],
    [[1], [3], [0, 1, 3, 2]])) },
  // ADPCM only: no delta data, so no delta-conversion loop.
  { name: 'adpcm_only', patch: () => loaded(adpcmPatch([0, 0, 4000, 0, 0, 0, 333], [false, false, true, false, false, false, true],
    [[2], [6, 2]])) },
  // 1, 2 and 3 samples; slots 9-12 (12 script lengths).
  { name: 'adpcm_tiny', patch: () => loaded(adpcmPatch([1, 2, 3, 5, 0, 0, 0, 0, 9, 0, 0, 17],
    [true, true, true, false, false, false, false, false, true, false, false, true], [[0, 1, 2, 3], [8], [11]])) },
  // ADPCM data behind 40000 delta bytes: offsets >= 32768 (`move.l a2,a6 / add.l #off,a6`).
  { name: 'adpcm_far', patch: () => loaded(adpcmPatch([40000, 3000, 0, 0, 0, 0, 0, 0, 0, 1200], [false, true, false, false, false, false, false, false, false, true],
    [[1], [9], [0]])) },
  { name: 'unz_empty_source', patch: () => loaded(emptySource()) },
  { name: 'real_ext_patch', patch: () => parseAkp(new Uint8Array(readFileSync(join(REAL, 'ext_patch.akp')))) },
];
