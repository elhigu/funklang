// The dan-script (script.txt) funklang feeds aklang2asm must be exactly what
// AmigaKlang V1.5 writes (ExeCreator.BuildScript) for the same patch file.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp } from '../../src/fileio/akp';
import { emitDanScript } from '../../src/codegen/emit-inst';
import { emptyPatch } from '../../src/patch/types';
import { refScriptV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { corpusDir, loctroFixture, hasCorpus, hasLoctro, v15VerificationDir } from '../../tools/external-paths';

const akpIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0)
    : [];

const enabled = hasRefrenderV15() && hasCorpus();
const files: string[] = [];
if (enabled) {
  files.push(...akpIn(corpusDir()));
  if (hasLoctro()) files.push(loctroFixture());
  files.push(...akpIn(join(import.meta.dirname, '..', '..', 'groundtruth', 'corpus', 'real')));
  files.push(...akpIn(v15VerificationDir()));
  files.push(...v15FormatFixtures('.akp')); // V1.5-written: 12 imports, ADPCM flags, sections
}

/** Ops funklang does not emit yet: vocoder (never), samplemixer / bytebeat (Phase 3). */
const usesUnemittedOp = (path: string): boolean =>
  parseAkp(new Uint8Array(readFileSync(path))).instruments.some((i) => i.slots.some((s) => s.fn >= 24 && s.fn <= 26));

describe.skipIf(!enabled)('emitDanScript equals AmigaKlang V1.5 BuildScript', () => {
  for (const f of files) {
    // V1.5 writes `vN = vocoder` with no arguments (an upstream quirk); funklang
    // does not support vocoder and refuses to emit it. samplemixer / bytebeat
    // statements arrive with those ops (Phase 3).
    it.skipIf(usesUnemittedOp(f))(f.split('/').pop()!, () => {
      const want = refScriptV15(f).split('\r\n');
      const got = emitDanScript(parseAkp(new Uint8Array(readFileSync(f)))).split('\r\n');
      const i = want.findIndex((l, k) => l !== got[k]);
      expect(i === -1 && got.length === want.length ? 'identical' : `line ${i + 1}: got ${JSON.stringify(got[i])} want ${JSON.stringify(want[i])}`).toBe('identical');
    });
  }
});

describe('emitDanScript imports line (V1.5 BuildScript)', () => {
  it('lists 8 lengths without the import extensions', () => {
    const p = emptyPatch();
    p.importedSamples[2]!.data = new Int8Array(5);
    expect(emitDanScript(p).split('\r\n')[0]).toBe('0, 0, 5, 0, 0, 0, 0, 0');
  });

  it('lists 12 lengths when slot 9-12 is used, with an `a` suffix on ADPCM slots that hold data', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(7);
    p.importedSamples[0]!.adpcm = true;
    p.importedSamples[4]!.adpcm = true; // flag on an empty slot: no suffix
    p.importedSamples[10]!.data = new Int8Array(300);
    expect(emitDanScript(p).split('\r\n')[0]).toBe('7a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 300, 0');
  });

  it('a renamed empty slot 9 also switches to 12 lengths', () => {
    const p = emptyPatch();
    p.importedSamples[8]!.name = 'mine';
    expect(emitDanScript(p).split('\r\n')[0]).toBe('0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0');
  });
});
