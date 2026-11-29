// Patch → m68k .bin via the ASM path: emitDanScript → Aklang2Asm (the author's
// generator, run under mono) → vasm-WASM. Deterministic and much smaller than the
// gcc-C build (hand-optimised asm), so its byte count is the EXACT ship size.
//
// Needs `mono` on PATH (Aklang2Asm is a .NET assembly). vasm runs as WASM (no host
// tool). Run e.g.:
//   nix-shell -p mono --run 'npx tsx groundtruth/harness/asm-bin.ts <patch.akp>'
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Patch } from '../../src/patch/types';
import { emitDanScript } from '../../src/codegen/emit-inst';
import { assembleM68k } from '../../src/asm/vasm';
import { aklang2asmV123Exe } from '../../tools/external-paths';

// The oracle is aklang2asm 1.23, shipped with AmigaKlang V1.5.
const AKLANG2ASM = aklang2asmV123Exe();

export interface AsmBinResult {
  ok: boolean;
  /** The generated m68k assembly (Aklang2Asm output). */
  asm?: string;
  /** Assembled relocatable .bin bytes. */
  bytes?: Uint8Array;
  error?: string;
}

/** Patch → Dan-script → Aklang2Asm (mono) → asm → vasm-WASM → .bin. */
export async function asmBinFromPatch(patch: Patch): Promise<AsmBinResult> {
  const dir = mkdtempSync(join(tmpdir(), 'akasm-'));
  const scriptPath = join(dir, 'script.txt');
  const asmPath = join(dir, 'out.asm');
  writeFileSync(scriptPath, emitDanScript(patch));
  try {
    execFileSync('mono', [AKLANG2ASM, scriptPath, asmPath, '-pf'], { stdio: 'pipe' });
  } catch (e) {
    return { ok: false, error: `Aklang2Asm failed: ${(e as Error).message?.slice(0, 200)}` };
  }
  const asm = readFileSync(asmPath, 'utf8');
  const r = await assembleM68k(asm, { format: 'bin' });
  if (!r.ok) return { ok: false, asm, error: r.error ?? 'vasm failed' };
  return { ok: true, asm, bytes: r.bytes! };
}

export interface AsmTextResult {
  ok: boolean;
  /** The generated assembly text. */
  asm?: string;
  error?: string;
}

/** Patch → Dan-script → Aklang2Asm 1.23 with `-unz` (exemusic16.asm) or `-arm` (arcmusic.asm),
 *  run as V1.5's batch files do: in the script's folder, with the relative `script.txt` (the
 *  ARM header prints that argument). Text only — neither output assembles standalone. */
export function aklang2asmText(patch: Patch, flag: '-unz' | '-arm'): AsmTextResult {
  const dir = mkdtempSync(join(tmpdir(), 'akasm-'));
  writeFileSync(join(dir, 'script.txt'), emitDanScript(patch));
  try {
    execFileSync('mono', [AKLANG2ASM, 'script.txt', 'out.asm', flag], { stdio: 'pipe', cwd: dir, input: '' });
  } catch (e) {
    return { ok: false, error: `Aklang2Asm ${flag} failed: ${(e as Error).message?.slice(0, 200)}` };
  }
  if (!existsSync(join(dir, 'out.asm'))) return { ok: false, error: `Aklang2Asm ${flag} wrote no output` };
  return { ok: true, asm: readFileSync(join(dir, 'out.asm'), 'utf8') };
}

// CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) { console.error('usage: asm-bin.ts <patch.akp>'); process.exit(1); }
  const { parseAkp } = await import('../../src/fileio/akp');
  const patch = parseAkp(new Uint8Array(readFileSync(file)));
  const r = await asmBinFromPatch(patch);
  if (!r.ok) { console.error(r.error); process.exit(1); }
  console.log(`${file}: asm .bin = ${r.bytes!.length} bytes (${r.asm!.split('\n').length} asm lines)`);
}
