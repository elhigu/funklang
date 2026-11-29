// Per-instrument DSP state (V1.5 `Dsp` fields; `Dsp.Reset()` per instrument).
//
// The C synth uses size-16 arrays indexed by slot index (or by `instance`
// for reverb's internal channels). We allocate N_SLOTS_MAX entries — the
// file format allows up to 20 slots — to be safe.

import type { OpState } from './types';
import { N_SLOTS_MAX } from '../patch/types';

/** Comb rows: 16 per-slot cmb_flt_n rows + reverb banks (V1.5 `buffern[144]`). */
export const N_CMB_ROWS = 144;
/** dly_cyc lines, one per slot (V1.5 `buffercyc[16]`). */
export const N_DLY_ROWS = 16;

/** Reverb delays of its 8 parallel comb filters. */
export const REVERB_DELAYS = [557, 593, 641, 677, 709, 743, 787, 809] as const;

/** First comb row of the reverb in slot `j` (V1.5 `Dsp.reverb`: 16 + instance*8). */
export const reverbBase = (j: number): number => 16 + j * 8;

/** Comb rows (cfi entries) an op in slot `j` writes: cmb_flt_n → [j], reverb → its 8-row bank. */
export function cmbRowsFor(fn: number, j: number): number[] {
  if (fn === 12) return [j];
  if (fn === 13) { const b = reverbBase(j); return [b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6, b + 7]; }
  return [];
}

export function newOpState(): OpState {
  return {
    counter_saw: new Int16Array(N_SLOTS_MAX),
    counter_tri: new Int16Array(N_SLOTS_MAX),
    counter_sine: new Int16Array(N_SLOTS_MAX),
    counter_pulse: new Int16Array(N_SLOTS_MAX),
    counter_sh: new Int16Array(N_SLOTS_MAX),
    buffer_sh: new Int16Array(N_SLOTS_MAX),
    // osc_noise LFSR seeds — verbatim from synthnodes.h line 79.
    noise_x1: 0x67452301 | 0,
    noise_x2: 0xefcdab89 | 0,
    noise_x3: 0,
    // adsr: per-slot envelope state — clr_buf zeros these per-instrument.
    ADSR_Mode: new Int16Array(N_SLOTS_MAX),
    ADSR_Value: new Int32Array(N_SLOTS_MAX),
    ADSR_SustainCounter: new Int32Array(N_SLOTS_MAX),
    // filterBuffer: 4 shorts per slot (lpf, hpf, bpf, pole) — zeroed by clr_buf.
    filterBuffer: new Int16Array(N_SLOTS_MAX * 4),
    // comb rows for cmb_flt_n / reverb (V1.5 `buffern[144, 2048]`) and the
    // separate dly_cyc lines (`buffercyc[16, 2048]`); both cleared per instrument.
    buffern: new Int16Array(N_CMB_ROWS * 2048),
    buffercyc: new Int16Array(N_DLY_ROWS * 2048),
    // Write positions `cfi[144]` / `dci[16]` — NOT reset per instrument in V1.5;
    // the engine swaps in the arrays it carries across the whole-patch pass.
    cmb_flt_n_i: new Int16Array(N_CMB_ROWS),
    dly_cyc_i: new Int16Array(N_DLY_ROWS),
    // Engine fills this in per render so adsr can compute sustainTicks.
    sampleLength: 0,
    // Engine populates BEFORE per-tick loop with pre-rendered source bytes
    // for any instrument referenced by clone (17) / chordgen (18) slots.
    cloneBuffers: new Map<number, Int8Array>(),
    // clone: per-slot 16.16 playback position (V1.5 `Dsp.clonepos`, long[16]).
    clonepos: new Float64Array(N_SLOTS_MAX),
    // samplemixer: filled in by the engine (patterns / instrument / sources);
    // V1.5 `Dsp.ResetMixer` — every track starts stopped (src −1).
    patterns: [],
    instrIdx: 0,
    mixSources: [],
    mixer: {
      src: new Int32Array(N_SLOTS_MAX * 4).fill(-1),
      pos: new Float64Array(N_SLOTS_MAX * 4),
      step: new Int32Array(N_SLOTS_MAX * 4),
      vol: new Int32Array(N_SLOTS_MAX * 4),
      last: new Int32Array(N_SLOTS_MAX * 4),
    },
    // Engine fills in each bytebeat slot's compiled formula.
    bytebeat: [],
    // Engine fills with reference to patch.importedSamples for op 20.
    importedSamples: [],
    // RenderWide: the engine fills the 16-bit sources.
    cloneWide: new Map<number, Int16Array>(),
    mixSourcesWide: [],
  };
}
