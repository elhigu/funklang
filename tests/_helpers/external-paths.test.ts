import { describe, it, expect, afterEach } from 'vitest';
import { isAbsolute } from 'node:path';
import {
  amigaKlangDir,
  aklang2asmDir,
  exeCreatorDir,
  aklang2asmExe,
  corpusDir,
  loctroFixture,
  groundtruthScratch,
} from '../../tools/external-paths';

// The resolver reads process.env lazily on each call, so env overrides set
// inside a test take effect immediately; restore anything we touch.
const TOUCHED = [
  'AMIGAKLANG_DIR',
  'AKLANG2ASM_DIR',
  'AKLANG_EXE_CREATOR',
  'AKLANG2ASM_EXE',
  'AKLANG_PATCHES_DIR',
  'AKLANG_LOCTRO_FIXTURE',
  'GROUNDTRUTH_SCRATCH',
] as const;

afterEach(() => {
  for (const k of TOUCHED) delete process.env[k];
});

describe('external-paths resolver', () => {
  it('resolves every dependency to an absolute path by default', () => {
    for (const p of [
      amigaKlangDir(),
      aklang2asmDir(),
      exeCreatorDir(),
      aklang2asmExe(),
      corpusDir(),
      loctroFixture(),
      groundtruthScratch(),
    ]) {
      expect(isAbsolute(p)).toBe(true);
    }
  });

  it('defaults locate artifacts as siblings of the repo (…/<sibling>)', () => {
    expect(amigaKlangDir().endsWith('/AmigaKlang')).toBe(true);
    expect(aklang2asmDir().endsWith('/AKlang2ASM')).toBe(true);
    expect(corpusDir().endsWith('/AmigaKlang/examples/patches')).toBe(true);
    expect(exeCreatorDir().endsWith('/AmigaKlangGUI_V1-00/exe_creator')).toBe(true);
  });

  it('derives aklang2asm.exe and the corpus from their parent dirs', () => {
    process.env['AKLANG_EXE_CREATOR'] = '/tmp/ec';
    expect(aklang2asmExe()).toBe('/tmp/ec/aklang2asm.exe');
    process.env['AMIGAKLANG_DIR'] = '/tmp/ak';
    expect(corpusDir()).toBe('/tmp/ak/examples/patches');
  });

  it('honours direct env overrides over the derived defaults', () => {
    process.env['AKLANG_PATCHES_DIR'] = '/custom/patches';
    expect(corpusDir()).toBe('/custom/patches');
    process.env['AKLANG2ASM_EXE'] = '/custom/a2a.exe';
    expect(aklang2asmExe()).toBe('/custom/a2a.exe');
    process.env['AKLANG_LOCTRO_FIXTURE'] = '/custom/loctro.akp';
    expect(loctroFixture()).toBe('/custom/loctro.akp');
  });
});
