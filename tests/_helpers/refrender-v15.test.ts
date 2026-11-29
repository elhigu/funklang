import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { refRenderV15, refRenderWideV15, refScriptV15, refWavOutV15, refModV15, refXmV15, hasRefrenderV15, v15FormatFixtures } from './refrender-v15';
import { corpusDir, hasCorpus } from '../../tools/external-paths';

describe.skipIf(!hasRefrenderV15() || !hasCorpus())('V1.5 oracle harness', () => {
  const colombia = (): string => join(corpusDir(), 'Virgill - colombia.akp');

  it('renders all 31 instruments with the real AmigaKlang.Core (colombia instr 1)', () => {
    const out = refRenderV15(colombia());
    expect(out.length).toBe(31);
    const i1 = out[1]!;
    expect(i1.length).toBe(8192);
    const want = [0x00, 0x58, 0xa7, 0xaf, 0xbc, 0xd1, 0xf6, 0x43, 0x94, 0x99, 0xa1, 0xab, 0xb9, 0xd0, 0xf8, 0x4c];
    expect(Array.from(i1.slice(0, 16), (v) => v & 0xff)).toEqual(want);
  });

  it('wide render returns 31 int16 instruments of the same lengths', () => {
    const bytes = refRenderV15(colombia());
    const wide = refRenderWideV15(colombia());
    expect(wide.map((w) => w.length)).toEqual(bytes.map((b) => b.length));
  });

  it('wavout mode returns one RIFF/WAVE per instrument (V1.5 Wav.WriteInstrument)', () => {
    const wavs = refWavOutV15(colombia());
    expect(wavs.length).toBe(31);
    expect(Buffer.from(wavs[1]!.subarray(0, 4)).toString('latin1')).toBe('RIFF');
    expect(Buffer.from(wavs[1]!.subarray(8, 12)).toString('latin1')).toBe('WAVE');
  });

  it('mod / xm modes return V1.5\'s new modules, and its error for a file that is no module', () => {
    const mod = refModV15(colombia());
    expect(mod.ok && Buffer.from(mod.bytes.subarray(1080, 1084)).toString('latin1')).toBe('M.K.');
    const xm = refXmV15(colombia());
    expect(xm.ok && Buffer.from(xm.bytes.subarray(0, 17)).toString('latin1')).toBe('Extended Module: ');
    expect(refXmV15(colombia(), colombia())).toEqual({ ok: false, error: 'Not an XM file (Extended Module 1.04)!!' });
    expect(refModV15(colombia(), colombia())).toEqual({ ok: false, error: 'Not an Amiga mod file!!' });
  });

  it('script mode returns the BuildScript text (imports line, then $ headers)', () => {
    const s = refScriptV15(colombia());
    expect(s.split('\n')[0]).toMatch(/^\d+(, \d+)*\r?$/);
    expect(s).toContain('$ ');
  });
});

describe.skipIf(v15FormatFixtures('.akp').length === 0)('V1.5-written file-format fixtures (make-fixtures)', () => {
  const tag = (s: string): Buffer => Buffer.from(s, 'latin1');
  const file = (name: string): Buffer =>
    readFileSync(v15FormatFixtures(name.endsWith('.aki') ? '.aki' : '.akp').find((f) => f.endsWith(`/${name}`))!);

  it('all-sections.akp carries the four V1.5 tags, in write order', () => {
    const b = file('all-sections.akp');
    const at = ['AKSQ', 'AKIM', 'AKBB', 'AKTX'].map((t) => b.indexOf(tag(t)));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
  });

  it('bytebeat.aki has the AKBB tail after the 668-byte body; plain.aki is 668 bytes', () => {
    expect(file('bytebeat.aki').subarray(668, 672).toString('latin1')).toBe('AKBB');
    expect(file('plain.aki').length).toBe(668);
  });
});
