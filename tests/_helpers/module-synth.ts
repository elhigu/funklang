// Synthetic tracker modules for the "export samples into an existing module" tests —
// built in code (no tracker files in the repo), deterministic.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Deterministic xorshift32. */
export function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
}

/**
 * A 31-sample ProTracker module: `tag` at 1080 (`M.K.` / `M!K!` / anything), the given
 * order table, `patterns` patterns of random cells, sample headers with names / finetune /
 * volume / loops, and `sampleBytes` bytes of sample data after the patterns.
 */
export function buildMod(o: { tag?: string; orders?: number[]; patterns?: number; sampleBytes?: number; seed?: number; truncate?: number } = {}): Uint8Array {
  const r = rng(o.seed ?? 1);
  const orders = o.orders ?? [0, 1, 0, 2];
  const patterns = o.patterns ?? Math.max(...orders) + 1;
  const len = 1084 + patterns * 1024 + (o.sampleBytes ?? 3000);
  const m = new Uint8Array(len);
  const title = 'synthetic song';
  for (let i = 0; i < title.length; i++) m[i] = title.charCodeAt(i);
  for (let s = 0; s < 31; s++) {
    const b = 20 + 30 * s;
    const name = `smp ${s}`;
    for (let i = 0; i < name.length; i++) m[b + i] = name.charCodeAt(i);
    m[b + 22] = r() & 0xff; m[b + 23] = r() & 0xff; // length
    m[b + 24] = r() & 0x0f;                          // finetune
    m[b + 25] = r() % 65;                            // volume
    m[b + 26] = r() & 0x7f; m[b + 27] = r() & 0xff;  // loop start
    m[b + 28] = r() & 0x7f; m[b + 29] = r() & 0xff;  // loop length
  }
  m[950] = orders.length; m[951] = 127;
  orders.forEach((p, i) => { m[952 + i] = p; });
  const tag = o.tag ?? 'M.K.';
  for (let i = 0; i < 4; i++) m[1080 + i] = tag.charCodeAt(i);
  for (let i = 1084; i < len; i++) m[i] = r() & 0xff;
  return o.truncate ? m.subarray(0, o.truncate) : m;
}

export function writeTmp(bytes: Uint8Array, name: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'funklang-module-')), name);
  writeFileSync(path, bytes);
  return path;
}
