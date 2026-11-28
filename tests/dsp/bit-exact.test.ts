import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAkp } from '../../src/fileio/akp';
import { renderInstrument } from '../../src/dsp/engine';
import { refrender, hasRefrender } from '../_helpers/refrender';
import { corpusDir, loctroFixture, hasCorpus, hasLoctro } from '../../tools/external-paths';

const sha = (b: ArrayBufferView) =>
  createHash('sha256').update(Buffer.from(b.buffer, b.byteOffset, b.byteLength)).digest('hex');

// Needs both the external patch corpus and the built C reference renderer.
const enabled = hasRefrender() && hasCorpus();

const fixtures: string[] = [];
if (enabled) {
  const patchDir = corpusDir();
  for (const f of readdirSync(patchDir)) if (f.endsWith('.akp')) fixtures.push(join(patchDir, f));
  if (hasLoctro()) fixtures.push(loctroFixture());
}

describe.skipIf(!enabled)('bit-exact: every patch × every non-empty instrument matches C', () => {
  for (const path of fixtures) {
    const name = path.split('/').pop()!;
    const patch = parseAkp(new Uint8Array(readFileSync(path)));
    for (let i = 0; i < patch.instruments.length; i++) {
      const ins = patch.instruments[i]!;
      if (ins.slots.length === 0 || ins.sampleLength === 0) continue;
      it(`${name} · instr ${i} (${ins.name || '<unnamed>'})`, () => {
        const js = renderInstrument(patch, i).sample;
        const c = refrender(path, i);
        expect({ len: js.length, sha: sha(js) }).toEqual({ len: c.length, sha: sha(c) });
      });
    }
  }
});
