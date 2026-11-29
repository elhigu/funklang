// DSP engine types. See funklang/docs/dsp-reference.md for the ground-truth
// semantics this engine reproduces bit-exact against AmigaKlang V1.5.

import type { Slot, Pattern } from '../patch/types';

export interface RenderResult {
  /** v1 per tick (full 16 bit), length = sampleLength. */
  sample: Int16Array;
  /** One Int16Array per slot, same length as sample; the output written by each slot per tick. */
  slotTaps: Int16Array[];
  /**
   * 8-bit Amiga sample bytes (v1 >> 8). When the
   * instrument has op22 in slot[15] the bytes also reflect the loop-
   * generator crossfade applied to the tail. This is what clone (op 17)
   * and chordgen (op 18) read when this instrument is a source.
   * Length matches `sample.length`.
   */
  bytes: Int8Array;
}

export interface OpState {
  // per-op state arrays — extend as ops are added.
  // Sized N_SLOTS_MAX; ops keyed by either slot index (j) or slot.instance.
  counter_saw: Int16Array;
  counter_tri: Int16Array;
  counter_sine: Int16Array;
  counter_pulse: Int16Array;
  counter_sh: Int16Array;
  buffer_sh: Int16Array;

  // osc_noise has process-global state in C (static int inside the function).
  // In JS we keep it on the per-render OpState so single-instrument renders
  // start from the canonical initial constants — same as a fresh process.
  noise_x1: number;
  noise_x2: number;
  noise_x3: number;

  // adsr: per-slot envelope segment / accumulator / sustain counter.
  // ADSR_Mode is short[] in C; ADSR_Value and ADSR_SustainCounter are int[].
  ADSR_Mode: Int16Array;
  ADSR_Value: Int32Array;
  ADSR_SustainCounter: Int32Array;

  // sv_flt_n / onepole_flt scratch: 4 shorts per instance (lpf, hpf, bpf, pole).
  // Indexed as filterBuffer[(instance << 2) + k] with k ∈ {0..3}.
  filterBuffer: Int16Array;

  // cmb_flt_n / dly_cyc / reverb delay lines (24 channels × 2048 shorts).
  // Indexed as buffern[instance * 2048 + i]. We use a single flat Int16Array
  // to mirror C's `short buffern[24][2048]` row-major layout.
  // - cmb_flt_n uses rows 0..15 (instance == slot j)
  // - dly_cyc   uses rows 0..15 (instance == slot j)
  // - reverb internally calls cmb_flt_n with instances 16..23 (shares
  //   `buffern` AND the same cmb_flt_n_i[] index array)
  buffern: Int16Array;
  // dly_cyc delay lines (V1.5 `buffercyc[16, 2048]`), separate from buffern.
  buffercyc: Int16Array;
  // Comb / reverb write positions (V1.5 `cfi[144]`) — NOT reset per
  // instrument; the engine carries them across the whole-patch pass.
  cmb_flt_n_i: Int16Array;
  // dly_cyc write positions (V1.5 `dci[16]`) — carried like cfi.
  dly_cyc_i: Int16Array;

  // adsr needs the enclosing instrument's sampleLength for its sustain-
  // segment comparison. Engine sets this before the per-tick loop.
  sampleLength: number;

  // Pre-rendered source-instrument sample BYTES (8-bit Amiga truncation
  // of v1, after the post-render two-zero patch). Used by clone (op 17)
  // and chordgen (op 18). Keyed by source instrument index. Populated by
  // the engine BEFORE the per-tick loop runs, by recursively rendering
  // each referenced source instrument (Option A in the porting plan).
  cloneBuffers: Map<number, Int8Array>;

  // clone (op 17): per-slot 16.16 playback position, reset per instrument.
  clonepos: Float64Array;

  // bytebeat (op 26): each slot's parsed formula (V1.5 `PrepareFormulas`), null
  // when the slot is no bytebeat or its formula does not parse (silent).
  bytebeat: Array<((t: number) => number) | null>;

  // samplemixer (op 25): the patch's patterns, this instrument's index, the 8-bit
  // results of the instruments rendered before it (index → bytes, length =
  // sampleLength; null when empty), and the per-slot × 4-track mixer state
  // (V1.5 `Dsp.mixsrc/mixpos/mixstep/mixvol/mixlast`, reset per instrument).
  patterns: ReadonlyArray<Pattern>;
  instrIdx: number;
  mixSources: ReadonlyArray<Int8Array | null>;
  mixer: { src: Int32Array; pos: Float64Array; step: Int32Array; vol: Int32Array; last: Int32Array };

  // Imported-sample playback data, indexed 0..11: the 8-bit import, or its
  // ADPCM round trip for an ADPCM slot (adpcm.ts `importPlaybackData`). The
  // engine fills it before the per-tick loop so imported_sample (op 20) can
  // read without needing access to the full Patch object.
  importedSamples: ReadonlyArray<{ data: Int8Array; wide?: Int16Array } | undefined>;

  // V1.5 `RenderWide` only (the `OPS_WIDE` ops): the 16-bit samples of the source
  // instruments clone / chordgen read (keyed by source index; a self-clone gets the
  // array being filled), and of the instruments the Sample Mixer plays.
  cloneWide: Map<number, Int16Array>;
  mixSourcesWide: ReadonlyArray<Int16Array | null>;
}

export type OpFn = (
  state: OpState,
  slotIdx: number,            // j — slot index within the instrument
  variables: Int16Array,       // [0]=unused, [1..4]=v1..v4
  slot: Slot,                  // raw slot fields
  tickIdx: number,             // current sample tick t (== `smp` in C)
) => number;                   // returns the Int16 output value (engine clamps)
