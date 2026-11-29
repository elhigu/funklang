// The frozen akgen cases: every per-op fixture, the aklang2asm 1.23 deltas, the
// V1.5 verification patches and one real patch. Shared by freeze.ts and the test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './check';
import { parseAkp, serializeAkp } from '../../../src/fileio/akp';
import type { Patch } from '../../../src/patch/types';
import { V15_VERIFICATION_PATCHES } from '../../../groundtruth/tools/verification-patches';

const REAL = join(import.meta.dirname, '..', '..', '..', 'groundtruth', 'corpus', 'real');

const OP_KEYS = [
  'empty', 'vol', 'osc_saw', 'osc_tri', 'osc_sine', 'osc_pulse', 'osc_noise', 'add', 'mul', 'ctrl',
  'envd', 'enva', 'sv_flt_n', 'onepole_flt', 'dly_cyc', 'dly_pow2_gain', 'cmb_flt_n', 'reverb', 'sh',
  'distortion', 'adsr', 'chordgen', 'chordgen_checks', 'clone', 'clone_transpose', 'clone_reverse',
  'imported', 'loop_gen',
];

/** A patch as AmigaKlang would see it after loading it from a file. */
const loaded = (p: Patch): Patch => parseAkp(serializeAkp(p));

export const AKGEN_CASES: { name: string; patch: () => Patch }[] = [
  ...OP_KEYS.map((k) => ({ name: k, patch: () => loaded(fixture(k)) })),
  ...Object.entries(V15_VERIFICATION_PATCHES).map(([k, f]) => ({ name: `v15-${k}`, patch: () => loaded(f()) })),
  { name: 'real_ext_patch', patch: () => parseAkp(new Uint8Array(readFileSync(join(REAL, 'ext_patch.akp')))) },
];
