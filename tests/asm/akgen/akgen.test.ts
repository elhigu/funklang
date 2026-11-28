// CI verification (NO mono required): for each frozen case, emitAkGenerate(patch)
// must reproduce the aklang2asm 1.23 oracle's asm TEXT exactly (the equ lines and
// comments matter to players, e.g. AK_VERSION) and assemble to its .bin BYTES.
// Regenerate with:  PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/freeze.ts
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { AKGEN_CASES } from './cases';
import { emitAkGenerate } from '../../../src/asm/akgen';
import { assembleM68k } from '../../../src/asm/vasm';

const DIR = join(__dirname, 'fixtures');
const REAL = join(__dirname, '..', '..', '..', 'groundtruth', 'corpus', 'real');

interface Frozen { base64: string; asm: string }
const frozen = (name: string): Frozen => JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8')) as Frozen;

function firstLineDiff(a: string, b: string): string {
  const x = a.split('\n'), y = b.split('\n');
  const i = x.findIndex((l, k) => l !== y[k]);
  return i === -1 ? `line count ${x.length} vs ${y.length}` : `line ${i + 1}: got ${JSON.stringify(x[i])} want ${JSON.stringify(y[i])}`;
}

describe('emitAkGenerate matches aklang2asm 1.23 (frozen text + bytes)', () => {
  for (const c of AKGEN_CASES) {
    const needsCorpus = c.name === 'real_ext_patch' && !existsSync(join(REAL, 'ext_patch.akp'));
    it.skipIf(needsCorpus)(`${c.name}`, async () => {
      const f = frozen(c.name);
      const asm = emitAkGenerate(c.patch()).replace(/\r\n/g, '\n');
      expect(asm === f.asm ? 'identical' : firstLineDiff(asm, f.asm)).toBe('identical');
      const res = await assembleM68k(asm, { format: 'bin' });
      expect(res.ok, res.error).toBe(true);
      const want = new Uint8Array(Buffer.from(f.base64, 'base64'));
      const got = res.bytes!;
      expect(got.length).toBe(want.length);
      expect(got.findIndex((v, i) => v !== want[i])).toBe(-1);
    });
  }
});
