// Op-code → implementation map.
//
// The authority for every op is AmigaKlang V1.5 (AmigaKlang.Core Dsp.cs /
// Renderer.cs), verified bit-exact by tests/dsp (tools/refrender-v15). Comments
// citing synthnodes.h / refrender.c are historical V1.00 provenance.
// See funklang/docs/dsp-reference.md §4 for the canonical op table.

import type { OpFn } from '../types';
import { op_vol } from './vol';
import { op_osc_saw } from './osc_saw';
import { op_osc_tri } from './osc_tri';
import { op_osc_sine } from './osc_sine';
import { op_osc_pulse } from './osc_pulse';
import { op_osc_noise } from './osc_noise';
import { op_enva } from './enva';
import { op_envd } from './envd';
import { op_add } from './add';
import { op_mul } from './mul';
import { op_cmb_flt_n } from './cmb_flt_n';
import { op_ctrl } from './ctrl';
import { op_sv_flt_n } from './sv_flt_n';
import { op_distortion } from './distortion';
import { op_sh } from './sh';
import { op_onepole_flt } from './onepole_flt';
import { op_adsr } from './adsr';
import { op_dly_cyc } from './dly_cyc';
import { op_reverb } from './reverb';
import { op_chordgen, op_chordgen_wide } from './chordgen';
import { op_clone, op_clone_wide } from './clone';
import { op_imported_sample, op_imported_sample_wide } from './imported_sample';
import { op_bytebeat } from './bytebeat';
import { op_samplemixer, op_samplemixer_wide } from './samplemixer';

export const OPS: Record<number, OpFn> = {
  1: op_vol,
  2: op_osc_saw,
  3: op_osc_tri,
  4: op_osc_sine,
  5: op_osc_pulse,
  6: op_osc_noise,
  7: op_enva,
  8: op_envd,
  9: op_add,
  10: op_mul,
  11: op_dly_cyc,
  12: op_cmb_flt_n,
  13: op_reverb,
  14: op_ctrl,
  15: op_sv_flt_n,
  16: op_distortion,
  17: op_clone,
  18: op_chordgen,
  19: op_sh,
  20: op_imported_sample,
  21: op_onepole_flt,
  // Code 22 (loop_gen) intentionally has NO per-tick op. It is a post-render
  // side-effect: when slot[15] of an instrument has fn==22, the engine runs
  // applyLoopGen() over the instrument's 8-bit byte buffer after all v1
  // values have been written (mirrors main-binary.c lines 83-86 / Form1.cs
  // lines 1471-1474). See src/dsp/ops/loop_gen.ts and the engine's post-
  // render block in renderInstrument().
  23: op_adsr,
  // Code 24 (vocoder) is intentionally a no-op: declared in Form1.cs but
  // has no implementation in synthnodes.h. refrender.c case 24 returns 0.
  // We register it explicitly so the engine doesn't drop the slot's tap.
  24: () => 0,
  25: op_samplemixer,
  26: op_bytebeat,
};

/**
 * V1.5 `Renderer.RenderWide` (`sample16 != null`): the ops that read other
 * instruments or imports take their 16-bit paths; everything else is the same.
 */
export const OPS_WIDE: Record<number, OpFn> = {
  ...OPS,
  17: op_clone_wide,
  18: op_chordgen_wide,
  20: op_imported_sample_wide,
  25: op_samplemixer_wide,
};
