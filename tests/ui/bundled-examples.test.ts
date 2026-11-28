// The AmigaKlang example patches ship with funklang (public/examples/patches,
// bundled with the authors' permission). The index the loader reads must list
// exactly the bundled .akp files, and each must be a real patch.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp } from '../../src/fileio/akp';

const DIR = join(import.meta.dirname, '..', '..', 'public', 'examples', 'patches');

describe('bundled example patches', () => {
  it('index.json lists exactly the bundled .akp files (sorted)', () => {
    const index = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')) as string[];
    const files = readdirSync(DIR).filter((f) => f.endsWith('.akp')).sort();
    expect(index).toEqual(files);
    expect(files.length).toBe(17);
  });

  it('every bundled example parses as an AmigaKlang patch', () => {
    const index = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')) as string[];
    for (const f of index) {
      expect(() => parseAkp(new Uint8Array(readFileSync(join(DIR, f)))), f).not.toThrow();
    }
  });
});
