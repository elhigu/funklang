// The dan-script (script.txt) funklang feeds aklang2asm must be exactly what
// AmigaKlang V1.5 writes (ExeCreator.BuildScript) for the same patch file.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp } from '../../src/fileio/akp';
import { emitDanScript } from '../../src/codegen/emit-inst';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import { rowLength, noteStep } from '../../src/dsp/sequencer';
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

/** vocoder: funklang never emits it. */
const usesUnemittedOp = (path: string): boolean =>
  parseAkp(new Uint8Array(readFileSync(path))).instruments.some((i) => i.slots.some((s) => s.fn === 24));

describe.skipIf(!enabled)('emitDanScript equals AmigaKlang V1.5 BuildScript', () => {
  for (const f of files) {
    // V1.5 writes `vN = vocoder` with no arguments (an upstream quirk); funklang
    // does not support vocoder and refuses to emit it.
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

describe('emitDanScript samplemixer / bytebeat (V1.5 BuildScript)', () => {
  it('bytebeat(gain, compact formula) with a constant or a variable gain', () => {
    const p = emptyPatch();
    const ins = p.instruments[0]!;
    ins.name = 'bb'; ins.sampleLength = 1000;
    ins.slots = [
      { ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula: ' t * (t>>5 | t>>8) ' },
      { ...emptySlot(), fn: 26, outVar: 2, gain: 3, gainVal: 50, formula: 't>>2' },
    ];
    const lines = emitDanScript(p).split('\r\n');
    expect(lines[3]).toBe('v1 = bytebeat(128, t*(t>>5|t>>8));');
    expect(lines[4]).toBe('v2 = bytebeat(v3, t>>2);');
  });

  it('samplemixer(slot, rowLength, n, {row, track, source, step, volume} × n)', () => {
    const p = emptyPatch();
    p.instruments[0]!.sampleLength = 100;
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 100, gainVal: 64 }];
    const ins = p.instruments[1]!;
    ins.name = 'mix'; ins.sampleLength = 1000;
    ins.slots = [{ ...emptySlot(), fn: 4, outVar: 2 }, { ...emptySlot(), fn: 25, outVar: 1, gainVal: 19 }];
    p.patterns[3]!.speed = 2;
    p.patterns[3]!.rows[0]![1] = { note: 25, instrument: 1, volume: 64 };
    p.patterns[3]!.rows[5]![1] = { note: 13, instrument: 0, volume: 9 };
    p.patterns[3]!.rows[6]![3] = { note: 1, instrument: 2, volume: 64 };
    const line = emitDanScript(p).split('\r\n').find((l) => l.includes('samplemixer'));
    expect(line).toBe(`v1 = samplemixer(1, ${rowLength(2)}, 3, 0, 1, 0, 65536, 64, 5, 1, 0, 32768, 9, 6, 3, -1, ${noteStep(1)}, 64);`);
  });
});
