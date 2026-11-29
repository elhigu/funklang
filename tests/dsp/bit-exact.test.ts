// Bit-exact against the REAL AmigaKlang V1.5 renderer (AmigaKlang.Core.dll via
// tools/refrender-v15). For every fixture patch the whole patch is rendered once
// by the oracle (Renderer.RenderAll) and once by funklang (renderPatch); every
// non-empty instrument's 8-bit sample must match byte for byte.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAkp } from '../../src/fileio/akp';
import { renderPatch } from '../../src/dsp/engine';
import { refRenderV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { usesAdpcm } from '../../src/patch/queries';
import type { Patch } from '../../src/patch/types';
import { corpusDir, loctroFixture, hasCorpus, hasLoctro, v15VerificationDir } from '../../tools/external-paths';

const sha = (b: ArrayBufferView) =>
  createHash('sha256').update(Buffer.from(b.buffer, b.byteOffset, b.byteLength)).digest('hex');

const enabled = hasRefrenderV15() && hasCorpus();

const akpIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f))
      .filter((f) => statSync(f).size > 0) // the corpus holds one empty (d41d…) file
    : [];

const fixtures: string[] = [];
if (enabled) {
  fixtures.push(...akpIn(corpusDir()));
  if (hasLoctro()) fixtures.push(loctroFixture());
  fixtures.push(...akpIn(join(import.meta.dirname, '..', '..', 'groundtruth', 'corpus', 'real')));
  fixtures.push(...akpIn(v15VerificationDir()));
  fixtures.push(...v15FormatFixtures('.akp')); // V1.5-written: imports 9–12, ADPCM flags, sections
}

/**
 * Why funklang does not (yet) match V1.5 for an instrument, or '' when it must:
 * - vocoder (24) is deliberately unsupported (klang-behavior.md, 2026-05-29);
 * - samplemixer (25) renders silent until it is ported;
 * - an ADPCM-flagged import plays V1.5's decoded ADPCM, funklang the 8-bit
 *   original until Phase 4 ports the decoder.
 */
function notYetExact(patch: Patch, slots: { fn: number; gain: number }[]): string {
  if (slots.some((s) => s.fn === 24)) return 'vocoder is unsupported';
  if (slots.some((s) => s.fn === 25)) return 'samplemixer: not ported yet';
  if (slots.some((s) => (s.fn === 17 || s.fn === 18) && patch.instruments[s.gain]?.slots.some((x) => x.fn === 25))) return 'clones a samplemixer: not ported yet';
  if (slots.some((s) => s.fn === 20 && usesAdpcm(patch, s.gain))) return 'ADPCM import decode: Phase 4';
  return '';
}

describe.skipIf(!enabled)('bit-exact: every patch × every instrument matches AmigaKlang V1.5', () => {
  for (const path of fixtures) {
    const name = path.split('/').pop()!;
    const patch = parseAkp(new Uint8Array(readFileSync(path)));
    for (let i = 0; i < patch.instruments.length; i++) {
      const ins = patch.instruments[i]!;
      if (ins.sampleLength <= 0) continue;
      const why = notYetExact(patch, ins.slots);
      it.skipIf(why !== '')(`${name} · instr ${i} (${ins.name || '<unnamed>'})${why ? ` — skipped: ${why}` : ''}`, () => {
        const ref = refRenderV15(path)[i]!;
        const mine = renderPatch(patch)[i]?.bytes ?? new Int8Array(0);
        expect({ len: mine.length, sha: sha(mine) }).toEqual({ len: ref.length, sha: sha(ref) });
      });
    }
  }
});
