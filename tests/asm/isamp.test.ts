// The external-sample data a2 points at (V1.5 `ExeCreator.BuildImportedSamples`,
// written as Isamp.raw next to the generated asm): the non-ADPCM imports delta-coded
// in slot order (one running delta across slots), then each ADPCM slot's packed blob.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { emptyPatch } from '../../src/patch/types';
import { parseAkp } from '../../src/fileio/akp';
import { buildImportedSamples } from '../../src/asm/isamp';
import { adpcmEncode } from '../../src/dsp/adpcm';
import { totalStoredImportLength } from '../../src/patch/queries';
import { hasRefrenderV15, refIsampV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { corpusDir, hasCorpus } from '../../tools/external-paths';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describe('buildImportedSamples (V1.5 ExeCreator.BuildImportedSamples)', () => {
  it('delta-codes the plain slots with one running delta, then appends the ADPCM blobs', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = Int8Array.of(10, 20, -5);
    p.importedSamples[1]!.data = Int8Array.of(1, 2, 3, 4, 5);
    p.importedSamples[1]!.adpcm = true;
    p.importedSamples[3]!.data = Int8Array.of(-5, 0);
    p.importedSamples[5]!.adpcm = true; // flagged but empty: nothing
    const out = buildImportedSamples(p);
    expect(out.length).toBe(totalStoredImportLength(p));
    expect([...out.subarray(0, 5)]).toEqual([10, 10, (-25) & 0xff, 0, 5]);
    expect([...out.subarray(5)]).toEqual([...adpcmEncode(Int8Array.of(1, 2, 3, 4, 5))]);
  });

  it('is empty without imports', () => {
    expect(buildImportedSamples(emptyPatch()).length).toBe(0);
  });

  const files = [
    ...v15FormatFixtures('.akp'),
    ...(hasCorpus() ? readdirSync(corpusDir()).filter((f) => f.endsWith('.akp')).map((f) => join(corpusDir(), f)) : []),
  ].filter((f) => {
    const b = readFileSync(f);
    return b.length > 0 && parseAkp(new Uint8Array(b)).importedSamples.some((s) => s.data.length > 0);
  });
  describe.skipIf(!hasRefrenderV15() || files.length === 0)('byte-exact with the real V1.5 Isamp.raw', () => {
    for (const f of files) {
      it(f.split('/').pop()!, () => {
        const mine = buildImportedSamples(parseAkp(new Uint8Array(readFileSync(f))));
        expect(sha(mine)).toBe(sha(refIsampV15(f)));
      });
    }
  });
});
