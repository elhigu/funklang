// The C export, compiled natively: for every patch — the corpus, the V1.5
// verification patches, the V1.5 file-format fixtures (bytebeat, mixer, ADPCM,
// imports 9–12), funklang's real fixtures, the bundled examples and seeded random
// patches — the exported files are compiled with the host C compiler
// (-std=c99 -pedantic -Werror), run, and every instrument's `.raw` must equal
// funklang's bit-exact render, every `.wav` V1.5's "Export all WAVs" file. When
// the V1.5 oracle is built (npm run oracle:build) the real V1.5 renderer is the
// arbiter: where funklang's preview itself differs from V1.5 (found by wide fuzz
// runs, C_EXPORT_FUZZ=400: sh with a varying step, reverb with a gain over 128)
// the C must equal V1.5, and the case is listed in the coverage line.
//
// Without a C compiler the sweep skips and the frozen checksums guard instead:
// the generated files and the engine's render must still be what was verified
// (tests/codegen/fixtures/c-export-checksums.json; refreeze with
// UPDATE_C_CHECKSUMS=1 after a green run WITH a compiler).
import { describe, it, expect, beforeAll } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAkp, serializeAkp } from '../../src/fileio/akp';
import { renderPatch } from '../../src/dsp/engine';
import { cExportFiles, cExportRefusal } from '../../src/codegen/c-export';
import { allInstrumentWavs, instrumentNumber, safeFileName } from '../../src/codegen/wav';
import type { Patch } from '../../src/patch/types';
import { fuzzPatch } from '../asm/akgen/fuzz';
import { refRenderV15, hasRefrenderV15, v15FormatFixtures } from '../_helpers/refrender-v15';
import { ccBin, corpusDir, loctroFixture, hasLoctro, v15VerificationDir } from '../../tools/external-paths';

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, '..', '..');
const CHECKSUMS = join(import.meta.dirname, 'fixtures', 'c-export-checksums.json');
const FUZZ = Number(process.env.C_EXPORT_FUZZ ?? 60); // seeded random patches (C_EXPORT_FUZZ=N for more)
const CC = ccBin();
const UPDATE = process.env.UPDATE_C_CHECKSUMS === '1';

const sha = (...parts: (Uint8Array | string)[]): string => {
  const h = createHash('sha256');
  for (const p of parts) h.update(typeof p === 'string' ? Buffer.from(p, 'utf8') : p);
  return h.digest('hex');
};

const akpIn = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f))
    .filter((f) => statSync(f).size > 0) : [];

interface Case { key: string; path?: string; load: () => Patch }
const cases: Case[] = [];
const fromFiles = (set: string, files: string[]): void => {
  for (const f of files) cases.push({ key: `${set}/${f.split('/').pop()}`, path: f, load: () => parseAkp(new Uint8Array(readFileSync(f))) });
};
fromFiles('corpus', akpIn(corpusDir()));
if (hasLoctro()) fromFiles('loctro', [loctroFixture()]);
fromFiles('real', akpIn(join(ROOT, 'groundtruth', 'corpus', 'real')));
fromFiles('v15-verification', akpIn(v15VerificationDir()));
fromFiles('v15-format', v15FormatFixtures('.akp'));
fromFiles('examples', akpIn(join(ROOT, 'public', 'examples', 'patches')));
for (let seed = 1; seed <= FUZZ; seed++) {
  cases.push({ key: `fuzz/${seed}`, load: () => parseAkp(serializeAkp(fuzzPatch(seed))) });
}

/** The patch-specific files (the framework is checked once). */
const FRAMEWORK = new Set(['README.txt', 'Makefile', 'main.c', 'synth.c', 'synthnodes.h']);
const patchFilesSha = (files: { name: string; bytes: Uint8Array }[]): string =>
  sha(...files.filter((f) => !FRAMEWORK.has(f.name)).flatMap((f) => [f.name, '\0', f.bytes]));
const renderSha = (patch: Patch, rendered: (Int8Array | null)[]): string =>
  sha(...patch.instruments.map((ins, i) => (ins.sampleLength > 0 ? ((b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength))(rendered[i] ?? new Int8Array(0)) : new Uint8Array(0))));

interface Frozen { framework: Record<string, string>; patches: Record<string, { files: string; render: string }> }
const frozen: Frozen = existsSync(CHECKSUMS)
  ? JSON.parse(readFileSync(CHECKSUMS, 'utf8')) as Frozen : { framework: {}, patches: {} };

describe('C export · frozen checksums (the files verified by the native sweep)', () => {
  it('the framework files are the verified ones', () => {
    const now = Object.fromEntries(cExportFiles(cases[cases.length - 1]!.load())
      .filter((f) => FRAMEWORK.has(f.name)).map((f) => [f.name, sha(f.bytes)]));
    if (UPDATE) { frozen.framework = now; return; }
    expect(now).toEqual(frozen.framework);
  });
  for (const c of cases) {
    it(`${c.key}: generated files and render as verified`, (ctx) => {
      const patch = c.load();
      if (cExportRefusal(patch)) return;
      const entry = frozen.patches[c.key];
      if (!entry && !UPDATE) { ctx.skip(); return; }
      const now = { files: patchFilesSha(cExportFiles(patch)), render: renderSha(patch, renderPatch(patch).map((r) => r?.bytes ?? null)) };
      if (UPDATE) return;
      expect(now).toEqual(entry);
    });
  }
});

interface Built { patch: Patch; out?: string; error?: string; refused?: string }

describe.skipIf(!CC)('C export · compiled natively, bit-exact with the V1.5 render', () => {
  const built = new Map<string, Built>();
  const work = CC ? mkdtempSync(join(tmpdir(), 'funklang-c-')) : '';

  beforeAll(async () => {
    const queue = [...cases];
    const worker = async (): Promise<void> => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const patch = c.load();
        const refused = cExportRefusal(patch);
        if (refused) { built.set(c.key, { patch, refused }); continue; }
        const dir = join(work, c.key.replace(/[^\w.-]+/g, '_'));
        mkdirSync(join(dir, 'out'), { recursive: true });
        for (const f of cExportFiles(patch)) writeFileSync(join(dir, f.name), f.bytes);
        try {
          await run(CC!, ['-std=c99', '-pedantic', '-Wall', '-Wextra', '-Werror', '-O1', '-o', 'render', 'main.c'], { cwd: dir });
          await run(join(dir, 'render'), ['-o', 'out'], { cwd: dir });
          built.set(c.key, { patch, out: join(dir, 'out') });
        } catch (e) {
          const err = e as { stderr?: string; message: string };
          built.set(c.key, { patch, error: (err.stderr || err.message).slice(0, 4000) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, cpus().length) }, worker));
  }, 900_000);

  const oracle = hasRefrenderV15();
  const oracleDir = CC && oracle ? mkdtempSync(join(tmpdir(), 'funklang-c-oracle-')) : '';
  let matched = 0;
  let instruments = 0;
  const deviations: string[] = [];

  for (const c of cases) {
    it(`${c.key}`, () => {
      const b = built.get(c.key)!;
      expect(b.error, 'compile / run').toBeUndefined();
      if (b.refused) return;
      const { patch } = b;
      const mine = renderPatch(patch).map((r) => r?.bytes ?? null);
      let ref: Int8Array[] | null = null;
      if (oracle) {
        let path = c.path;
        if (!path) { path = join(oracleDir, `${c.key.replace(/\W+/g, '_')}.akp`); writeFileSync(path, serializeAkp(patch)); }
        ref = refRenderV15(path);
      }
      const hex = (a: Int8Array): string => sha(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
      const got: (Int8Array | null)[] = [];
      for (let i = 0; i < 31; i++) {
        const ins = patch.instruments[i]!;
        if (ins.sampleLength <= 0) { got.push(null); continue; }
        const file = join(b.out!, `AmigaKlang ${instrumentNumber(i)} ${safeFileName(ins.name)}.raw`);
        const out = new Int8Array(readFileSync(file));
        got.push(out);
        if (ref && hex(mine[i]!) !== hex(ref[i]!)) {
          // funklang's preview engine itself differs from V1.5 here: V1.5 is the arbiter.
          deviations.push(`${c.key} instr ${i}`);
          expect({ i, v15: hex(out) }).toEqual({ i, v15: hex(ref[i]!) });
        } else {
          expect({ i, sha: hex(out) }).toEqual({ i, sha: hex(mine[i]!) });
        }
        instruments++;
      }
      const wavs = allInstrumentWavs(patch, got);
      const gotWavs = readdirSync(b.out!).filter((f) => f.endsWith('.wav')).sort();
      expect(gotWavs).toEqual(wavs.map((w) => w.name).sort());
      for (const w of wavs) expect(sha(readFileSync(join(b.out!, w.name))), w.name).toBe(sha(w.bytes));
      matched++;
      if (UPDATE) {
        frozen.patches[c.key] = { files: patchFilesSha(cExportFiles(patch)), render: renderSha(patch, got) };
      }
    });
  }

  it('coverage', () => {
    const refused = [...built.values()].filter((b) => b.refused).length;
    console.log(`C export native sweep: ${matched}/${cases.length - refused} patches, ${instruments} instruments bit-exact` +
      `${oracle ? ' (also against the V1.5 oracle)' : ''}; ${refused} refused (vocoder)` +
      `${deviations.length ? `; funklang's preview differs from V1.5 (C follows V1.5): ${deviations.join(', ')}` : ''}`);
    if (UPDATE && matched === cases.length - refused) {
      writeFileSync(CHECKSUMS, `${JSON.stringify(frozen, null, 1)}\n`);
    }
    if (work) rmSync(work, { recursive: true, force: true });
    expect(matched).toBe(cases.length - refused);
  });
});
