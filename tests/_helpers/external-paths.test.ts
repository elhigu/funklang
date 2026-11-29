import { describe, it, expect, afterEach } from 'vitest';
import { isAbsolute } from 'node:path';
import {
  corpusDir,
  loctroFixture,
  groundtruthScratch,
  v15Dir,
} from '../../tools/external-paths';

// The resolver reads process.env lazily on each call, so env overrides set
// inside a test take effect immediately; restore anything we touch.
const TOUCHED = [
  'AKLANG_PATCHES_DIR',
  'AKLANG_LOCTRO_FIXTURE',
  'GROUNDTRUTH_SCRATCH',
  'AKLANG_V15_DIR',
] as const;

afterEach(() => {
  for (const k of TOUCHED) delete process.env[k];
});

describe('external-paths resolver', () => {
  it('resolves every dependency to an absolute path by default', () => {
    for (const p of [corpusDir(), loctroFixture(), groundtruthScratch(), v15Dir()]) {
      expect(isAbsolute(p)).toBe(true);
    }
  });

  it('defaults locate artifacts as siblings of the repo (…/<sibling>)', () => {
    expect(v15Dir().endsWith('/AmigaKlang_2026-11')).toBe(true);
    expect(corpusDir().endsWith('/AmigaKlang_2026-11/examples/patches')).toBe(true); // V1.5's examples
    expect(loctroFixture().endsWith('/AmigaKlangGUI_V1-00/loctro5 3 chippisamplea.akp')).toBe(true);
  });

  it('honours direct env overrides over the defaults', () => {
    process.env['AKLANG_PATCHES_DIR'] = '/custom/patches';
    expect(corpusDir()).toBe('/custom/patches');
    process.env['AKLANG_LOCTRO_FIXTURE'] = '/custom/loctro.akp';
    expect(loctroFixture()).toBe('/custom/loctro.akp');
    process.env['AKLANG_V15_DIR'] = '/custom/v15';
    expect(v15Dir()).toBe('/custom/v15');
  });
});
