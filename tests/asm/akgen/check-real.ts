// CLI: PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/check-real.ts
// Sweep every patch we have — the AmigaKlang example corpus, loctro, the real
// corpus and the V1.5 verification set — through the oracle (aklang2asm 1.23
// under mono → vasm) and compare emitAkGenerate's asm TEXT and assembled BYTES.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp } from '../../../src/fileio/akp';
import { asmBinFromPatch } from '../../../groundtruth/harness/asm-bin';
import { emitAkGenerate } from '../../../src/asm/akgen';
import { assembleM68k } from '../../../src/asm/vasm';
import { corpusDir, loctroFixture, v15VerificationDir } from '../../../tools/external-paths';

const REAL = join(import.meta.dirname, '..', '..', '..', 'groundtruth', 'corpus', 'real');
const akpIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.akp')).sort().map((f) => join(dir, f)).filter((f) => statSync(f).size > 0)
    : [];

async function main() {
  const files = [...akpIn(corpusDir()), ...(existsSync(loctroFixture()) ? [loctroFixture()] : []), ...akpIn(REAL), ...akpIn(v15VerificationDir())];
  let matched = 0;
  const problems: string[] = [];
  for (const f of files) {
    const name = f.split('/').pop()!;
    const patch = parseAkp(new Uint8Array(readFileSync(f)));
    let mineAsm: string;
    try { mineAsm = emitAkGenerate(patch).replace(/\r\n/g, '\n'); } catch (e) { problems.push(`${name}: emitter: ${(e as Error).message}`); continue; }
    const oracle = await asmBinFromPatch(patch);
    if (!oracle.ok) { problems.push(`${name}: oracle: ${oracle.error}`); continue; }
    const want = oracle.asm!.replace(/\r\n/g, '\n');
    if (mineAsm !== want) {
      const a = mineAsm.split('\n'), b = want.split('\n');
      const i = a.findIndex((l, k) => l !== b[k]);
      problems.push(`${name}: text line ${i + 1}: got ${JSON.stringify(a[i])} want ${JSON.stringify(b[i])}`);
      continue;
    }
    const mine = await assembleM68k(mineAsm, { format: 'bin' });
    const ob = oracle.bytes!, mb = mine.bytes ?? new Uint8Array(0);
    if (!mine.ok || ob.length !== mb.length || ob.some((v, i) => v !== mb[i])) { problems.push(`${name}: bytes differ`); continue; }
    matched++;
  }
  console.log(`${matched}/${files.length} patches identical (text + bytes)`);
  for (const p of problems) console.log('  ' + p);
  if (problems.length) process.exit(1);
}
main();
