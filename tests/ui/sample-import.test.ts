// The sample library's import pipeline (pure): decode → channel → rate → 8-bit →
// trim clamp. WAV follows V1.5 `Wav.Read` (formats, channel mean, `To8Bit`), RAW is
// V1.5's as-is 8-bit signed, anything else goes through the browser's decoder.
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasRefrenderV15, refWavV15 } from '../_helpers/refrender-v15';
import {
  parseWav, decodeRaw, decodeAudioFile, pickChannel, resample, to8Bit, convertSample,
  clampTrim, defaultTrim, c3Speed, DEFAULT_TARGET_RATE, maxTargetRate,
} from '../../src/ui/sample-import';

/** A little RIFF/WAVE writer for the tests (PCM 8/16/24/32 or float 32). */
function wav(rate: number, channels: number[][], bits: 8 | 16 | 24 | 32, float = false): Uint8Array {
  const n = channels[0]!.length;
  const bps = bits / 8;
  const data = new Uint8Array(n * channels.length * bps);
  const dv = new DataView(data.buffer);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < channels.length; c++) {
      const v = channels[c]![i]!;
      const o = (i * channels.length + c) * bps;
      if (float) dv.setFloat32(o, v, true);
      else if (bits === 8) dv.setUint8(o, Math.round(v * 127) + 128);
      else if (bits === 16) dv.setInt16(o, Math.round(v * 32767), true);
      else if (bits === 24) { const x = Math.round(v * 8388607); dv.setUint8(o, x & 0xff); dv.setUint8(o + 1, (x >> 8) & 0xff); dv.setInt8(o + 2, x >> 16); }
      else dv.setInt32(o, Math.round(v * 2147483647), true);
    }
  }
  const out = new Uint8Array(44 + data.length + 10);
  const h = new DataView(out.buffer);
  const tag = (o: number, s: string): void => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); h.setUint32(4, out.length - 8, true); tag(8, 'WAVE');
  tag(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, float ? 3 : 1, true); h.setUint16(22, channels.length, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * channels.length * bps, true); h.setUint16(32, channels.length * bps, true); h.setUint16(34, bits, true);
  // An unknown chunk between fmt and data (V1.5 skips it).
  tag(36, 'junk'); h.setUint32(40, 2, true);
  tag(46, 'data'); h.setUint32(50, data.length, true);
  out.set(data, 54);
  return out.subarray(0, 54 + data.length);
}

describe('parseWav (V1.5 Wav.Read)', () => {
  it('reads 16-bit stereo at its own rate, values like V1.5 Value()', () => {
    const a = parseWav(wav(44100, [[0.5, -0.25, 1], [0, 0.5, -1]], 16))!;
    expect(a.rate).toBe(44100);
    expect(a.channels.length).toBe(2);
    expect(a.channels[0]![0]).toBeCloseTo(Math.round(0.5 * 32767) / 32768, 12);
    expect(a.channels[1]![2]).toBe(-32767 / 32768);
  });

  it('reads 8-bit unsigned, 24-bit, 32-bit int and 32-bit float', () => {
    expect(parseWav(wav(8000, [[1, -1]], 8))!.channels[0]![0]).toBe((255 - 128) / 128);
    expect(parseWav(wav(8000, [[-1]], 24))!.channels[0]![0]).toBe(-8388607 / 8388608);
    expect(parseWav(wav(8000, [[1]], 32))!.channels[0]![0]).toBe(2147483647 / 2147483648);
    expect(parseWav(wav(8000, [[0.125]], 32, true))!.channels[0]![0]).toBe(0.125);
  });

  it('returns null for what V1.5 refuses (not RIFF, no data, unsupported format)', () => {
    expect(parseWav(new Uint8Array([1, 2, 3]))).toBeNull();
    const w = wav(8000, [[0]], 16);
    w[20] = 2; // MS-ADPCM format tag
    expect(parseWav(w)).toBeNull();
  });
});

describe('to8Bit (V1.5 Wav.To8Bit)', () => {
  it('rounds v·128 half away from zero and clamps to -128..127', () => {
    expect([0.5 / 128, -0.5 / 128, 1.49 / 128, -1.5 / 128, 1, -1, 2, -2].map(to8Bit)).toEqual([1, -1, 1, -2, 127, -128, 127, -128]);
  });
});

describe('channel select', () => {
  const a = { rate: 16574, channels: [Float64Array.of(1, 0.5), Float64Array.of(-1, 0)] };
  it('left / right pick a channel; mixed is the mean (V1.5)', () => {
    expect([...pickChannel(a, 'left')]).toEqual([1, 0.5]);
    expect([...pickChannel(a, 'right')]).toEqual([-1, 0]);
    expect([...pickChannel(a, 'mix')]).toEqual([0, 0.25]);
  });
  it('right on a mono source is the only channel', () => {
    expect([...pickChannel({ rate: 1, channels: [Float64Array.of(0.25)] }, 'right')]).toEqual([0.25]);
  });
});

describe('rate', () => {
  it('defaults to the C-3 rate 16574 Hz (original pitch at C-3)', () => {
    expect(DEFAULT_TARGET_RATE).toBe(16574);
    expect(c3Speed(16574).text).toMatch(/original pitch/);
  });

  it('the output length follows the rate', () => {
    const x = new Float64Array(44100).fill(0.1);
    expect(resample(x, 44100, 16574).length).toBe(16574);
    expect(resample(x, 44100, 8000).length).toBe(8000);
    expect(resample(x, 44100, 44100).length).toBe(44100);
  });

  it('at the source rate the samples pass through untouched (V1.5 no-resampling import)', () => {
    const x = Float64Array.from({ length: 100 }, (_, i) => Math.sin(i));
    expect([...resample(x, 22050, 22050)]).toEqual([...x]);
    const w = wav(22050, [Array.from({ length: 50 }, (_, i) => Math.sin(i / 3))], 16);
    const a = parseWav(w)!;
    const got = convertSample(a, 'mix', 22050);
    expect([...got]).toEqual([...a.channels[0]!].map(to8Bit));
  });

  it('a lower rate speeds up at C-3; a higher one slows down', () => {
    expect(c3Speed(8287).speed).toBeCloseTo(2, 3);
    expect(c3Speed(8287).text).toMatch(/2\.00× speed/);
    expect(c3Speed(33148).speed).toBeCloseTo(0.5, 3);
  });

  it('a sine keeps its amplitude and frequency through the resampler', () => {
    const f = 440;
    const x = Float64Array.from({ length: 44100 }, (_, i) => 0.8 * Math.sin((2 * Math.PI * f * i) / 44100));
    const y = resample(x, 44100, 16574);
    let peak = 0;
    for (let i = 200; i < y.length - 200; i++) peak = Math.max(peak, Math.abs(y[i]!));
    expect(peak).toBeGreaterThan(0.78);
    expect(peak).toBeLessThan(0.82);
    const want = 0.8 * Math.sin((2 * Math.PI * f * 1000) / 16574);
    expect(y[1000]!).toBeCloseTo(want, 2);
  });

  it('band-limits when lowering the rate (a tone above the new Nyquist is removed)', () => {
    const x = Float64Array.from({ length: 44100 }, (_, i) => 0.8 * Math.sin((2 * Math.PI * 12000 * i) / 44100));
    const y = resample(x, 44100, 16574);
    let peak = 0;
    for (let i = 200; i < y.length - 200; i++) peak = Math.max(peak, Math.abs(y[i]!));
    expect(peak).toBeLessThan(0.05);
  });

  it('may go up to the source rate only when the source is above 16 kHz', () => {
    expect(maxTargetRate(44100)).toBe(44100);
    expect(maxTargetRate(11025)).toBe(16574);
  });
});

describe('RAW (V1.5: 8-bit signed, as-is)', () => {
  it('is taken at the C-3 rate and converts back to the same bytes', () => {
    const bytes = Uint8Array.of(0, 1, 127, 128, 255, 200);
    const a = decodeRaw(bytes);
    expect(a.rate).toBe(16574);
    expect([...convertSample(a, 'mix', 16574)]).toEqual([0, 1, 127, -128, -1, -56]);
  });
});

describe('decodeAudioFile', () => {
  it('WAV is parsed in-house (no browser resampling); .raw is RAW', async () => {
    const decode = vi.fn();
    const w = await decodeAudioFile('a.wav', wav(48000, [[0.5, 0.5]], 16), decode);
    expect(w.rate).toBe(48000);
    expect(decode).not.toHaveBeenCalled();
    const r = await decodeAudioFile('x.raw', Uint8Array.of(1, 2), decode);
    expect([...r.channels[0]!]).toEqual([1 / 128, 2 / 128]);
  });

  it('anything else goes through the browser decoder (decodeAudioData), all channels kept', async () => {
    const decode = vi.fn(async () => ({
      sampleRate: 48000, numberOfChannels: 2, length: 3,
      getChannelData: (c: number) => Float32Array.of(c, 0.5, -0.5),
    }));
    const a = await decodeAudioFile('song.mp3', Uint8Array.of(0xff, 0xfb, 1, 2), decode);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(a.rate).toBe(48000);
    expect(a.channels.length).toBe(2);
    expect([...a.channels[1]!]).toEqual([1, 0.5, -0.5]);
  });

  it('a file the browser cannot decode is taken as RAW when it fits (V1.5: any non-WAV file is raw)', async () => {
    const decode = vi.fn(async () => { throw new Error('nope'); });
    const a = await decodeAudioFile('thing.smp', Uint8Array.of(5, 6, 7), decode);
    expect(a.rate).toBe(16574);
    await expect(decodeAudioFile('big.bin', new Uint8Array(70000), decode)).rejects.toThrow(/too big|decode/);
  });

  it('a WAV neither V1.5\'s reader nor the browser can decode is refused, not taken as RAW', async () => {
    const w = wav(8000, [[0, 0.5]], 16);
    w[20] = 0x11; // IMA ADPCM format tag
    const decode = vi.fn(async () => { throw new Error('nope'); });
    await expect(decodeAudioFile('ima.wav', w, decode)).rejects.toThrow(/WAV format is not supported/);
  });
});

describe('trim clamp', () => {
  it('the default selection is the whole sample, up to the max, even', () => {
    expect(defaultTrim(1001, 65534)).toEqual({ start: 0, end: 1000 });
    expect(defaultTrim(100000, 32766)).toEqual({ start: 0, end: 32766 });
    expect(defaultTrim(1, 32766)).toBeNull();
    expect(defaultTrim(1000, 0)).toBeNull();
  });

  it('keeps at least 2 samples (even) and stops the handle there', () => {
    expect(clampTrim(500, 501, 1000, 65534, 'end')).toEqual({ start: 500, end: 502 });
    expect(clampTrim(999, 500, 1000, 65534, 'start')).toEqual({ start: 498, end: 500 });
    expect(clampTrim(100, 105, 1000, 65534, 'end')).toEqual({ start: 100, end: 104 });
    expect(clampTrim(101, 200, 1000, 65534, 'start')).toEqual({ start: 102, end: 200 });
  });

  it('stops at the max length (65535 cap / what is left of the budget)', () => {
    expect(clampTrim(0, 900, 1000, 400, 'end')).toEqual({ start: 0, end: 400 });
    expect(clampTrim(0, 900, 1000, 400, 'start')).toEqual({ start: 500, end: 900 });
    expect(clampTrim(-50, 2000, 1000, 65534, 'end')).toEqual({ start: 0, end: 1000 });
  });

  it('re-clamps both ends when the max shrinks (e.g. ADPCM switched off)', () => {
    expect(clampTrim(100, 900, 1000, 300, 'both')).toEqual({ start: 100, end: 400 });
  });
});

describe.skipIf(!hasRefrenderV15())('WAV at its own rate, mixed = V1.5 Import sample (real Wav.Read)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'funklang-wav-'));
  const r = (seed: number) => { let x = seed; return () => { x = (x * 1103515245 + 12345) >>> 0; return (x >>> 8) / 0x1000000 * 2 - 1; }; };
  const cases: Array<[string, Uint8Array]> = [];
  for (const bits of [8, 16, 24, 32] as const) {
    for (const nch of [1, 2, 3]) {
      const rnd = r(bits * 10 + nch);
      const chs = Array.from({ length: nch }, (_, c) => Array.from({ length: 777 }, (_, i) =>
        c === 0 ? Math.sin(i / 7) * 0.9 : i % 3 === 0 ? rnd() : (i % 50) / 50 - 0.5));
      cases.push([`pcm${bits}-${nch}ch.wav`, wav(22050 + bits, chs, bits)]);
    }
  }
  cases.push(['float-2ch.wav', wav(44100, [[0.5, -0.25, 1.5, -2, 0.00390625, -0.001953125], [0, 0.25, -0.5, 1, 0.5 / 128, -0.5 / 128]], 32, true)]);
  for (const [name, bytes] of cases) {
    it(name, () => {
      const path = join(dir, name);
      writeFileSync(path, bytes);
      const a = parseWav(bytes)!;
      expect([...convertSample(a, 'mix', a.rate)]).toEqual([...refWavV15(path)]);
    });
  }
});
