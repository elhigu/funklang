// CI verification (NO mono required): for each frozen case, emitAkGenerate(patch)
// must reproduce the aklang2asm 1.23 oracle's asm TEXT exactly (the equ lines and
// comments matter to players, e.g. AK_VERSION) and assemble to its .bin BYTES; the
// `-unz` (exemusic16.asm) and `-arm` (arcmusic.asm) emitters must reproduce their
// oracle TEXT (or refuse where 1.23 refuses).
// Regenerate with:  PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/freeze.ts
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { AKGEN_CASES } from './cases';
import { emitAkGenerate, emitAkGenerateUnz, emitArmGenerate } from '../../../src/asm/akgen';
import { assembleM68k } from '../../../src/asm/vasm';
import { emptyPatch, emptySlot } from '../../../src/patch/types';
import type { Patch } from '../../../src/patch/types';

const DIR = join(__dirname, 'fixtures');
const REAL = join(__dirname, '..', '..', '..', 'groundtruth', 'corpus', 'real');

interface Frozen { base64: string; asm: string }
const frozen = (name: string): Frozen => JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8')) as Frozen;
interface FrozenText { asm?: string; error?: string }
const frozenText = (t: 'unz' | 'arm', name: string): FrozenText =>
  JSON.parse(readFileSync(join(DIR, t, `${name}.json`), 'utf8')) as FrozenText;

function firstLineDiff(a: string, b: string): string {
  const x = a.split('\n'), y = b.split('\n');
  const i = x.findIndex((l, k) => l !== y[k]);
  return i === -1 ? `line count ${x.length} vs ${y.length}` : `line ${i + 1}: got ${JSON.stringify(x[i])} want ${JSON.stringify(y[i])}`;
}

const needsCorpus = (name: string): boolean => name === 'real_ext_patch' && !existsSync(join(REAL, 'ext_patch.akp'));

describe('emitAkGenerate matches aklang2asm 1.23 (frozen text + bytes)', () => {
  for (const c of AKGEN_CASES) {
    it.skipIf(needsCorpus(c.name))(`${c.name}`, async () => {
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

const TEXT_TARGETS: { t: 'unz' | 'arm'; title: string; emit: (p: Patch) => string }[] = [
  { t: 'unz', title: 'emitAkGenerateUnz matches aklang2asm 1.23 -unz (frozen exemusic16.asm text)', emit: emitAkGenerateUnz },
  { t: 'arm', title: 'emitArmGenerate matches aklang2asm 1.23 -arm (frozen arcmusic.asm text)', emit: (p) => emitArmGenerate(p) },
];

for (const { t, title, emit } of TEXT_TARGETS) {
  describe(title, () => {
    for (const c of AKGEN_CASES) {
      it.skipIf(needsCorpus(c.name))(`${c.name}`, () => {
        const f = frozenText(t, c.name);
        if (f.asm === undefined) {
          expect(() => emit(c.patch())).toThrow();
          return;
        }
        const asm = emit(c.patch()).replace(/\r\n/g, '\n');
        expect(asm === f.asm ? 'identical' : firstLineDiff(asm, f.asm)).toBe('identical');
      });
    }
  });
}

/** The player-data structure exemusic16.asm expects behind a6 (UNZ_PLAYER.md), taken
 *  from the file's own `IF 0 ; move to pd structure!` block. */
function unzPrelude(asm: string): string {
  const ext = /pd_ExtSampleTable \(rs\.l (\d+)\)/.exec(asm)![1]!;
  const block = /IF\t0\t; move to pd structure!\n([\s\S]*?)\t\t\t\tENDC/.exec(asm)![1]!;
  return '\t\t\t\trsreset\npd_VirtInstTable\trs.l\t31\npd_ExtSampleTable\trs.l\t' + ext + '\n' + block + '\n';
}

describe('exemusic16.asm assembles inside a player (stub player-data structure)', () => {
  for (const c of AKGEN_CASES) {
    it.skipIf(needsCorpus(c.name))(`${c.name}`, async () => {
      const f = frozenText('unz', c.name);
      if (f.asm === undefined) return;
      const res = await assembleM68k(unzPrelude(f.asm) + f.asm, { format: 'bin' });
      expect(res.ok, res.error).toBe(true);
      expect(res.bytes!.length).toBeGreaterThan(0);
    });
  }
});

describe('aklang2asm 1.23 refusals', () => {
  const badFormula = (): Patch => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.name = 'bad'; ins.sampleLength = 1000;
    ins.slots = [{ ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula: 't*' }];
    return p;
  };
  it('a bytebeat formula that does not parse: every generator refuses (1.23 exits with an error)', () => {
    expect(() => emitAkGenerate(badFormula())).toThrow();
    expect(() => emitAkGenerateUnz(badFormula())).toThrow();
    expect(() => emitArmGenerate(badFormula())).toThrow(/-arm: bytebeat formula/);
  });
  it('the ARM header names the script it was generated from (V1.5 passes script.txt)', () => {
    expect(emitArmGenerate(emptyPatch())).toContain("; Input Aklang script = 'script.txt'\n");
    expect(emitArmGenerate(emptyPatch(), 'x.txt')).toContain("; Input Aklang script = 'x.txt'\n");
  });
});
