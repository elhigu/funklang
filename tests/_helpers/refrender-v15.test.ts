import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { refRenderV15, refRenderWideV15, refScriptV15, hasRefrenderV15 } from './refrender-v15';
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

  it('script mode returns the BuildScript text (imports line, then $ headers)', () => {
    const s = refScriptV15(colombia());
    expect(s.split('\n')[0]).toMatch(/^\d+(, \d+)*\r?$/);
    expect(s).toContain('$ ');
  });
});
