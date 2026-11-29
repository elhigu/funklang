// CLI: PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/freeze.ts [--force]
// Captures the ORACLE (aklang2asm 1.23 under mono, then vasm) output for every
// case in cases.ts into fixtures/*.json: the asm TEXT (CRLF → LF) and the .bin
// bytes (base64). The committed vitest then verifies emitAkGenerate against
// both WITHOUT mono. Without --force it refuses to freeze a case funklang's
// emitter does not already match.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AKGEN_CASES } from './cases';
import { asmBinFromPatch } from '../../../groundtruth/harness/asm-bin';
import { emitAkGenerate } from '../../../src/asm/akgen';
import { assembleM68k } from '../../../src/asm/vasm';

const DIR = join(import.meta.dirname, 'fixtures');
const force = process.argv.includes('--force');

async function main() {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  for (const { name, patch } of AKGEN_CASES) {
    const p = patch();
    const oracle = await asmBinFromPatch(p);
    if (!oracle.ok) throw new Error(`oracle rejected ${name}: ${oracle.error}`);
    const asm = oracle.asm!.replace(/\r\n/g, '\n');
    if (!force) {
      const mine = await assembleM68k(emitAkGenerate(p), { format: 'bin' });
      const ob = oracle.bytes!, mb = mine.bytes ?? new Uint8Array(0);
      if (!mine.ok || ob.length !== mb.length || ob.some((v, i) => v !== mb[i]) || emitAkGenerate(p).replace(/\r\n/g, '\n') !== asm)
        throw new Error(`mine != oracle for ${name} (refusing to freeze a mismatch; --force to override)`);
    }
    const ob = oracle.bytes!;
    writeFileSync(join(DIR, `${name}.json`),
      JSON.stringify({ name, length: ob.length, base64: Buffer.from(ob).toString('base64'), asm }, null, 0) + '\n');
    console.log(`froze ${name}: ${ob.length} bytes, ${asm.split('\n').length} asm lines`);
  }
}
main();
