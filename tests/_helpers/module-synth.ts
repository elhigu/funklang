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

export interface XmSampleSpec { len?: number; loopStart?: number; loopLen?: number; volume?: number; type?: number; name?: string; headerSize?: number; dataBytes?: number }
export interface XmInstrumentSpec { name?: string; headerSize?: number; sampleHeaderSize?: number; samples?: XmSampleSpec[] }
export interface XmSpec {
  version?: number; headerSize?: number; channels?: number; title?: string;
  patterns?: { rows?: number; dataBytes?: number; headerLen?: number }[];
  instruments?: XmInstrumentSpec[];
  tail?: number; seed?: number; truncate?: number;
}

/** An Extended Module (FastTracker 2 .xm) with random pattern / sample data. */
export function buildXm(o: XmSpec = {}): Uint8Array {
  const r = rng(o.seed ?? 7);
  const parts: number[] = [];
  const u8 = (v: number): void => { parts.push(v & 0xff); };
  const u16 = (v: number): void => { u8(v); u8(v >> 8); };
  const u32 = (v: number): void => { u16(v); u16(v >>> 16); };
  const text = (s: string, n: number, pad = 0): void => { for (let i = 0; i < n; i++) u8(i < s.length ? s.charCodeAt(i) : pad); };
  const fill = (n: number): void => { for (let i = 0; i < n; i++) u8(r()); };
  const patterns = o.patterns ?? [{ rows: 64, dataBytes: 300 }, { rows: 32, dataBytes: 0 }];
  const instruments = o.instruments ?? [];
  text('Extended Module: ', 17);
  text(o.title ?? 'synthetic xm', 20);
  u8(0x1a);
  text('FastTracker v2.00', 20);
  u16(o.version ?? 0x0104);
  const headerSize = o.headerSize ?? 276;
  u32(headerSize);
  u16(patterns.length); u16(0); u16(o.channels ?? 8); u16(patterns.length); u16(instruments.length); u16(1); u16(5); u16(140);
  for (let i = 0; i < headerSize - 20; i++) u8(i < patterns.length ? i : 0);
  for (const p of patterns) {
    const hl = p.headerLen ?? 9;
    u32(hl); u8(0); u16(p.rows ?? 64); u16(p.dataBytes ?? 0);
    for (let i = 9; i < hl; i++) u8(0);
    fill(p.dataBytes ?? 0);
  }
  for (const ins of instruments) {
    const samples = ins.samples ?? [];
    const hs = ins.headerSize ?? (samples.length ? 263 : 29);
    const shs = ins.sampleHeaderSize ?? 40;
    u32(hs); text(ins.name ?? '', 22); u8(0); u16(samples.length);
    if (hs >= 33) u32(shs);
    for (let i = hs >= 33 ? 33 : 29; i < hs; i++) u8(r());
    for (const s of samples) {
      const bytes = s.dataBytes ?? (s.len ?? 0);
      const head: number[] = [];
      const h8 = (v: number): void => { head.push(v & 0xff); };
      const h32 = (v: number): void => { h8(v); h8(v >> 8); h8(v >> 16); h8(v >>> 24); };
      h32(bytes); h32(s.loopStart ?? 0); h32(s.loopLen ?? 0); h8(s.volume ?? 48); h8(-3); h8(s.type ?? 0); h8(80); h8(12); h8(0);
      const name = s.name ?? 'sample';
      for (let i = 0; i < 22; i++) h8(i < name.length ? name.charCodeAt(i) : 0);
      for (let i = 0; i < (s.headerSize ?? shs); i++) u8(head[i] ?? 0);
    }
    for (const s of samples) fill(s.dataBytes ?? (s.len ?? 0));
  }
  fill(o.tail ?? 0);
  const out = Uint8Array.from(parts);
  return o.truncate ? out.subarray(0, o.truncate) : out;
}
