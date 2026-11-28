// funklang/groundtruth/tools/gen-verification-patches.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serializeAkp } from '../../src/fileio/akp';
import { VERIFICATION_PATCHES } from './verification-patches';

const OUT = join(import.meta.dirname, '..', 'fixtures');

mkdirSync(OUT, { recursive: true });
for (const [id, p] of Object.entries(VERIFICATION_PATCHES)) {
  writeFileSync(join(OUT, `${id}.akp`), serializeAkp(p));
}
console.log(`wrote ${Object.keys(VERIFICATION_PATCHES).length} patches to ${OUT}`);
