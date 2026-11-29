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

const SONGS = join(import.meta.dirname, '..', '..', 'public', 'examples', 'songs');

describe('bundled example songs', () => {
  it('index.json pairs every bundled .mod with a bundled example patch', () => {
    const index = JSON.parse(readFileSync(join(SONGS, 'index.json'), 'utf8')) as Array<{ song: string; patch: string }>;
    const files = readdirSync(SONGS).filter((f) => f.endsWith('.mod')).sort();
    expect(index.map((e) => e.song).sort()).toEqual(files);
    expect(files.length).toBe(15);
    const patches = readdirSync(DIR);
    for (const e of index) expect(patches, e.song).toContain(e.patch);
  });

  it('every song is a ProTracker module (M.K. at 1080)', () => {
    for (const f of readdirSync(SONGS).filter((x) => x.endsWith('.mod'))) {
      const b = readFileSync(join(SONGS, f));
      expect(b.subarray(1080, 1084).toString('latin1'), f).toMatch(/^(M\.K\.|M!K!|FLT4|4CHN)$/);
    }
  });
});
