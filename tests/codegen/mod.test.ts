// @vitest-environment node
//
// ProTracker .mod export, byte for byte AmigaKlang V1.5 `ModFile.WithSamples`:
// a new module (`NewModule`: one empty pattern, every sample slot volume 64 / loop
// length 1, names as 7-bit ASCII with '?' for the rest), or an uploaded `M.K.` /
// `M!K!` module whose song is kept and whose sample data is replaced. Lengths are
// `sampleLength >> 1` words while the data is `sampleLength` bytes (V1.5 as is).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import { resetSlotForOp } from '../../src/schema/op-metadata';
import { emitMod, modWithSamples, modSongLength, isMK, isMKBang, ModuleFormatError } from '../../src/codegen/mod';
import { renderPatch } from '../../src/dsp/engine';
import { parseAkp } from '../../src/fileio/akp';
import { refModV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { exportPatch, exportPatchLoaded, writeTmpAkp } from '../_helpers/export-patch';
import { buildMod, writeTmp } from '../_helpers/module-synth';
import { corpusDir, hasCorpus, v15VerificationDir, v15SongsDir, v15PatchesDir } from '../../tools/external-paths';

const HEADER = 1084;
const PATTERN = 1024;
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const word = (m: Uint8Array, o: number): number => (m[o]! << 8) | m[o + 1]!;
const bytesOf = (p: ReturnType<typeof emptyPatch>): (Int8Array | null)[] => renderPatch(p).map((r) => r?.bytes ?? null);

function patchWithSample(len: number): ReturnType<typeof emptyPatch> {
  const p = emptyPatch();
  const ins = p.instruments[0]!;
  ins.name = 'lead';
  ins.sampleLength = len;
  ins.slots = [{ ...resetSlotForOp(emptySlot(), 2), outVar: 1, freqVal: 1000, gainVal: 64 }]; // osc_saw → v1
  return p;
}

describe('emitMod — V1.5 NewModule + WithSamples', () => {
  it('produces a valid ProTracker M.K. header', () => {
    const mod = emitMod(emptyPatch());
    expect(String.fromCharCode(mod[1080]!, mod[1081]!, mod[1082]!, mod[1083]!)).toBe('M.K.');
    expect(mod[950]).toBe(1);    // 1 position
    expect(mod[951]).toBe(127);  // restart
    expect(mod.length).toBe(HEADER + PATTERN);   // no samples → header + one empty pattern
  });

  it('bakes an instrument sample into slot 1 with the right header + data', () => {
    const len = 256;
    const p = patchWithSample(len);
    const mod = emitMod(p);
    expect(mod.length).toBe(HEADER + PATTERN + len);
    expect(String.fromCharCode(mod[20]!, mod[21]!, mod[22]!, mod[23]!)).toBe('lead');
    expect(word(mod, 42)).toBe(len >> 1);
    expect(mod[44]).toBe(0);     // finetune
    expect(mod[45]).toBe(64);    // volume
    expect([...mod.subarray(HEADER + PATTERN)]).toEqual([...renderPatch(p)[0]!.bytes].map((b) => b & 0xff));
  });

  it('marks a one-shot (no loop_gen) with loop length 1 word', () => {
    const mod = emitMod(patchWithSample(64));
    expect(word(mod, 46)).toBe(0);
    expect(word(mod, 48)).toBe(1);
  });

  it('gives EVERY sample slot volume 64 and loop length 1, also the empty ones (V1.5 NewModule)', () => {
    const mod = emitMod(emptyPatch());
    for (let s = 0; s < 31; s++) {
      expect(word(mod, 42 + 30 * s)).toBe(0);
      expect(mod[45 + 30 * s]).toBe(64);
      expect(word(mod, 48 + 30 * s)).toBe(1);
    }
  });

  it('copies all sampleLength bytes of an odd-length instrument while its header says length >> 1', () => {
    const mod = emitMod(patchWithSample(101));
    expect(word(mod, 42)).toBe(50);
    expect(mod.length).toBe(HEADER + PATTERN + 101);
  });

  it('writes the loop of a loop-generator instrument as words', () => {
    const p = exportPatchLoaded(); // instrument 2 (index 1): 4000 samples, loop at 1000
    const mod = emitMod(p);
    expect([word(mod, 42 + 30), word(mod, 46 + 30), word(mod, 48 + 30)]).toEqual([2000, 500, 1500]);
  });

  it('writes names as 7-bit ASCII, one ? per other UTF-16 unit, at most 22', () => {
    const p = exportPatchLoaded();
    const name = (s: number): string => String.fromCharCode(...mod.subarray(20 + 30 * s, 42 + 30 * s));
    const mod = emitMod(p);
    expect(name(0)).toBe('saw ?? ? odd\0\0\0\0\0\0\0\0\0\0');
    expect(name(13)).toBe('? name > 22 chars long');
  });

  it('matches its frozen digest', () => {
    expect(sha(emitMod(exportPatchLoaded())).slice(0, 16)).toBe(FROZEN_MOD);
  });
});

describe('modWithSamples into an existing module', () => {
  it('recognises M.K. and M!K! at 1080 (longer than 1083 bytes)', () => {
    expect(isMK(buildMod())).toBe(true);
    expect(isMKBang(buildMod({ tag: 'M!K!' }))).toBe(true);
    expect(isMK(buildMod().subarray(0, 1083))).toBe(false);
  });

  it('the song is 1084 + (highest order + 1) patterns, whatever the song length says', () => {
    expect(modSongLength(buildMod({ orders: [0, 5, 2] }))).toBe(1084 + 6 * 1024);
  });

  it('keeps the song and the sample names / volumes, replaces lengths, loops of looped instruments and the data', () => {
    const src = buildMod({ orders: [0, 1, 2], sampleBytes: 50000 });
    const p = exportPatchLoaded();
    const out = modWithSamples(src, p, bytesOf(p));
    const song = modSongLength(src);
    expect(out.subarray(0, 20)).toEqual(src.subarray(0, 20));
    expect(out.subarray(950, song)).toEqual(src.subarray(950, song));
    expect(out.length).toBe(song + p.instruments.reduce((n, i) => n + i.sampleLength, 0));
    expect(out.subarray(20, 42)).toEqual(src.subarray(20, 42));        // name kept
    expect(out[45]).toBe(src[45]);                                      // volume kept
    expect(word(out, 42)).toBe(1500);                                   // 3001 >> 1
    expect(word(out, 46)).toBe(word(src, 46));                          // one-shot: loop words kept
    expect([word(out, 76), word(out, 78)]).toEqual([500, 1500]);        // looped: replaced
  });

  it('refuses anything that is not an M.K. / M!K! module with V1.5\'s message', () => {
    const p = exportPatchLoaded();
    expect(() => modWithSamples(buildMod({ tag: 'FLT4' }), p, bytesOf(p))).toThrow(ModuleFormatError);
    expect(() => modWithSamples(new Uint8Array(100), p, bytesOf(p))).toThrow('Not an Amiga mod file!!');
  });
});

const FROZEN_MOD = '6b83a9f6c160c42e';

// ── the real V1.5 writer ──
const akpIn = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0) : [];
const oracle = hasRefrenderV15();
const files = oracle ? [...(hasCorpus() ? akpIn(corpusDir()) : []), ...akpIn(v15VerificationDir()), ...v15FormatFixtures('.akp')] : [];
const hasVocoder = (f: string): boolean => parseAkp(new Uint8Array(readFileSync(f))).instruments.some((i) => i.slots.some((s) => s.fn === 24));
const songs = oracle && existsSync(v15SongsDir()) ? readdirSync(v15SongsDir()).filter((f) => f.endsWith('.mod')).sort().map((f) => join(v15SongsDir(), f)) : [];
const colombia = join(v15PatchesDir(), 'Virgill - colombia.akp');

describe.skipIf(!oracle)('modWithSamples is byte-exact with V1.5 ModFile.WithSamples', () => {
  const mine = (akp: string, src: Uint8Array | null): Uint8Array => {
    const p = parseAkp(new Uint8Array(readFileSync(akp)));
    return modWithSamples(src, p, bytesOf(p));
  };
  const check = (akp: string, srcPath?: string): void => {
    const ref = refModV15(akp, srcPath);
    if (!ref.ok) throw new Error(ref.error);
    expect(sha(mine(akp, srcPath ? new Uint8Array(readFileSync(srcPath)) : null))).toBe(sha(ref.bytes));
  };

  it('the synthetic patch, new module (and the frozen digest is V1.5\'s)', () => {
    const akp = writeTmpAkp(exportPatch());
    check(akp);
    const ref = refModV15(akp);
    expect(ref.ok && sha(ref.bytes).slice(0, 16)).toBe(FROZEN_MOD);
  });

  for (const f of files.filter((x) => !hasVocoder(x))) it(`new module · ${f.split('/').pop()}`, () => check(f));

  for (const s of songs) {
    it(`into ${s.split('/').pop()} · colombia + the synthetic patch`, () => {
      if (existsSync(colombia)) check(colombia, s);
      check(writeTmpAkp(exportPatch()), s);
    });
  }

  const synthetic: Array<[string, Uint8Array]> = [
    ['M!K!', buildMod({ tag: 'M!K!', seed: 2 })],
    ['a long sample area (truncated to the new samples)', buildMod({ sampleBytes: 200000, seed: 3 })],
    ['shorter than its song', buildMod({ orders: [0, 3], sampleBytes: 0, seed: 4, truncate: 1084 + 1500 })],
    ['orders past the song length', buildMod({ orders: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7], seed: 5 })],
  ];
  for (const [name, bytes] of synthetic) {
    it(`into a synthetic module: ${name}`, () => check(writeTmpAkp(exportPatch()), writeTmp(bytes, 'song.mod')));
  }

  it('refuses a non-module like V1.5', () => {
    const akp = writeTmpAkp(exportPatch());
    const ref = refModV15(akp, writeTmp(buildMod({ tag: 'FLT4' }), 'x.mod'));
    expect(ref).toEqual({ ok: false, error: 'Not an Amiga mod file!!' });
    const p = exportPatchLoaded();
    expect(() => modWithSamples(buildMod({ tag: 'FLT4' }), p, bytesOf(p))).toThrow(ref.ok ? '' : ref.error);
  });
});
