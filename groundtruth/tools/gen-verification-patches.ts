// funklang/groundtruth/tools/gen-verification-patches.ts
//   npx tsx groundtruth/tools/gen-verification-patches.ts           → P01..P07 into groundtruth/fixtures
//   npx tsx groundtruth/tools/gen-verification-patches.ts --set v15 → V1.5 set into v15VerificationDir()
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serializeAkp } from '../../src/fileio/akp';
import { VERIFICATION_PATCHES, V15_VERIFICATION_PATCHES } from './verification-patches';
import { v15VerificationDir } from '../../tools/external-paths';

const v15 = process.argv.includes('--set') && process.argv[process.argv.indexOf('--set') + 1] === 'v15';
const OUT = v15 ? v15VerificationDir() : join(import.meta.dirname, '..', 'fixtures');
const set: Record<string, unknown> = v15 ? V15_VERIFICATION_PATCHES : VERIFICATION_PATCHES;

mkdirSync(OUT, { recursive: true });
for (const [id, p] of Object.entries(set)) {
  const patch = typeof p === 'function' ? (p as () => Parameters<typeof serializeAkp>[0])() : (p as Parameters<typeof serializeAkp>[0]);
  writeFileSync(join(OUT, `${id}.akp`), serializeAkp(patch));
}
console.log(`wrote ${Object.keys(set).length} patches to ${OUT}`);
