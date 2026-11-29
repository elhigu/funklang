// src/codegen/xm.ts
//
// FastTracker 2 XM export, byte for byte AmigaKlang V1.5 `XmFile`
// (AmigaKlang.Core/XmFile.cs, "Export samples to XM (16 bit)"). The samples are the
// 16-bit wide render (`renderPatchWide`, V1.5 `Renderer.RenderWide`), delta-coded:
//   - new module (`NewModule`): 12 channels, one empty 64-row pattern, tempo 6 /
//     BPM 125, tracker name "AmigaKlang";
//   - into an existing XM 1.04 (`WithSamples`): the song, the instrument settings and
//     everything after the instruments stay; sample 1 of every instrument longer than
//     2 samples gets the new length, loop, 16-bit flag and data. Instruments are
//     added up to the highest used one; an instrument without samples gets V1.5's
//     263-byte header and a fresh sample header.
// C-3 of the Amiga sample is C-5 in an XM tracker (relative note 0, as V1.5).
import type { Patch } from '../patch/types';
import { renderPatchWide } from '../dsp/engine';
import { normalizeLoop } from './loop-norm';
import { ModuleFormatError } from './mod';
import { latin1Bytes } from './latin1';
import { usesLoopGenerator, highestInstrument } from '../patch/queries';

const ID = 'Extended Module: ';
const VERSION = 0x0104;

const u16 = (b: Uint8Array, o: number): number => {
  if (o < 0 || o + 2 > b.length) throw new RangeError('xm');
  return b[o]! | (b[o + 1]! << 8);
};
const u32 = (b: Uint8Array, o: number): number => {
  if (o < 0 || o + 4 > b.length) throw new RangeError('xm');
  return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
};
const put16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; };
const put32 = (b: Uint8Array, o: number, v: number): void => { put16(b, o, v); put16(b, o + 2, v >> 16); };

/** `Encoding.Latin1.GetBytes` padded / cut to `length` with spaces (V1.5 `PutText`). */
function putText(b: Uint8Array, o: number, text: string, length: number): void {
  const bytes = latin1Bytes(text ?? '');
  for (let i = 0; i < length; i++) b[o + i] = i < bytes.length ? bytes[i]! : 32;
}

/** V1.5 `Name`: 22 Latin-1 characters, trailing spaces / NULs trimmed. */
function nameAt(b: Uint8Array, o: number): string {
  if (b.length < o + 22) return '';
  return String.fromCharCode(...b.subarray(o, o + 22)).replace(/[ \0]+$/, '');
}

/** C# `checked((int)x)`: past int.MaxValue is an OverflowException (→ "damaged"). */
function checkedInt(v: number): number {
  if (v > 0x7fffffff) throw new RangeError('xm');
  return v;
}

function slice(b: Uint8Array, o: number, n: number): Uint8Array {
  if (o < 0 || n < 0 || o + n > b.length) throw new RangeError('xm');
  return b.slice(o, o + n);
}

/** V1.5 `XmFile.IsXm`: the id and version 1.04. */
export function isXm(xm: Uint8Array | null): boolean {
  if (!xm || xm.length < 80) return false;
  for (let i = 0; i < ID.length; i++) if (xm[i] !== ID.charCodeAt(i)) return false;
  return u16(xm, 58) === VERSION;
}

interface XmSample { header: Uint8Array; data: Uint8Array }
interface XmInstrument { header: Uint8Array; samples: XmSample[] }

/** V1.5 `XmFile.Parse`: where the instruments start, the instruments, where they end. */
function parse(xm: Uint8Array): { songEnd: number; instruments: XmInstrument[]; tail: number } {
  const instruments: XmInstrument[] = [];
  try {
    let o = 60 + checkedInt(u32(xm, 60));
    const patterns = u16(xm, 70);
    const count = u16(xm, 72);
    for (let i = 0; i < patterns; i++) o = checkedInt(o + checkedInt(u32(xm, o)) + u16(xm, o + 7));
    const songEnd = o;
    for (let j = 0; j < count; j++) {
      const size = u32(xm, o) | 0; // C# (int) cast: a huge size is negative → "unknown header"
      if (size < 29) throw new ModuleFormatError(`XM file: instrument ${j + 1} has an unknown header`);
      const ins: XmInstrument = { header: slice(xm, o, size), samples: [] };
      const n = u16(xm, o + 27);
      const sh = n > 0 ? u32(xm, o + 29) | 0 : 0;
      if (n > 0 && sh < 18) throw new ModuleFormatError(`XM file: instrument ${j + 1} has an unknown sample header`);
      o += size;
      for (let k = 0; k < n; k++, o += sh) ins.samples.push({ header: slice(xm, o, sh), data: new Uint8Array(0) });
      for (const s of ins.samples) {
        const len = u32(s.header, 0) | 0;
        s.data = slice(xm, o, len);
        o += len;
      }
      instruments.push(ins);
    }
    // (V1.5 would fail outside its parser with a song or instruments past the end.)
    if (songEnd > xm.length || o > xm.length) throw new RangeError('xm');
    return { songEnd, instruments, tail: o };
  } catch (e) {
    if (e instanceof ModuleFormatError) throw e;
    throw new ModuleFormatError('XM file is damaged or not supported');
  }
}

function newModule(): Uint8Array {
  const b = new Uint8Array(345);
  putText(b, 0, ID, ID.length);
  putText(b, 17, '', 20);
  b[37] = 26;
  putText(b, 38, 'AmigaKlang', 20);
  put16(b, 58, VERSION);
  put32(b, 60, 276);
  put16(b, 64, 1);    // song length
  put16(b, 66, 0);    // restart
  put16(b, 68, 12);   // channels
  put16(b, 70, 1);    // patterns
  put16(b, 72, 0);    // instruments
  put16(b, 74, 0);    // flags (Amiga frequency table)
  put16(b, 76, 6);    // tempo
  put16(b, 78, 125);  // BPM
  put32(b, 336, 9);   // the one pattern: header length 9, 64 rows, no data
  put16(b, 341, 64);
  put16(b, 343, 0);
  return b;
}

function instrumentHeader(name: string): Uint8Array {
  const b = new Uint8Array(263);
  put32(b, 0, 263); putText(b, 4, name, 22); put16(b, 27, 1); put32(b, 29, 40);
  return b;
}

function emptyInstrumentHeader(name: string): Uint8Array {
  const b = new Uint8Array(33);
  put32(b, 0, 33); putText(b, 4, name, 22); put32(b, 29, 40);
  return b;
}

function newSampleHeader(name: string): Uint8Array {
  const b = new Uint8Array(40);
  b[12] = 64;   // volume
  b[15] = 128;  // panning
  putText(b, 18, name, 22);
  return b;
}

/** V1.5 `Delta16`: little-endian 16-bit deltas. */
function delta16(sample: Int16Array, length: number): Uint8Array {
  const out = new Uint8Array(length * 2);
  let prev = 0;
  for (let i = 0; i < length; i++) {
    const v = sample[i] ?? 0;
    const d = (v - prev) & 0xffff;
    out[2 * i] = d & 0xff;
    out[2 * i + 1] = d >> 8;
    prev = v;
  }
  return out;
}

/**
 * V1.5 `XmFile.WithSamples`: the 16-bit samples `wide[i]` (sampleLength long) in a new
 * XM (`src` null) or in `src`. `count` = samples written. Throws `ModuleFormatError`
 * with V1.5's message for a file that is no XM 1.04 or that it cannot parse.
 */
export function xmWithSamples(src: Uint8Array | null, patch: Patch, wide: ReadonlyArray<Int16Array>): { bytes: Uint8Array; count: number } {
  const from = src ?? newModule();
  if (!isXm(from)) throw new ModuleFormatError('Not an XM file (Extended Module 1.04)!!');
  const { songEnd, instruments, tail } = parse(from);
  const highest = highestInstrument(patch);
  while (instruments.length < highest) {
    instruments.push({ header: emptyInstrumentHeader(patch.instruments[instruments.length]?.name ?? ''), samples: [] });
  }
  let count = 0;
  for (let i = 0; i < 31 && i < instruments.length; i++) {
    const ins = patch.instruments[i];
    const len = ins?.sampleLength ?? 0;
    if (!ins || len <= 2) continue;
    const xi = instruments[i]!;
    if (xi.samples.length === 0) {
      let name = nameAt(xi.header, 4);
      if (name.length === 0) name = ins.name;
      xi.header = instrumentHeader(name);
      xi.samples.push({ header: newSampleHeader(name), data: new Uint8Array(0) });
    }
    const s = xi.samples[0]!;
    const loop = usesLoopGenerator(ins);
    const norm = normalizeLoop(ins.sampleLength, ins.loopOffset);
    put32(s.header, 0, len * 2);
    put32(s.header, 4, loop ? norm.off * 2 : 0);
    put32(s.header, 8, loop ? norm.len * 2 : 0);
    s.header[14] = (s.header[14]! & ~0x23) | 0x10 | (loop ? 1 : 0);
    s.data = delta16(wide[i] ?? new Int16Array(0), len);
    count++;
  }
  const size = songEnd + instruments.reduce((n, x) => n + x.header.length
    + x.samples.reduce((m, s) => m + s.header.length + s.data.length, 0), 0) + (from.length - tail);
  const out = new Uint8Array(size);
  out.set(from.subarray(0, songEnd));
  let o = songEnd;
  for (const x of instruments) {
    out.set(x.header, o); o += x.header.length;
    for (const s of x.samples) { out.set(s.header, o); o += s.header.length; }
    for (const s of x.samples) { out.set(s.data, o); o += s.data.length; }
  }
  out.set(from.subarray(tail), o);
  put16(out, 72, instruments.length);
  return { bytes: out, count };
}

/** A new XM with every instrument's 16-bit render (V1.5 bytes). */
export function emitXm(patch: Patch): { bytes: Uint8Array; count: number } {
  return xmWithSamples(null, patch, renderPatchWide(patch));
}
