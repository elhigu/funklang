// CLI: PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/check-real.ts [--target 68k|unz|arm|all] [--fuzz N]
// Sweep every patch we have — the AmigaKlang example corpus, loctro, the real
// corpus and the V1.5 verification set — through the oracle (aklang2asm 1.23
// under mono) and compare funklang's generators:
//   68k  emitAkGenerate      asm TEXT + assembled BYTES (vasm)
//   unz  emitAkGenerateUnz   `-unz` TEXT (exemusic16.asm)
//   arm  emitArmGenerate     `-arm` TEXT (arcmusic.asm)
// --fuzz N adds N seeded random patches (fuzz.ts) that pass the editor's checks (V1.5 CanExport).
// Where 1.23 refuses a patch (e.g. a bytebeat formula it cannot parse), the port must refuse it too.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp, serializeAkp } from '../../../src/fileio/akp';
import { patchSlotErrors } from '../../../src/patch/validation';
import { fuzzPatch } from './fuzz';
import { asmBinFromPatch, aklang2asmText } from '../../../groundtruth/harness/asm-bin';
import { emitAkGenerate, emitAkGenerateUnz, emitArmGenerate } from '../../../src/asm/akgen';
import { assembleM68k } from '../../../src/asm/vasm';
import { corpusDir, loctroFixture, v15VerificationDir, v15FormatFixturesDir } from '../../../tools/external-paths';
import type { Patch } from '../../../src/patch/types';

const REAL = join(import.meta.dirname, '..', '..', '..', 'groundtruth', 'corpus', 'real');
const akpIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0)
    : [];
const ti = process.argv.indexOf('--target');
const only = ti > 0 ? process.argv[ti + 1]! : 'all';
const fi = process.argv.indexOf('--fuzz');
const fuzz = fi > 0 ? Number.parseInt(process.argv[fi + 1]!, 10) : 0;

type Target = '68k' | 'unz' | 'arm';
interface Outcome { asm?: string; bytes?: Uint8Array; refused?: string }

const lf = (s: string): string => s.replace(/\r\n/g, '\n');

async function mine(t: Target, p: Patch): Promise<Outcome> {
  let asm: string;
  try {
    asm = lf(t === '68k' ? emitAkGenerate(p) : t === 'unz' ? emitAkGenerateUnz(p) : emitArmGenerate(p));
  } catch (e) { return { refused: (e as Error).message }; }
  if (t !== '68k') return { asm };
  const r = await assembleM68k(asm, { format: 'bin' });
  return r.ok ? { asm, bytes: r.bytes! } : { asm, refused: `vasm: ${r.error}` };
}

async function oracle(t: Target, p: Patch): Promise<Outcome> {
  if (t === '68k') {
    const o = await asmBinFromPatch(p);
    if (o.ok) return { asm: lf(o.asm!), bytes: o.bytes! };
    return o.asm !== undefined ? { asm: lf(o.asm), refused: o.error ?? '?' } : { refused: o.error ?? '?' };
  }
  const o = aklang2asmText(p, t === 'unz' ? '-unz' : '-arm');
  return o.ok ? { asm: lf(o.asm!) } : { refused: o.error ?? '?' };
}

/** Text first (also when 1.23's asm then fails to assemble, which vasm reports for both),
 *  then refusal agreement, then the bytes. */
function compare(m: Outcome, o: Outcome): string | null {
  if (m.asm !== undefined && o.asm !== undefined && m.asm !== o.asm) {
    const a = m.asm.split('\n'), b = o.asm.split('\n');
    const i = a.findIndex((l, k) => l !== b[k]);
    return `text line ${i + 1}: got ${JSON.stringify(a[i])} want ${JSON.stringify(b[i])}`;
  }
  if (m.refused !== undefined || o.refused !== undefined) {
    if (m.refused !== undefined && o.refused !== undefined) return null;
    return `emitter ${m.refused !== undefined ? `refused (${m.refused})` : 'accepted'}, oracle ${o.refused !== undefined ? `refused (${o.refused})` : 'accepted'}`;
  }
  if (o.bytes && (!m.bytes || m.bytes.length !== o.bytes.length || m.bytes.some((v, i) => v !== o.bytes![i]))) return 'bytes differ';
  return null;
}

async function main() {
  const files = [...akpIn(corpusDir()), ...(existsSync(loctroFixture()) ? [loctroFixture()] : []), ...akpIn(REAL), ...akpIn(v15VerificationDir()),
    ...akpIn(v15FormatFixturesDir())];
  const patches: { name: string; patch: () => Patch }[] = files.map((f) => ({
    name: f.split('/').pop()!, patch: () => parseAkp(new Uint8Array(readFileSync(f))),
  }));
  let fuzzSkipped = 0;
  for (let seed = 1; seed <= fuzz; seed++) {
    const p = parseAkp(serializeAkp(fuzzPatch(seed)));
    if (patchSlotErrors(p).length > 0) { fuzzSkipped++; continue; }
    patches.push({ name: `fuzz#${seed}`, patch: () => p });
  }
  const targets: Target[] = only === 'all' ? ['68k', 'unz', 'arm'] : [only as Target];
  const matched: Record<Target, number> = { '68k': 0, unz: 0, arm: 0 };
  const refusedBoth: Record<Target, number> = { '68k': 0, unz: 0, arm: 0 };
  const problems: string[] = [];
  for (const { name, patch: load } of patches) {
    const patch = load();
    for (const t of targets) {
      const m = await mine(t, patch);
      const o = await oracle(t, patch);
      const diff = compare(m, o);
      if (diff) { problems.push(`${t} ${name}: ${diff}`); continue; }
      matched[t]++;
      if (o.refused !== undefined) refusedBoth[t]++;
    }
  }
  for (const t of targets) {
    console.log(`${t}: ${matched[t]}/${patches.length} patches identical${t === '68k' ? ' (text + bytes)' : ' (text)'}` +
      (refusedBoth[t] ? `, of which ${refusedBoth[t]} refused by both (or, 68k, identical text vasm rejects)` : ''));
  }
  if (fuzz) console.log(`(${patches.length - files.length} of them random, --fuzz ${fuzz}; ${fuzzSkipped} random patches skipped: editor errors)`);
  for (const p of problems) console.log('  ' + p);
  if (problems.length) process.exit(1);
}
main();
