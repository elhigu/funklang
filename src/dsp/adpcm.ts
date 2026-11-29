// 4-bit ADPCM (Yamaha style) — a port of AmigaKlang V1.5 `AmigaKlang.Core/Adpcm.cs`.
//
// An import slot flagged ADPCM is stored in the exe as (n + 1) / 2 bytes, two
// nibbles per byte, high nibble first. V1.5 plays the DECODED data: the renderer
// encodes the 8-bit original and decodes it again (`Renderer.PrepareImports`),
// the 8-bit path using `Decode` (decoder value >> 8) and the 16-bit path
// `DecodeWide` (the decoder value itself). aklang2asm 1.23's `AK_AdpcmNext` is the
// same decoder on the Amiga.
//
// The encoder picks each nibble by squared error against the 8-bit sample (as a
// 16-bit value `s << 8 | 0x80`), looking two samples ahead; the pruning order of
// the original (a nibble is only looked ahead when its own error already beats
// the best total) is kept, since it decides ties.

/** V1.5 `Adpcm.Steps`: the step multiplier (/64) per nibble magnitude 0..7. */
export const ADPCM_STEPS: readonly number[] = [57, 57, 57, 57, 77, 102, 128, 153];
export const ADPCM_STEP_MIN = 127;
export const ADPCM_STEP_MAX = 24576;

/** V1.5 `Adpcm.PackedLength`: bytes an ADPCM slot of `length` samples takes. */
export const adpcmPackedLength = (length: number): number => Math.trunc((length + 1) / 2);

const STEPS = Int32Array.from(ADPCM_STEPS);

// `State.Next` split in two so the hot loops avoid allocating a state object.
const nextValue = (value: number, step: number, nibble: number): number => {
  const d = ((2 * (nibble & 7) + 1) * step) >> 3;
  const v = (nibble & 8) !== 0 ? value - d : value + d;
  return v < -32768 ? -32768 : v > 32767 ? 32767 : v;
};
const nextStep = (step: number, nibble: number): number => {
  const s = (step * STEPS[nibble & 7]!) >> 6;
  return s < ADPCM_STEP_MIN ? ADPCM_STEP_MIN : s > ADPCM_STEP_MAX ? ADPCM_STEP_MAX : s;
};

/** V1.5 `Adpcm.Encode(data, length)`. */
export function adpcmEncode(data: Int8Array, length: number = data.length): Uint8Array {
  const out = new Uint8Array(adpcmPackedLength(length));
  // Target per sample: ((sbyte)data[i] << 8) + 128.
  const target = new Int32Array(length);
  for (let i = 0; i < length; i++) target[i] = (data[i]! << 8) + 128;

  // Cost(i, state, 1): the best single-step error at i (0 past the end).
  const cost1 = (i: number, value: number, step: number): number => {
    if (i >= length) return 0;
    const t = target[i]!;
    let best = Infinity;
    for (let j = 0; j < 16; j++) {
      const e = t - nextValue(value, step, j);
      const ee = e * e;
      if (ee < best) best = ee;
    }
    return best;
  };
  // Cost(i, state, 2).
  const cost2 = (i: number, value: number, step: number): number => {
    if (i >= length) return 0;
    const t = target[i]!;
    let best = Infinity;
    for (let j = 0; j < 16; j++) {
      const v = nextValue(value, step, j);
      const e0 = t - v;
      let e = e0 * e0;
      if (e < best) {
        e += cost1(i + 1, v, nextStep(step, j));
        if (e < best) best = e;
      }
    }
    return best;
  };

  let value = 0;
  let step = ADPCM_STEP_MIN;
  for (let i = 0; i < length; i++) {
    const t = target[i]!;
    let nib = 0;
    let best = Infinity;
    let bestValue = value;
    let bestStep = step;
    for (let j = 0; j < 16; j++) {
      const v = nextValue(value, step, j);
      const s = nextStep(step, j);
      const e0 = t - v;
      let e = e0 * e0;
      if (e < best) {
        e += cost2(i + 1, v, s);
        if (e < best) { best = e; nib = j; bestValue = v; bestStep = s; }
      }
    }
    value = bestValue;
    step = bestStep;
    out[i >> 1]! |= (i & 1) === 0 ? nib << 4 : nib;
  }
  return out;
}

function decodeInto(packed: Uint8Array, length: number, put: (i: number, value: number) => void): void {
  let value = 0;
  let step = ADPCM_STEP_MIN;
  for (let i = 0; i < length; i++) {
    const b = packed[i >> 1] ?? 0;
    const nib = (i & 1) === 0 ? b >> 4 : b & 0xf;
    value = nextValue(value, step, nib);
    step = nextStep(step, nib);
    put(i, value);
  }
}

/** V1.5 `Adpcm.DecodeWide`: the 16-bit decoder values. */
export function adpcmDecodeWide(packed: Uint8Array, length: number): Int16Array {
  const out = new Int16Array(length);
  decodeInto(packed, length, (i, v) => { out[i] = v; });
  return out;
}

/** V1.5 `Adpcm.Decode`: the 8-bit samples (`value >> 8`) the renderer plays. */
export function adpcmDecode(packed: Uint8Array, length: number): Int8Array {
  const out = new Int8Array(length);
  decodeInto(packed, length, (i, v) => { out[i] = v >> 8; });
  return out;
}

/** What V1.5 plays for an ADPCM import: `Decode(Encode(data))`. */
export function adpcmRoundTrip(data: Int8Array): Int8Array {
  return adpcmDecode(adpcmEncode(data), data.length);
}

const playback = new WeakMap<Int8Array, Int8Array>();

/**
 * The bytes op 20 reads for an import slot (V1.5 `Renderer.PrepareImports` /
 * `ImportData`): the 8-bit data itself, or — for a slot flagged ADPCM that holds
 * data (`Patch.UsesAdpcm`) — its ADPCM round trip, memoised per data array.
 */
export function importPlaybackData(imp: { data: Int8Array; adpcm: boolean } | undefined): Int8Array | undefined {
  if (!imp) return undefined;
  if (!imp.adpcm || imp.data.length === 0) return imp.data;
  let d = playback.get(imp.data);
  if (!d) { d = adpcmRoundTrip(imp.data); playback.set(imp.data, d); }
  return d;
}

const playbackWide = new WeakMap<Int8Array, Int16Array>();

/**
 * The 16-bit values op 20 reads in V1.5's wide render (`Renderer.ImportValue` with
 * `sample16`): `DecodeWide(Encode(data))` for an ADPCM slot that holds data, else
 * undefined (a plain import reads `data << 8` in both renders). Memoised per data array.
 */
export function importWideData(imp: { data: Int8Array; adpcm: boolean } | undefined): Int16Array | undefined {
  if (!imp || !imp.adpcm || imp.data.length === 0) return undefined;
  let d = playbackWide.get(imp.data);
  if (!d) { d = adpcmDecodeWide(adpcmEncode(imp.data), imp.data.length); playbackWide.set(imp.data, d); }
  return d;
}
