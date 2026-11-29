// AmigaKlang V1.5 tagged .akp sections after the 8 legacy imports
// (PatchFile.cs SavePatch / LoadPatch): AKSQ patterns, AKIM imports 9-12 + ADPCM
// flags, AKBB bytebeat formulas, AKTX exe text.
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseAkp, serializeAkp } from '../../src/fileio/akp';
import { BinWriter } from '../../src/fileio/binio';
import {
  DEFAULT_EXE_TEXT, N_IMPORTS, N_PATTERNS, emptyPatch, emptySlot,
} from '../../src/patch/types';
import type { Patch } from '../../src/patch/types';
import { hasPatternData, usesImportExtensions, usesAdpcm, hasBytebeat } from '../../src/patch/queries';
import { hasRefrenderV15, refSaveV15, v15FormatFixtures } from '../_helpers/refrender-v15';

const TAG = { AKSQ: 1364413249, AKIM: 1296649025, AKBB: 1111640897, AKTX: 1481919297 } as const;

const tagAt = (b: Uint8Array, name: keyof typeof TAG): number => Buffer.from(b).indexOf(Buffer.from(name, 'latin1'));
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
/** A hand-built AKSQ section: every pattern speed `speed`, one cell at pattern 0 row 0 track 0. */
function aksq(speed: number, cell: [number, number, number], version = 1): Uint8Array {
  const w = new BinWriter();
  w.i32(TAG.AKSQ); w.i32(version);
  for (let p = 0; p < 16; p++) {
    w.u8(speed);
    for (let c = 0; c < 64; c++) {
      const [n, i, v] = p === 0 && c === 0 ? cell : [0, 0, 0];
      w.u8(n); w.u8(i); w.u8(v);
    }
  }
  return w.toUint8();
}
function aktx(text: string, version = 1): Uint8Array {
  const w = new BinWriter();
  w.i32(TAG.AKTX); w.i32(version); w.cstr(text);
  return w.toUint8();
}
const base = (): Uint8Array => serializeAkp(emptyPatch());

function bytebeatPatch(): Patch {
  const p = emptyPatch();
  const ins = p.instruments[3]!;
  ins.name = 'bb'; ins.sampleLength = 1000; ins.loopLength = 1000; // a V1.5-normalised loop
  ins.slots = [
    { ...emptySlot(), fn: 26, outVar: 1, gainVal: 100, formula: 't*(t>>5|t>>8)' },
    { ...emptySlot(), fn: 2, outVar: 2, freqVal: 300, gainVal: 64, formula: 'not written (not a bytebeat slot)' },
    { ...emptySlot(), fn: 26, outVar: 3, gainVal: 50, formula: '' },
  ];
  return p;
}

describe('V1.5 patch model', () => {
  it('has 12 import slots named Sample_1..12, 16 default patterns and the default exe text', () => {
    const p = emptyPatch();
    expect(p.importedSamples.length).toBe(N_IMPORTS);
    expect(N_IMPORTS).toBe(12);
    expect(p.importedSamples.map((s) => s.name)).toEqual(Array.from({ length: 12 }, (_, i) => `Sample_${i + 1}`));
    expect(p.importedSamples.every((s) => !s.adpcm && s.data.length === 0)).toBe(true);
    expect(p.patterns.length).toBe(N_PATTERNS);
    expect(p.patterns.every((q) => q.speed === 6 && q.rows.length === 16 && q.rows.every((r) => r.length === 4))).toBe(true);
    expect(p.exeText).toBe(DEFAULT_EXE_TEXT);
    expect(DEFAULT_EXE_TEXT).toBe('AmigaKlang - (c) Virgill\nLeft mouse button quits.');
  });

  it('predicates follow Patch.cs (HasPatternData / UsesAdpcm / UsesImportExtensions / HasBytebeat)', () => {
    const p = emptyPatch();
    expect([hasPatternData(p), usesImportExtensions(p), hasBytebeat(p)]).toEqual([false, false, false]);
    p.patterns[4]!.speed = 7;
    expect(hasPatternData(p)).toBe(true);
    p.patterns[4]!.speed = 6;
    p.patterns[4]!.rows[3]![2] = { note: 0, instrument: 0, volume: 1 };
    expect(hasPatternData(p)).toBe(true);

    const q = emptyPatch();
    q.importedSamples[2]!.adpcm = true; // flag on an empty slot: not used
    expect([usesAdpcm(q, 2), usesImportExtensions(q)]).toEqual([false, false]);
    q.importedSamples[2]!.data = new Int8Array(10);
    expect([usesAdpcm(q, 2), usesImportExtensions(q)]).toEqual([true, true]);

    const r = emptyPatch();
    r.importedSamples[7]!.name = 'renamed 8'; // a legacy slot never needs the extension
    expect(usesImportExtensions(r)).toBe(false);
    r.importedSamples[8]!.name = 'renamed 9';
    expect(usesImportExtensions(r)).toBe(true);
    const s = emptyPatch();
    s.importedSamples[11]!.data = new Int8Array(1);
    expect(usesImportExtensions(s)).toBe(true);

    expect(hasBytebeat(bytebeatPatch())).toBe(true);
  });
});

describe('serializeAkp — V1.5 sections are written only when needed, in order', () => {
  it('a default patch ends after the 8 legacy imports (no tags)', () => {
    const b = base();
    for (const t of Object.keys(TAG) as (keyof typeof TAG)[]) expect(tagAt(b, t)).toBe(-1);
    // 31 empty instruments (name 1 + len 4 + 660) + 8 × ("Sample_N" 9 + len 4).
    expect(b.length).toBe(4 + 31 * 665 + 8 * 13);
  });

  it('writes AKSQ, AKIM, AKBB, AKTX in that order', () => {
    const p = bytebeatPatch();
    p.patterns[0]!.speed = 3;
    p.importedSamples[9]!.data = Int8Array.from([1, 2, 3]);
    p.exeText = 'hi';
    const b = serializeAkp(p);
    const at = (['AKSQ', 'AKIM', 'AKBB', 'AKTX'] as const).map((t) => tagAt(b, t));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
  });

  it('an empty exe text is still written (it is not the default)', () => {
    const p = emptyPatch();
    p.exeText = '';
    expect(tagAt(serializeAkp(p), 'AKTX')).toBeGreaterThan(0);
    expect(parseAkp(serializeAkp(p)).exeText).toBe('');
  });

  it('only bytebeat slots carry a formula on disk', () => {
    const b = serializeAkp(bytebeatPatch());
    expect(Buffer.from(b).indexOf(Buffer.from('not written'))).toBe(-1);
    const back = parseAkp(b);
    const slots = back.instruments[3]!.slots;
    expect(slots[0]!.formula).toBe('t*(t>>5|t>>8)');
    expect(slots[1]!.formula).toBeUndefined();
    expect(slots[2]!.formula).toBe('');
  });

  it('a bytebeat formula keeps its slot when a loop generator moves to slot 16', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.sampleLength = 2000; ins.loopOffset = 1000; ins.loopLength = 1000;
    ins.slots = [{ ...emptySlot(), fn: 26, outVar: 1, gainVal: 80, formula: 't>>1' }, { ...emptySlot(), fn: 22 }];
    const back = parseAkp(serializeAkp(p));
    expect(back.instruments[0]!.slots[0]!.formula).toBe('t>>1');
    expect(back.instruments[0]!.slots[15]!.fn).toBe(22);
  });
});

describe('parseAkp — V1.5 sections', () => {
  it('round-trips patterns, imports 9-12 with ADPCM flags, formulas and exe text', () => {
    const p = bytebeatPatch();
    p.patterns[3]!.speed = 12;
    p.patterns[3]!.rows[2]![1] = { note: 5, instrument: 3, volume: 40 };
    p.patterns[15]!.rows[15]![3] = { note: 36, instrument: 31, volume: 64 };
    p.importedSamples[8] = { name: 'nine', data: Int8Array.from([5, -5, 7]), adpcm: false };
    p.importedSamples[11] = { name: 'twelve', data: Int8Array.from([-128, 127]), adpcm: true };
    p.importedSamples[1]!.adpcm = true;
    p.exeText = 'Line 1\nLine 2 — ü';
    const back = parseAkp(serializeAkp(p));
    expect(back.patterns).toEqual(p.patterns);
    expect(back.importedSamples).toEqual(p.importedSamples);
    expect(back.exeText).toBe(p.exeText);
    expect(serializeAkp(back)).toEqual(serializeAkp(p));
  });

  it('reads the sections in any order', () => {
    const b = parseAkp(concat(base(), aktx('second first'), aksq(9, [1, 2, 3])));
    expect(b.exeText).toBe('second first');
    expect(b.patterns[0]!.speed).toBe(9);
    expect(b.patterns[0]!.rows[0]![0]).toEqual({ note: 1, instrument: 2, volume: 3 });
  });

  it('clamps pattern data on load like V1.5 ReadPatterns', () => {
    expect(parseAkp(concat(base(), aksq(0, [37, 32, 65]))).patterns[0]!).toMatchObject({ speed: 1 });
    const hi = parseAkp(concat(base(), aksq(200, [36, 31, 64])));
    expect(hi.patterns[1]!.speed).toBe(31);
    expect(hi.patterns[0]!.rows[0]![0]).toEqual({ note: 36, instrument: 31, volume: 64 });
    expect(parseAkp(concat(base(), aksq(6, [37, 32, 65]))).patterns[0]!.rows[0]![0])
      .toEqual({ note: 0, instrument: 0, volume: 64 });
  });

  it('an unknown tag is an error, like V1.5', () => {
    const w = new BinWriter();
    w.i32(0x12345678); w.i32(1);
    expect(() => parseAkp(concat(base(), w.toUint8()))).toThrow(/unknown data after the imported samples/);
  });

  it('a section version above 1 needs a newer AmigaKlang', () => {
    expect(() => parseAkp(concat(base(), aksq(6, [0, 0, 0], 2)))).toThrow(/newer AmigaKlang \(pattern format 2\)/);
    expect(() => parseAkp(concat(base(), aktx('x', 3)))).toThrow(/newer AmigaKlang \(text format 3\)/);
  });

  it('a legacy file without the import block gets V1.5 default import names', () => {
    const b = base();
    const p = parseAkp(b.subarray(0, 4 + 31 * 665));
    expect(p.importedSamples.map((s) => s.name)).toEqual(Array.from({ length: 12 }, (_, i) => `Sample_${i + 1}`));
  });
});

// The V1.5 writer's own files (RefRenderV15 make-fixtures): funklang load → save
// must equal V1.5 load → save, and — except for the deliberately out-of-range
// clamp fixture — the original file byte for byte.
const fixtures = v15FormatFixtures('.akp');
describe.skipIf(fixtures.length === 0 || !hasRefrenderV15())('V1.5-written .akp sections round-trip', () => {
  for (const f of fixtures) {
    const name = f.split('/').pop()!;
    it(`load → save of ${name} equals V1.5's`, () => {
      expect(Buffer.from(serializeAkp(parseAkp(new Uint8Array(readFileSync(f))))))
        .toEqual(Buffer.from(refSaveV15(f)));
    });
    if (!name.startsWith('clamp-')) {
      it(`${name} is byte-identical after load → save`, () => {
        const bytes = new Uint8Array(readFileSync(f));
        expect(Buffer.from(serializeAkp(parseAkp(bytes)))).toEqual(Buffer.from(bytes));
      });
    }
  }

  it('reads the V1.5 data (all-sections.akp)', () => {
    const p = parseAkp(new Uint8Array(readFileSync(fixtures.find((f) => f.endsWith('/all-sections.akp'))!)));
    expect(p.patterns[0]!.speed).toBe(3);
    expect(p.patterns[0]!.rows[0]![0]).toEqual({ note: 13, instrument: 1, volume: 64 });
    expect(p.patterns[0]!.rows[4]![2]).toEqual({ note: 25, instrument: 2, volume: 32 });
    expect(p.patterns[15]!.speed).toBe(31);
    expect(p.importedSamples[8]!.name).toBe('nine');
    expect(p.importedSamples[8]!.data.length).toBe(500);
    expect(p.importedSamples[11]!.adpcm).toBe(true);
    expect(p.importedSamples[2]!.adpcm).toBe(true);
    expect(p.instruments[2]!.slots[0]!.formula).toBe('t*(t>>5|t>>8)');
    expect(p.instruments[2]!.slots[3]!.formula).toBe('(t>>4)&t');
    expect(p.exeText).toBe('Hello Amiga\nfunklang fixture ÄÖ\nline 3');
  });

  it('V1.5 reads funklang-written sections the same way (V1.5 load → save is identical)', () => {
    const p = bytebeatPatch();
    p.patterns[6]!.speed = 2;
    p.patterns[6]!.rows[9]![0] = { note: 24, instrument: 4, volume: 33 };
    p.importedSamples[10] = { name: 'eleven', data: Int8Array.from({ length: 300 }, (_, i) => (i * 7) % 256 - 128), adpcm: false };
    p.importedSamples[5] = { name: 'six', data: Int8Array.from([1, 2, 3, 4]), adpcm: true };
    p.exeText = 'funklang → V1.5';
    const ours = serializeAkp(p);
    const path = join(mkdtempSync(join(tmpdir(), 'akp-sections-')), 'ours.akp');
    writeFileSync(path, ours);
    expect(Buffer.from(refSaveV15(path))).toEqual(Buffer.from(ours));
  });
});
