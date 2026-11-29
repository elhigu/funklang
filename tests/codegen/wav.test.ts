// WAV export — byte for byte AmigaKlang V1.5 `Wav.Write` / `WriteInstrument`: 8-bit
// unsigned mono PCM at 16574 Hz (C-3), a pad byte for odd lengths, and a `smpl`
// chunk with one forward loop (loop offset .. last sample) when the instrument uses
// the loop generator. "Export all WAVs" writes one per instrument longer than 2.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { writeWav, instrumentWav, allInstrumentWavs, safeFileName, WAV_EXPORT_RATE } from '../../src/codegen/wav';
import { renderPatch } from '../../src/dsp/engine';
import { parseAkp } from '../../src/fileio/akp';
import { refWavOutV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { exportPatch, exportPatchLoaded, writeTmpAkp } from '../_helpers/export-patch';
import { corpusDir, hasCorpus, v15VerificationDir } from '../../tools/external-paths';

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const u32 = (b: Uint8Array, o: number): number => new DataView(b.buffer, b.byteOffset).getUint32(o, true);
const u16 = (b: Uint8Array, o: number): number => new DataView(b.buffer, b.byteOffset).getUint16(o, true);
const tag = (b: Uint8Array, o: number): string => String.fromCharCode(...b.subarray(o, o + 4));

describe('writeWav (V1.5 Wav.Write)', () => {
  it('exports at the C-3 rate, 16574 Hz', () => {
    expect(WAV_EXPORT_RATE).toBe(16574);
  });

  it('writes a one-shot as RIFF / fmt (PCM, mono, 8 bit) / data, unsigned, padded to even', () => {
    const w = writeWav(Int8Array.of(0, 127, -128), 3, 16574);
    expect(w.length).toBe(44 + 4);
    expect(tag(w, 0)).toBe('RIFF'); expect(u32(w, 4)).toBe(36 + 4);
    expect(tag(w, 8)).toBe('WAVE'); expect(tag(w, 12)).toBe('fmt '); expect(u32(w, 16)).toBe(16);
    expect([u16(w, 20), u16(w, 22), u32(w, 24), u32(w, 28), u16(w, 32), u16(w, 34)]).toEqual([1, 1, 16574, 16574, 1, 8]);
    expect(tag(w, 36)).toBe('data'); expect(u32(w, 40)).toBe(3);
    expect([...w.subarray(44)]).toEqual([0x80, 0xff, 0x00, 0]);
  });

  it('adds a 60-byte smpl chunk with one loop from loopStart to the last sample', () => {
    const w = writeWav(new Int8Array(10), 10, 16574, 4);
    expect(u32(w, 4)).toBe(36 + 10 + 8 + 60);
    const o = 44 + 10;
    expect(tag(w, o)).toBe('smpl'); expect(u32(w, o + 4)).toBe(60);
    const f = Array.from({ length: 15 }, (_, k) => u32(w, o + 8 + 4 * k));
    expect(f).toEqual([0, 0, 60335, 60, 0, 0, 0, 1, 0, 0, 0, 4, 9, 0, 0]);
  });

  it('writes no loop when loopStart is outside the sample', () => {
    expect(writeWav(new Int8Array(10), 10, 16574, 10).length).toBe(54);
    expect(writeWav(new Int8Array(10), 10, 16574, -1).length).toBe(54);
  });

  it('safeFileName replaces the characters Windows refuses with _', () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j\u0001k')).toBe('a_b_c_d_e_f_g_h_i_j_k');
  });

  it('allInstrumentWavs: one file per instrument longer than 2 samples, named like V1.5', () => {
    const p = exportPatchLoaded();
    const files = allInstrumentWavs(p, renderPatch(p).map((r) => r?.bytes ?? null));
    const used = p.instruments.flatMap((ins, i) => (ins.sampleLength > 2 ? [i] : []));
    expect(files.map((f) => f.name)).toEqual(used.map((i) =>
      `AmigaKlang ${(i + 1).toString(16).toUpperCase().padStart(2, '0')} ${safeFileName(p.instruments[i]!.name)}.wav`));
    expect(files[0]!.name).toBe('AmigaKlang 01 saw äö — odd.wav');
  });

  it('matches its frozen digest (synthetic patch: odd length, loops at 0 / 1000 / 300)', () => {
    const p = exportPatchLoaded();
    const rendered = renderPatch(p);
    const all = p.instruments.map((_, i) => sha(instrumentWav(p, i, rendered[i]?.bytes ?? new Int8Array(0)))).join(',');
    expect(createHash('sha256').update(all).digest('hex').slice(0, 16)).toBe(FROZEN_WAV);
  });

  it.skipIf(!hasRefrenderV15())('the synthetic patch is byte-exact with V1.5 Wav.WriteInstrument', () => {
    const ref = refWavOutV15(writeTmpAkp(exportPatch()));
    const p = exportPatchLoaded();
    const rendered = renderPatch(p);
    for (let i = 0; i < 31; i++) {
      expect({ i, sha: sha(instrumentWav(p, i, rendered[i]?.bytes ?? new Int8Array(0))) }).toEqual({ i, sha: sha(ref[i]!) });
    }
  });
});

const FROZEN_WAV = 'ee6f055cd9e66f75';

const akpIn = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0) : [];
const files = hasRefrenderV15() ? [...(hasCorpus() ? akpIn(corpusDir()) : []), ...akpIn(v15VerificationDir()), ...v15FormatFixtures('.akp')] : [];

describe.skipIf(files.length === 0)('instrumentWav is byte-exact with V1.5 on every fixture', () => {
  for (const f of files) {
    it(f.split('/').pop()!, () => {
      const p = parseAkp(new Uint8Array(readFileSync(f)));
      const ref = refWavOutV15(f);
      const rendered = renderPatch(p);
      for (let i = 0; i < 31; i++) {
        if (p.instruments[i]!.slots.some((s) => s.fn === 24)) continue; // vocoder: unsupported
        expect({ i, sha: sha(instrumentWav(p, i, rendered[i]?.bytes ?? new Int8Array(0))) }).toEqual({ i, sha: sha(ref[i]!) });
      }
    });
  }
});
