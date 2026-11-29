// JS DSP render engine — bit-exact against the AmigaKlang V1.5 renderer
// (AmigaKlang.Core `Renderer.RenderAll` / `generate`, `Dsp.Reset`).
//
// V1.5 renders the WHOLE patch in instrument order 0..30:
//   - the noise LFSR (g_x1/g_x2/g_x3) is seeded ONCE per pass and runs on from
//     instrument to instrument;
//   - per instrument `Dsp.Reset()` clears oscillator / S&H / filter / ADSR /
//     delay-line / clone state and `variable[]` is zeroed — but the delay and
//     comb WRITE POSITIONS (`dci[]`, `cfi[]`) are NOT reset: they carry over;
//   - every slot with a function runs, also when its output variable is 0
//     (it then writes the scratch `variable[0]`);
//   - the tick loop is `smp < samplelength` (exclusive), each tick stores
//     `(byte)(variable[1] >> 8)`; there is no zeroing of bytes 0/1;
//   - loop_gen runs after the instrument (funklang's in-memory slot list keeps
//     it last; on disk it is always slot 16, see src/fileio/disk-slots.ts);
//   - clone / chordgen read the bytes of an instrument rendered EARLIER in the
//     pass; a clone of the instrument itself reads the samples already written
//     this pass (feedback); a LATER source reads silence (a fresh renderer's
//     zeroed buffer);
//   - the Sample Mixer (25) plays the bytes of EARLIER instruments only; its
//     pattern (gainval % 16) names them.
//
// `renderPatch` implements that pass with a per-instrument cache: an instrument
// is re-rendered only when its own content, the results it reads, or the part
// of the carried state it touches changed.

import type { Patch, Instrument } from '../patch/types';
import { OPS, OPS_WIDE } from './ops/index';
import { newOpState, cmbRowsFor, N_CMB_ROWS, N_DLY_ROWS } from './state';
import { applyLoopGen, applyLoopGenWide, shouldRunLoopGen } from './ops/loop_gen';
import type { RenderResult, OpFn } from './types';
import { tryParseBytebeat, compileBytebeat } from './bytebeat';
import { mixerPattern } from './sequencer';
import { importPlaybackData, importWideData } from './adpcm';

const NOISE_SEED: readonly [number, number, number] = [0x67452301 | 0, 0xefcdab89 | 0, 0];

/** State that V1.5 carries from one instrument to the next. */
interface Carried {
  noise: [number, number, number];
  dci: Int16Array; // dly_cyc write positions, per slot
  cfi: Int16Array; // cmb_flt_n / reverb write positions, per comb row
}

const seedCarried = (): Carried => ({
  noise: [NOISE_SEED[0], NOISE_SEED[1], NOISE_SEED[2]],
  dci: new Int16Array(N_DLY_ROWS),
  cfi: new Int16Array(N_CMB_ROWS),
});

/** Which carried entries an instrument reads/writes (derived from its slots). */
interface Touch { noise: boolean; dci: number[]; cfi: number[] }

function touchOf(ins: Instrument): Touch {
  const t: Touch = { noise: false, dci: [], cfi: [] };
  ins.slots.forEach((s, j) => {
    if (j >= 16) return;
    if (s.fn === 6) t.noise = true;
    else if (s.fn === 11) t.dci.push(j);
    else if (s.fn === 12 || s.fn === 13) t.cfi.push(...cmbRowsFor(s.fn, j));
  });
  return t;
}

interface CacheEntry {
  key: string;
  result: RenderResult;
  /** Values of the touched carried entries after this instrument. */
  outNoise: [number, number, number] | null;
  outDci: number[];
  outCfi: number[];
}

/** Opaque per-patch render cache (one per loaded patch in the UI). */
export interface RenderCache { entries: Map<number, CacheEntry> }

export function createRenderCache(): RenderCache {
  return { entries: new Map() };
}

let nextId = 1;
const ids = new WeakMap<object, number>();
const idOf = (o: object): number => {
  let v = ids.get(o);
  if (v === undefined) { v = nextId++; ids.set(o, v); }
  return v;
};

function cacheKey(patch: Patch, idx: number, ins: Instrument, touch: Touch, carried: Carried,
  results: ReadonlyArray<RenderResult | null>): string {
  const deps: number[] = [];
  const imports: number[] = [];
  const mix: unknown[] = [];
  for (const s of ins.slots) {
    if (s.fn === 25) {
      // The mixer reads its pattern and the results of the earlier instruments it names.
      const pattern = patch.patterns[mixerPattern(s.gainVal)];
      mix.push(pattern ?? null);
      const named = new Set<number>();
      for (const row of pattern?.rows ?? []) for (const c of row) if (c.instrument > 0) named.add(c.instrument - 1);
      for (const src of [...named].sort((a, b) => a - b)) {
        if (src >= idx) continue;
        const r = results[src];
        mix.push(src, r ? idOf(r) : 0, patch.instruments[src]?.sampleLength ?? 0);
      }
    }
    if (s.fn === 17 || s.fn === 18) {
      const src = s.gain;
      const r = src < idx ? results[src] : null;
      deps.push(src, r ? idOf(r) : 0, patch.instruments[src]?.sampleLength ?? 0);
    } else if (s.fn === 20) {
      const imp = patch.importedSamples[s.gain];
      const d = imp?.data;
      imports.push(s.gain, d ? idOf(d) : 0, d?.length ?? 0, imp?.adpcm ? 1 : 0);
    }
  }
  const carriedIn = [
    touch.noise ? carried.noise.join(',') : '',
    touch.dci.map((r) => carried.dci[r]).join(','),
    touch.cfi.map((r) => carried.cfi[r]).join(','),
  ].join('|');
  return JSON.stringify([ins.sampleLength, ins.loopOffset, ins.loopLength, ins.slots, deps, imports, mix, carriedIn]);
}

function renderOne(patch: Patch, idx: number, ins: Instrument, carried: Carried,
  results: ReadonlyArray<RenderResult | null>, wide = false): RenderResult {
  const total = Math.max(0, ins.sampleLength);
  const sample = new Int16Array(total);
  const slotTaps = ins.slots.map(() => new Int16Array(total));
  const state = newOpState();
  state.sampleLength = ins.sampleLength;
  // An ADPCM slot plays its decoded data, like V1.5 (the patch keeps the 8-bit original).
  state.importedSamples = patch.importedSamples.map((imp) => {
    const data = importPlaybackData(imp);
    if (!data) return undefined;
    const w = wide ? importWideData(imp) : undefined;
    return w ? { data, wide: w } : { data };
  });
  // Carried state lives in the shared arrays / scalars for the duration of the
  // instrument; the caller copies them back out.
  state.noise_x1 = carried.noise[0];
  state.noise_x2 = carried.noise[1];
  state.noise_x3 = carried.noise[2];
  state.dly_cyc_i = carried.dci;
  state.cmb_flt_n_i = carried.cfi;

  // The 8-bit sample being filled. A clone / chordgen of THIS instrument reads it
  // (V1.5 writes `sample[i][j]` tick by tick, so a self-clone hears the samples
  // already rendered — feedback); later instruments read silence.
  const bytes = new Int8Array(total);
  for (const s of ins.slots) {
    if (s.fn !== 17 && s.fn !== 18) continue;
    const src = s.gain;
    if (state.cloneBuffers.has(src)) continue;
    if (src === idx) { state.cloneBuffers.set(src, bytes); continue; }
    const prev = src >= 0 && src < idx ? results[src] : null;
    state.cloneBuffers.set(src, prev ? prev.bytes
      : new Int8Array(Math.max(0, patch.instruments[src]?.sampleLength ?? 0)));
  }
  // RenderWide: the same sources as 16-bit samples (`sample16`); a self-clone reads
  // the samples written so far, a later source reads zeros.
  if (wide) {
    for (const s of ins.slots) {
      if (s.fn !== 17 && s.fn !== 18) continue;
      const src = s.gain;
      if (state.cloneWide.has(src)) continue;
      if (src === idx) { state.cloneWide.set(src, sample); continue; }
      const prev = src >= 0 && src < idx ? results[src] : null;
      state.cloneWide.set(src, prev ? prev.sample
        : new Int16Array(Math.max(0, patch.instruments[src]?.sampleLength ?? 0)));
    }
  }

  // Sample Mixer: the patterns and the 8-bit results of the earlier instruments.
  if (ins.slots.some((s) => s.fn === 25)) {
    state.patterns = patch.patterns;
    state.instrIdx = idx;
    state.mixSources = Array.from({ length: idx }, (_, k) => results[k]?.bytes ?? null);
    if (wide) state.mixSourcesWide = Array.from({ length: idx }, (_, k) => results[k]?.sample ?? null);
  }

  // V1.5 `PrepareFormulas`: parse each bytebeat slot's formula once.
  state.bytebeat = ins.slots.map((s) => {
    if (s.fn !== 26) return null;
    const r = tryParseBytebeat(s.formula);
    return r.ok ? compileBytebeat(r.node) : null;
  });

  const variables = new Int16Array(5);
  const aFns: OpFn[] = [];
  const aSlots: Instrument['slots'] = [];
  const aJ: number[] = [];
  const aOut: number[] = [];
  const aTap: Int16Array[] = [];
  for (let j = 0; j < ins.slots.length && j < 16; j++) {
    const s = ins.slots[j]!;
    if (s.fn === 0 || s.fn === 22) continue;
    const fn = (wide ? OPS_WIDE : OPS)[s.fn];
    if (!fn) continue;
    aFns.push(fn);
    aSlots.push(s);
    aJ.push(j);
    aOut.push(s.outVar >= 0 && s.outVar <= 4 ? s.outVar : 0);
    aTap.push(slotTaps[j]!);
  }
  const n = aFns.length;
  for (let t = 0; t < total; t++) {
    for (let k = 0; k < n; k++) {
      const out = (aFns[k]!(state, aJ[k]!, variables, aSlots[k]!, t) << 16) >> 16;
      variables[aOut[k]!] = out;
      aTap[k]![t] = out;
    }
    const v1 = variables[1]!;
    sample[t] = v1;
    bytes[t] = v1 >> 8;
  }
  carried.noise[0] = state.noise_x1;
  carried.noise[1] = state.noise_x2;
  carried.noise[2] = state.noise_x3;
  if (shouldRunLoopGen(ins.slots)) {
    applyLoopGen(bytes, ins.loopOffset, ins.loopLength);
    if (wide) applyLoopGenWide(sample, ins.loopOffset, ins.loopLength);
  }
  return { sample, slotTaps, bytes };
}

/**
 * Render instruments 0..upTo in order, exactly like V1.5 `Renderer.RenderAll`.
 * Empty instruments (sampleLength <= 0) yield `null`.
 */
export function renderPatch(patch: Patch, upTo = 30, cache: RenderCache = createRenderCache()): (RenderResult | null)[] {
  const carried = seedCarried();
  const results: (RenderResult | null)[] = [];
  const last = Math.min(upTo, patch.instruments.length - 1, 30);
  for (let i = 0; i <= last; i++) {
    const ins = patch.instruments[i];
    if (!ins || ins.sampleLength <= 0) { results.push(null); cache.entries.delete(i); continue; }
    const touch = touchOf(ins);
    const key = cacheKey(patch, i, ins, touch, carried, results);
    const hit = cache.entries.get(i);
    if (hit && hit.key === key) {
      if (hit.outNoise) carried.noise = [...hit.outNoise];
      touch.dci.forEach((r, k) => { carried.dci[r] = hit.outDci[k]!; });
      touch.cfi.forEach((r, k) => { carried.cfi[r] = hit.outCfi[k]!; });
      results.push(hit.result);
      continue;
    }
    const result = renderOne(patch, i, ins, carried, results);
    cache.entries.set(i, {
      key, result,
      outNoise: touch.noise ? [...carried.noise] : null,
      outDci: touch.dci.map((r) => carried.dci[r]!),
      outCfi: touch.cfi.map((r) => carried.cfi[r]!),
    });
    results.push(result);
  }
  return results;
}

/**
 * V1.5 `Renderer.RenderWide`: the whole patch rendered once more at 16 bit — per
 * instrument `variable[1]` per sample, then the 16-bit loop crossfade — with clone,
 * chordgen and the Sample Mixer reading the other instruments' 16-bit samples and an
 * ADPCM import playing its 16-bit decode. What the XM export writes. 31 arrays of
 * sampleLength samples (empty for an empty instrument); uncached.
 */
export function renderPatchWide(patch: Patch): Int16Array[] {
  const carried = seedCarried();
  const results: (RenderResult | null)[] = [];
  for (let i = 0; i < 31; i++) {
    const ins = patch.instruments[i];
    results.push(!ins || ins.sampleLength <= 0 ? null : renderOne(patch, i, ins, carried, results, true));
  }
  return results.map((r) => r?.sample ?? new Int16Array(0));
}

const EMPTY: RenderResult = { sample: new Int16Array(0), slotTaps: [], bytes: new Int8Array(0) };

/** One instrument's render within the V1.5 whole-patch pass (0..idx). */
export function renderInstrument(patch: Patch, idx: number, cache?: RenderCache): RenderResult {
  if (!patch.instruments[idx]) throw new RangeError(`instrument ${idx} does not exist`);
  return renderPatch(patch, idx, cache)[idx] ?? EMPTY;
}
