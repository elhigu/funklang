// The sample library's import pipeline (pure; the SAMPLES popup drives it):
//
//   file ─► decode ─► channel (left / right / mixed) ─► resample to the target
//   rate ─► 8-bit (V1.5 `Wav.To8Bit`) ─► trim (clamped) ─► an import slot
//
// - WAV is parsed here, following AmigaKlang V1.5 `Wav.Read` (PCM 8/16/24/32,
//   float 32/64, WAVE_FORMAT_EXTENSIBLE, odd-size chunks), so it keeps the file's
//   own rate and is not resampled by the browser. At the source rate, "mixed" is
//   byte-identical to V1.5's import of that WAV.
// - RAW is V1.5's: the bytes are 8-bit signed samples, taken as-is (at the C-3
//   rate, so the default rate stores them unchanged).
// - Anything else (MP3, OGG, FLAC, M4A …) goes through the browser's
//   `decodeAudioData`; a file it cannot decode is taken as RAW when it fits in
//   65535 bytes (V1.5 treats every non-WAV file as raw).
// - The resampler is a windowed-sinc (Blackman, 16 zero crossings per side,
//   cutoff 0.9 × the lower Nyquist), so lowering the rate is band-limited; at the
//   source rate it is an exact pass-through.
import { BASE_RATE } from '../dsp/sequencer';
import { MAX_IMPORT_LENGTH } from '../patch/queries';

/** Decoded audio: per-channel samples in −1..1 at `rate` Hz. */
export interface DecodedAudio {
  rate: number;
  channels: Float64Array[];
}

/** The rate that plays a sample at its original pitch at C-3 (V1.5 `Paula.Rate(C-3)`). */
export const DEFAULT_TARGET_RATE = BASE_RATE;
/** The lowest target rate offered (≈ 4× speed-up at C-3). */
export const MIN_TARGET_RATE = 2000;

/** The highest target rate: the source rate when it is above the C-3 rate, else the C-3 rate. */
export const maxTargetRate = (sourceRate: number): number => Math.max(DEFAULT_TARGET_RATE, Math.round(sourceRate));

// ── WAV (V1.5 Wav.Read) ──

const tag4 = (b: Uint8Array, o: number): string => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);

/** True when the first 12 bytes are `RIFF....WAVE` (V1.5's WAV test). */
export const isWav = (b: Uint8Array): boolean => b.length >= 12 && tag4(b, 0) === 'RIFF' && tag4(b, 8) === 'WAVE';

/** V1.5 `Wav.Read`, keeping the channels apart: null for what V1.5 refuses. */
export function parseWav(bytes: Uint8Array): DecodedAudio | null {
  if (!isWav(bytes)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format = 0, channels = 0, rate = 0, bits = 0, blockAlign = 0;
  let data: Uint8Array | null = null;
  let pos = 12;
  while (bytes.length - pos >= 8) {
    const id = tag4(bytes, pos);
    let size = dv.getUint32(pos + 4, true);
    const start = pos + 8;
    size = Math.min(size, bytes.length - start);
    if (id === 'fmt ' && size >= 16) {
      format = dv.getUint16(start, true);
      channels = dv.getUint16(start + 2, true);
      rate = dv.getInt32(start + 4, true);
      blockAlign = dv.getUint16(start + 12, true);
      bits = dv.getUint16(start + 14, true);
      if (format === 0xfffe && size >= 40) format = dv.getUint16(start + 24, true);
    } else if (id === 'data') {
      data = bytes.subarray(start, start + size);
    }
    pos = start + size + (size & 1);
  }
  if (format === 0 || data === null) return null;
  const isFloat = format === 3;
  if (format !== 1 && !isFloat) return null;
  const okBits = isFloat ? bits === 32 || bits === 64 : bits === 8 || bits === 16 || bits === 24 || bits === 32;
  if (channels < 1 || !okBits || rate <= 0) return null;
  const bps = bits / 8;
  const frame = Math.max(blockAlign, channels * bps);
  const n = Math.floor(data.length / frame);
  const ddv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const value = (o: number): number => {
    if (isFloat) return bits === 32 ? ddv.getFloat32(o, true) : ddv.getFloat64(o, true);
    switch (bits) {
      case 8: return (data![o]! - 128) / 128;
      case 16: return ddv.getInt16(o, true) / 32768;
      case 24: return (((data![o]! << 8) | (data![o + 1]! << 16) | (data![o + 2]! << 24)) >> 8) / 8388608;
      default: return ddv.getInt32(o, true) / 2147483648;
    }
  };
  const out: Float64Array[] = [];
  for (let c = 0; c < channels; c++) {
    const ch = new Float64Array(n);
    for (let i = 0; i < n; i++) ch[i] = value(i * frame + c * bps);
    out.push(ch);
  }
  return { rate, channels: out };
}

// ── RAW ──

/** V1.5's RAW import: 8-bit signed samples, as-is; taken at the C-3 rate. */
export function decodeRaw(bytes: Uint8Array): DecodedAudio {
  const ch = new Float64Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) ch[i] = ((bytes[i]! << 24) >> 24) / 128;
  return { rate: DEFAULT_TARGET_RATE, channels: [ch] };
}

// ── browser decode ──

/** The part of a Web Audio `AudioBuffer` the import needs. */
export interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}
export type AudioDecoder = (data: ArrayBuffer) => Promise<AudioBufferLike>;

/** Best-effort source rate from an MP3 / OGG Vorbis / FLAC header (else undefined). */
export function sniffSampleRate(b: Uint8Array): number | undefined {
  if (b.length >= 22 && tag4(b, 0) === 'fLaC') {
    // STREAMINFO: 20-bit sample rate after the 4-byte block header and 10 bytes of sizes.
    return ((b[18]! << 12) | (b[19]! << 4) | (b[20]! >> 4)) || undefined;
  }
  if (b.length >= 40 && tag4(b, 0) === 'OggS') {
    for (let i = 0; i + 16 < Math.min(b.length, 512); i++) {
      if (b[i] === 1 && tag4(b, i + 1) === 'vorb' && b[i + 5] === 0x69 && b[i + 6] === 0x73) {
        const r = b[i + 12]! | (b[i + 13]! << 8) | (b[i + 14]! << 16) | (b[i + 15]! << 24);
        return r > 0 ? r : undefined;
      }
      if (tag4(b, i) === 'Opus' && tag4(b, i + 4) === 'Head') return 48000;
    }
    return undefined;
  }
  let o = 0;
  if (b.length >= 10 && tag4(b, 0).startsWith('ID3')) {
    o = 10 + (((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f));
  }
  for (let i = o; i + 3 < Math.min(b.length, o + 4096); i++) {
    if (b[i] !== 0xff || (b[i + 1]! & 0xe0) !== 0xe0) continue;
    const version = (b[i + 1]! >> 3) & 3; // 0 = MPEG 2.5, 2 = MPEG 2, 3 = MPEG 1
    const layer = (b[i + 1]! >> 1) & 3;
    const idx = (b[i + 2]! >> 2) & 3;
    if (version === 1 || layer === 0 || idx === 3) continue;
    const base = [44100, 48000, 32000][idx]!;
    return version === 3 ? base : version === 2 ? base / 2 : base / 4;
  }
  return undefined;
}

/** The browser decoder: an OfflineAudioContext at the file's own rate when the header tells it (else 48 kHz). */
export const browserDecoder = (rate: number | undefined): AudioDecoder => async (data) => {
  const W = globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const Ctor = W.OfflineAudioContext ?? W.webkitOfflineAudioContext;
  if (!Ctor) throw new Error('this browser cannot decode audio');
  const r = rate && rate >= 3000 && rate <= 384000 ? rate : 48000;
  return new Ctor(1, 1, r).decodeAudioData(data);
};

const tooBig = (n: number): Error =>
  new Error(`Could not decode this file as audio, and it is too big for a RAW sample (${n} bytes, max. ${MAX_IMPORT_LENGTH}).`);

/** Decode a file for the import: WAV in-house, `.raw` as RAW, the rest by the browser. */
export async function decodeAudioFile(name: string, bytes: Uint8Array, decode?: AudioDecoder): Promise<DecodedAudio> {
  if (/\.raw$/i.test(name)) return decodeRaw(bytes);
  if (isWav(bytes)) {
    const w = parseWav(bytes);
    if (w) return w;
  }
  const dec = decode ?? browserDecoder(sniffSampleRate(bytes));
  try {
    const copy = bytes.slice().buffer; // decodeAudioData detaches its argument
    const buf = await dec(copy);
    const channels: Float64Array[] = [];
    for (let c = 0; c < buf.numberOfChannels; c++) channels.push(Float64Array.from(buf.getChannelData(c)));
    return { rate: buf.sampleRate, channels };
  } catch {
    if (isWav(bytes)) throw new Error(`${name}: this WAV format is not supported (PCM or float, like AmigaKlang V1.5) and the browser could not decode it.`);
    if (bytes.length <= MAX_IMPORT_LENGTH) return decodeRaw(bytes);
    throw tooBig(bytes.length);
  }
}

// ── channel, rate, 8-bit ──

export type ChannelMode = 'left' | 'right' | 'mix';

/** Left, right (= left on a mono source) or the mean of all channels (V1.5's mix). */
export function pickChannel(a: DecodedAudio, mode: ChannelMode): Float64Array {
  const chs = a.channels;
  if (chs.length === 0) return new Float64Array(0);
  if (mode === 'left' || chs.length === 1) return chs[0]!;
  if (mode === 'right') return chs[1]!;
  const n = chs[0]!.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const ch of chs) s += ch[i]!;
    out[i] = s / chs.length;
  }
  return out;
}

const ZERO_CROSSINGS = 16;
const TABLE_RES = 512;

/** Windowed-sinc resampling from `from` Hz to `to` Hz (identity when equal). */
export function resample(x: Float64Array, from: number, to: number): Float64Array {
  if (from === to || x.length === 0) return Float64Array.from(x);
  const outLen = Math.floor((x.length * to) / from);
  const out = new Float64Array(outLen);
  const step = from / to;
  // Cutoff in cycles per input sample: 0.9 × the lower of the two Nyquists.
  const fc = 0.5 * 0.9 * Math.min(1, to / from);
  const hw = ZERO_CROSSINGS / (2 * fc); // half width, in input samples
  const tableLen = Math.ceil(hw * TABLE_RES) + 2;
  const table = new Float64Array(tableLen);
  for (let k = 0; k < tableLen; k++) {
    const d = k / TABLE_RES;
    if (d >= hw) break;
    const a = 2 * Math.PI * fc * d;
    const sinc = d === 0 ? 1 : Math.sin(a) / a;
    const w = 0.42 + 0.5 * Math.cos((Math.PI * d) / hw) + 0.08 * Math.cos((2 * Math.PI * d) / hw);
    table[k] = sinc * w;
  }
  const n = x.length;
  for (let i = 0; i < outLen; i++) {
    const t = i * step;
    const lo = Math.max(0, Math.ceil(t - hw));
    const hi = Math.min(n - 1, Math.floor(t + hw));
    let acc = 0, wsum = 0;
    for (let k = lo; k <= hi; k++) {
      const p = Math.abs(k - t) * TABLE_RES;
      const j = p | 0;
      const f = p - j;
      const w = table[j]! + (table[j + 1]! - table[j]!) * f;
      acc += x[k]! * w;
      wsum += w;
    }
    out[i] = wsum !== 0 ? acc / wsum : 0;
  }
  return out;
}

/** V1.5 `Wav.To8Bit`: round(v·128) half away from zero, clamped to −128..127. */
export function to8Bit(v: number): number {
  const x = v * 128;
  const r = x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5);
  return r < -128 ? -128 : r > 127 ? 127 : r;
}

/** The 8-bit sample for a channel choice at a target rate. */
export function convertSample(a: DecodedAudio, mode: ChannelMode, rate: number): Int8Array {
  const y = resample(pickChannel(a, mode), a.rate, rate);
  const out = new Int8Array(y.length);
  for (let i = 0; i < y.length; i++) out[i] = to8Bit(y[i]!);
  return out;
}

/** How a sample stored at `rate` Hz plays at C-3 (16574 Hz). */
export function c3Speed(rate: number): { speed: number; semitones: number; text: string } {
  const speed = DEFAULT_TARGET_RATE / rate;
  const semitones = 12 * Math.log2(speed);
  if (Math.abs(semitones) < 0.005) return { speed, semitones, text: 'original pitch at C-3' };
  const sign = semitones > 0 ? '+' : '−';
  return { speed, semitones, text: `${speed.toFixed(2)}× speed at C-3 (${sign}${Math.abs(semitones).toFixed(1)} semitones)` };
}

// ── trim ──

export interface Trim { start: number; end: number }

/** The whole sample, up to `max` samples, even; null when not even 2 samples fit. */
export function defaultTrim(total: number, max: number): Trim | null {
  let n = Math.min(total, max);
  n -= n & 1;
  return n < 2 ? null : { start: 0, end: n };
}

/**
 * Clamp a selection [start, end) of a `total`-sample sample: at least 2 samples,
 * an even length, at most `max` samples. `moving` is the handle being dragged —
 * the other one stays put ('both' keeps the start and pulls the end in).
 * Null when no legal selection exists (fewer than 2 samples, or max < 2).
 */
export function clampTrim(start: number, end: number, total: number, max: number, moving: 'start' | 'end' | 'both'): Trim | null {
  const L = Math.min(total, max - (max & 1));
  if (L < 2) return null;
  const c = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(v)));
  let s = c(start, 0, total);
  let e = c(end, 0, total);
  if (moving === 'start') {
    e = Math.max(e, 2);
    s = c(s, Math.max(0, e - L), e - 2);
    if ((e - s) & 1) s += 1;
  } else {
    s = Math.min(s, total - 2);
    e = c(e, s + 2, Math.min(total, s + L));
    if ((e - s) & 1) e -= 1;
  }
  return { start: s, end: e };
}
