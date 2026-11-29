// CLI: PATH=<mono>/bin:$PATH npx tsx tests/asm/akgen/freeze.ts [--target 68k|unz|arm|all] [--force]
// Captures the ORACLE (aklang2asm 1.23 under mono) output for every case in cases.ts:
//   68k  → fixtures/<case>.json      asm TEXT (CRLF → LF) + vasm .bin bytes (base64)
//   unz  → fixtures/unz/<case>.json  `-unz` TEXT (exemusic16.asm), or { error } if 1.23 refuses
//   arm  → fixtures/arm/<case>.json  `-arm` TEXT (arcmusic.asm), or { error } if 1.23 refuses
// The committed vitest then verifies the emitters against them WITHOUT mono. Without
// --force it refuses to freeze a case funklang's emitter does not already match. Each
// target rewrites only its own files.
import { writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AKGEN_CASES } from './cases';
import { asmBinFromPatch, aklang2asmText } from '../../../groundtruth/harness/asm-bin';
import { emitAkGenerate, emitAkGenerateUnz, emitArmGenerate } from '../../../src/asm/akgen';
import { assembleM68k } from '../../../src/asm/vasm';
import type { Patch } from '../../../src/patch/types';

const DIR = join(import.meta.dirname, 'fixtures');
const force = process.argv.includes('--force');
const ti = process.argv.indexOf('--target');
const target = ti > 0 ? process.argv[ti + 1]! : 'all';

/** Clear `dir`'s *.json (only), keep its subfolders. */
function clearJson(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (f.endsWith('.json')) rmSync(join(dir, f));
}

async function freeze68k(): Promise<void> {
  clearJson(DIR);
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
    console.log(`froze 68k ${name}: ${ob.length} bytes, ${asm.split('\n').length} asm lines`);
  }
}

function freezeText(t: 'unz' | 'arm', emit: (p: Patch) => string): void {
  const dir = join(DIR, t);
  clearJson(dir);
  for (const { name, patch } of AKGEN_CASES) {
    const p = patch();
    const oracle = aklang2asmText(p, t === 'unz' ? '-unz' : '-arm');
    const asm = oracle.ok ? oracle.asm!.replace(/\r\n/g, '\n') : undefined;
    if (!force) {
      let mine: string | undefined;
      try { mine = emit(p).replace(/\r\n/g, '\n'); } catch { mine = undefined; }
      if (mine !== asm) throw new Error(`mine != oracle for ${t} ${name} (refusing to freeze a mismatch; --force to override)`);
    }
    writeFileSync(join(dir, `${name}.json`),
      JSON.stringify(asm !== undefined ? { name, asm } : { name, error: oracle.error }, null, 0) + '\n');
    console.log(`froze ${t} ${name}: ${asm !== undefined ? `${asm.split('\n').length} asm lines` : 'refused'}`);
  }
}

async function main() {
  if (target === '68k' || target === 'all') await freeze68k();
  if (target === 'unz' || target === 'all') freezeText('unz', emitAkGenerateUnz);
  if (target === 'arm' || target === 'all') freezeText('arm', (p) => emitArmGenerate(p));
}
main();
