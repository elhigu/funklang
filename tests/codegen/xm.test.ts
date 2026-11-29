// @vitest-environment node
//
// XM export, byte for byte AmigaKlang V1.5 `XmFile.WithSamples` over the 16-bit wide
// render: a new 12-channel module (one empty pattern), or an uploaded XM 1.04 whose
// song and instrument settings stay while sample 1 of each used instrument (longer
// than 2) is replaced by the 16-bit delta-coded render.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { emptyPatch } from '../../src/patch/types';
import { emitXm, xmWithSamples, isXm } from '../../src/codegen/xm';
import { ModuleFormatError } from '../../src/codegen/mod';
import { renderPatchWide } from '../../src/dsp/engine';
import { parseAkp } from '../../src/fileio/akp';
import { refXmV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { exportPatch, exportPatchLoaded, writeTmpAkp } from '../_helpers/export-patch';
import { buildXm, writeTmp } from '../_helpers/module-synth';
import type { XmSpec } from '../_helpers/module-synth';
import { corpusDir, hasCorpus, v15VerificationDir, v15PatchesDir } from '../../tools/external-paths';

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number): number => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;
const str = (b: Uint8Array, o: number, n: number): string => String.fromCharCode(...b.subarray(o, o + n));

describe('emitXm — V1.5 NewModule + WithSamples', () => {
  it('a patch without instruments: the 345-byte module plus one empty instrument', () => {
    const { bytes, count } = emitXm(emptyPatch());
    expect(count).toBe(0);
    expect(bytes.length).toBe(345 + 33);
    expect(str(bytes, 0, 17)).toBe('Extended Module: ');
    expect(bytes[37]).toBe(0x1a);
    expect(str(bytes, 38, 20)).toBe('AmigaKlang          ');
    expect([u16(bytes, 58), u32(bytes, 60)]).toEqual([0x0104, 276]);
    expect([64, 66, 68, 70, 72, 74, 76, 78].map((o) => u16(bytes, o))).toEqual([1, 0, 12, 1, 1, 0, 6, 125]);
    expect([u32(bytes, 336), bytes[340], u16(bytes, 341), u16(bytes, 343)]).toEqual([9, 0, 64, 0]);
    expect([u32(bytes, 345), u16(bytes, 345 + 27), u32(bytes, 345 + 29)]).toEqual([33, 0, 40]);
  });

  it('a used instrument: 263-byte header, one 16-bit sample (lengths ×2, loop, volume 64, panning 128), delta data', () => {
    const p = exportPatchLoaded();
    const { bytes, count } = emitXm(p);
    expect(count).toBe(p.instruments.filter((i) => i.sampleLength > 2).length);
    expect(u16(bytes, 72)).toBe(14); // HighestInstrument
    const ins = 345;
    expect([u32(bytes, ins), u16(bytes, ins + 27), u32(bytes, ins + 29)]).toEqual([263, 1, 40]);
    expect(str(bytes, ins + 4, 22)).toBe('saw \xe4\xf6 - odd          ');
    const sh = ins + 263;
    expect([u32(bytes, sh), u32(bytes, sh + 4), u32(bytes, sh + 8), bytes[sh + 12], bytes[sh + 14], bytes[sh + 15]]).toEqual([6002, 0, 0, 64, 0x10, 128]);
    const wide = renderPatchWide(p)[0]!;
    const d = sh + 40;
    expect(u16(bytes, d)).toBe(wide[0]! & 0xffff);
    expect(u16(bytes, d + 2)).toBe((wide[1]! - wide[0]!) & 0xffff);
    // instrument 2 loops from 1000 (×2 in bytes) and is flagged 16-bit + forward loop
    const ins2 = d + 6002;
    const sh2 = ins2 + 263;
    expect([u32(bytes, sh2), u32(bytes, sh2 + 4), u32(bytes, sh2 + 8), bytes[sh2 + 14]]).toEqual([8000, 2000, 6000, 0x11]);
  });

  it('matches its frozen digest', () => {
    expect(sha(emitXm(exportPatchLoaded()).bytes).slice(0, 16)).toBe(FROZEN_XM);
  });
});

describe('xmWithSamples into an existing XM', () => {
  const p = exportPatchLoaded();
  const wide = renderPatchWide(p);

  it('recognises Extended Module 1.04 only', () => {
    expect(isXm(buildXm())).toBe(true);
    expect(isXm(buildXm({ version: 0x0103 }))).toBe(false);
    expect(isXm(buildXm().subarray(0, 79))).toBe(false);
  });

  it('keeps the song and the tail, replaces sample 1 of each used instrument, keeps the rest', () => {
    const src = buildXm({ instruments: [{ name: 'kept name', samples: [{ len: 100, type: 0x22 }, { len: 50, name: 'second' }] }], tail: 17 });
    const { bytes } = xmWithSamples(src, p, wide);
    const songEnd = 60 + 276 + (9 + 300) + 9;
    expect(bytes.subarray(0, 72)).toEqual(src.subarray(0, 72));
    expect(bytes.subarray(74, songEnd)).toEqual(src.subarray(74, songEnd));
    expect(u16(bytes, 72)).toBe(14);
    expect(str(bytes, songEnd + 4, 9)).toBe('kept name');
    const sh = songEnd + 263;
    expect([u32(bytes, sh), bytes[sh + 14]]).toEqual([6002, 0x10]);          // 0x22 → ping-pong / stereo cleared, 16-bit
    expect(str(bytes, sh + 40 + 18, 6)).toBe('second');                       // sample 2 kept
    expect(bytes.subarray(bytes.length - 17)).toEqual(src.subarray(src.length - 17));
  });

  it('refuses a non-XM, another version, and a damaged file with V1.5\'s messages', () => {
    expect(() => xmWithSamples(new Uint8Array(200), p, wide)).toThrow(ModuleFormatError);
    expect(() => xmWithSamples(buildXm({ version: 0x0103 }), p, wide)).toThrow('Not an XM file (Extended Module 1.04)!!');
    expect(() => xmWithSamples(buildXm({ instruments: [{ samples: [{ len: 5000 }] }], truncate: 1000 }), p, wide)).toThrow('XM file is damaged or not supported');
    expect(() => xmWithSamples(buildXm({ instruments: [{ headerSize: 20 }] }), p, wide)).toThrow('XM file: instrument 1 has an unknown header');
    expect(() => xmWithSamples(buildXm({ instruments: [{ sampleHeaderSize: 17, samples: [{ len: 4 }] }] }), p, wide)).toThrow('XM file: instrument 1 has an unknown sample header');
  });
});

const FROZEN_XM = '4db8c0e30ec945c5';

// ── the real V1.5 writer ──
const akpIn = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0) : [];
const oracle = hasRefrenderV15();
const files = oracle ? [...(hasCorpus() ? akpIn(corpusDir()) : []), ...akpIn(v15VerificationDir()), ...v15FormatFixtures('.akp')] : [];
const hasVocoder = (f: string): boolean => parseAkp(new Uint8Array(readFileSync(f))).instruments.some((i) => i.slots.some((s) => s.fn === 24));
const colombia = join(v15PatchesDir(), 'Virgill - colombia.akp');

describe.skipIf(!oracle)('xmWithSamples is byte-exact with V1.5 XmFile.WithSamples', () => {
  const mine = (akp: string, src: Uint8Array | null): Uint8Array => {
    const p = parseAkp(new Uint8Array(readFileSync(akp)));
    return xmWithSamples(src, p, renderPatchWide(p)).bytes;
  };
  const check = (akp: string, srcPath?: string): void => {
    const ref = refXmV15(akp, srcPath);
    if (!ref.ok) throw new Error(ref.error);
    expect(sha(mine(akp, srcPath ? new Uint8Array(readFileSync(srcPath)) : null))).toBe(sha(ref.bytes));
  };

  it('the synthetic patch, new module (and the frozen digest is V1.5\'s)', () => {
    const akp = writeTmpAkp(exportPatch());
    check(akp);
    const ref = refXmV15(akp);
    expect(ref.ok && sha(ref.bytes).slice(0, 16)).toBe(FROZEN_XM);
  });

  for (const f of files.filter((x) => !hasVocoder(x))) it(`new module · ${f.split('/').pop()}`, () => check(f));

  it.skipIf(!existsSync(colombia))('into the XM V1.5 made of another patch', () => {
    const made = refXmV15(colombia);
    if (!made.ok) throw new Error(made.error);
    check(writeTmpAkp(exportPatch()), writeTmp(made.bytes, 'colombia.xm'));
  });

  const synthetic: Array<[string, XmSpec]> = [
    ['no instruments', {}],
    ['instruments with 0 / 1 / 2 samples, 8-bit, ping-pong, stereo', {
      instruments: [
        { name: 'none' },
        { name: 'one 8-bit', samples: [{ len: 300, type: 0x01, loopStart: 10, loopLen: 100 }] },
        { name: '', samples: [{ len: 64, type: 0x12 }, { len: 32, type: 0x30, name: 'b' }] },
        { name: 'two', samples: [{ len: 10 }, { len: 0 }] },
      ],
    }],
    ['more than 31 instruments', { instruments: Array.from({ length: 40 }, (_, i) => ({ name: `i${i}`, samples: i % 3 ? [{ len: 20 + i }] : [] })) }],
    ['18-byte sample headers and a 300-byte header', { headerSize: 300, instruments: [{ name: 'short', sampleHeaderSize: 18, samples: [{ len: 40 }] }, { samples: [{ len: 8 }] }] }],
    ['bigger pattern headers, a tail', { patterns: [{ rows: 128, dataBytes: 999, headerLen: 12 }], instruments: [{ samples: [{ len: 2 }] }], tail: 33 }],
    ['a 33-byte empty instrument header', { instruments: [{ name: 'e33', headerSize: 33 }, { name: 'x', samples: [{ len: 9 }] }] }],
  ];
  for (const [name, spec] of synthetic) {
    it(`into a synthetic XM: ${name}`, () => {
      const src = writeTmp(buildXm(spec), 'song.xm');
      check(writeTmpAkp(exportPatch()), src);
      if (existsSync(colombia)) check(colombia, src);
    });
  }

  const bad: Array<[string, Uint8Array]> = [
    ['not an XM', new Uint8Array(300)],
    ['XM 1.03', buildXm({ version: 0x0103 })],
    ['truncated', buildXm({ instruments: [{ samples: [{ len: 5000 }] }], truncate: 1000 })],
    ['instrument header < 29', buildXm({ instruments: [{ headerSize: 20 }] })],
    ['sample header < 18', buildXm({ instruments: [{ sampleHeaderSize: 17, samples: [{ len: 4 }] }] })],
  ];
  for (const [name, bytes] of bad) {
    it(`refuses like V1.5: ${name}`, () => {
      const p = exportPatchLoaded();
      const ref = refXmV15(writeTmpAkp(exportPatch()), writeTmp(bytes, 'bad.xm'));
      expect(ref.ok).toBe(false);
      let got = '';
      try { xmWithSamples(bytes, p, renderPatchWide(p)); } catch (e) { got = (e as Error).message; }
      expect(got).toBe(ref.ok ? '<ok>' : ref.error);
    });
  }
});
