// V1.5 `Renderer.RenderWide` (the 16-bit pass the XM export uses): variable[1] per
// sample, then the 16-bit loop crossfade; clone / chordgen / Sample Mixer read the
// other instruments' 16-bit samples and an ADPCM import plays `Adpcm.DecodeWide`.
// Bit-exact with the real V1.5 renderer; a frozen digest guards it without the oracle.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { renderPatchWide, renderPatch } from '../../src/dsp/engine';
import { applyLoopGenWide } from '../../src/dsp/ops/loop_gen';
import { parseAkp } from '../../src/fileio/akp';
import { refRenderWideV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { exportPatch, exportPatchLoaded, writeTmpAkp } from '../_helpers/export-patch';
import { corpusDir, hasCorpus, v15VerificationDir } from '../../tools/external-paths';

const sha = (b: ArrayBufferView): string =>
  createHash('sha256').update(Buffer.from(b.buffer, b.byteOffset, b.byteLength)).digest('hex');
const digest = (w: Int16Array[]): string => createHash('sha256').update(w.map((a) => `${a.length}:${sha(a)}`).join(',')).digest('hex').slice(0, 16);

describe('renderPatchWide (V1.5 RenderWide)', () => {
  it('returns 31 arrays of sampleLength samples', () => {
    const p = exportPatchLoaded();
    const w = renderPatchWide(p);
    expect(w.length).toBe(31);
    expect(w.map((a) => a.length)).toEqual(p.instruments.map((i) => Math.max(0, i.sampleLength)));
  });

  it('is variable[1] per sample for an instrument that reads nothing else and has no loop', () => {
    const p = exportPatchLoaded();
    expect(sha(renderPatchWide(p)[0]!)).toBe(sha(renderPatch(p)[0]!.sample));
  });

  it('crossfades 16-bit: (a*fall + b*rise) >> 15 over the last min(len, off) samples', () => {
    const w = Int16Array.from([1000, 2000, 3000, 4000, -32768, 32767]);
    applyLoopGenWide(w, 2, 4); // fd = 2, start = 4, step = 4194176
    expect([...w]).toEqual([1000, 2000, 3000, 4000, (-32768 * 32767) >> 15, (32767 * 16383 + 2000 * 16383) >> 15]);
  });

  it('matches its frozen digest', () => {
    expect(digest(renderPatchWide(exportPatchLoaded()))).toBe(FROZEN_WIDE);
  });

  it.skipIf(!hasRefrenderV15())('the synthetic export patch matches the real V1.5 RenderWide, instrument by instrument', () => {
    const ref = refRenderWideV15(writeTmpAkp(exportPatch()));
    const mine = renderPatchWide(exportPatchLoaded());
    for (let i = 0; i < 31; i++) expect({ i, len: mine[i]!.length, sha: sha(mine[i]!) }).toEqual({ i, len: ref[i]!.length, sha: sha(ref[i]!) });
    expect(digest(ref)).toBe(FROZEN_WIDE);
  });
});

const FROZEN_WIDE = '5efde46020ed2213';

const akpIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0)
    : [];
const files = hasRefrenderV15() ? [
  ...(hasCorpus() ? akpIn(corpusDir()) : []),
  ...akpIn(v15VerificationDir()),
  ...v15FormatFixtures('.akp'),
] : [];

describe.skipIf(files.length === 0)('renderPatchWide is bit-exact with V1.5 RenderWide on every fixture', () => {
  for (const f of files) {
    it(f.split('/').pop()!, () => {
      const p = parseAkp(new Uint8Array(readFileSync(f)));
      const ref = refRenderWideV15(f);
      const mine = renderPatchWide(p);
      for (let i = 0; i < 31; i++) {
        if (p.instruments[i]!.slots.some((s) => s.fn === 24)) continue; // vocoder: unsupported (klang-behavior.md)
        expect({ i, len: mine[i]!.length, sha: sha(mine[i]!) }).toEqual({ i, len: ref[i]!.length, sha: sha(ref[i]!) });
      }
    });
  }
});
