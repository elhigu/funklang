// The frozen akgen cases: every per-op fixture, the aklang2asm 1.23 deltas, the
// V1.5 verification patches and one real patch. Shared by freeze.ts and the test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './check';
import { parseAkp, serializeAkp } from '../../../src/fileio/akp';
import { emptyPatch, emptySlot } from '../../../src/patch/types';
import type { Patch } from '../../../src/patch/types';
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

/** A patch as AmigaKlang would see it after loading it from a file. */
const loaded = (p: Patch): Patch => parseAkp(serializeAkp(p));

export const AKGEN_CASES: { name: string; patch: () => Patch }[] = [
  ...OP_KEYS.map((k) => ({ name: k, patch: () => loaded(fixture(k)) })),
  ...Object.entries(V15_VERIFICATION_PATCHES).map(([k, f]) => ({ name: `v15-${k}`, patch: () => loaded(f()) })),
  { name: 'imports12', patch: () => loaded(imports12()) },
  { name: 'imports9', patch: () => loaded(imports9()) },
  { name: 'real_ext_patch', patch: () => parseAkp(new Uint8Array(readFileSync(join(REAL, 'ext_patch.akp')))) },
];
