// The dan-script (script.txt) funklang feeds aklang2asm must be exactly what
// AmigaKlang V1.5 writes (ExeCreator.BuildScript) for the same patch file.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp } from '../../src/fileio/akp';
import { emitDanScript } from '../../src/codegen/emit-inst';
import { refScriptV15, hasRefrenderV15 } from '../_helpers/refrender-v15';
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
}

const usesVocoder = (path: string): boolean =>
  parseAkp(new Uint8Array(readFileSync(path))).instruments.some((i) => i.slots.some((s) => s.fn === 24));

describe.skipIf(!enabled)('emitDanScript equals AmigaKlang V1.5 BuildScript', () => {
  for (const f of files) {
    // V1.5 writes `vN = vocoder` with no arguments (an upstream quirk); funklang
    // does not support vocoder and refuses to emit it.
    it.skipIf(usesVocoder(f))(f.split('/').pop()!, () => {
      const want = refScriptV15(f).split('\r\n');
      const got = emitDanScript(parseAkp(new Uint8Array(readFileSync(f)))).split('\r\n');
      const i = want.findIndex((l, k) => l !== got[k]);
      expect(i === -1 && got.length === want.length ? 'identical' : `line ${i + 1}: got ${JSON.stringify(got[i])} want ${JSON.stringify(want[i])}`).toBe('identical');
    });
  }
});
