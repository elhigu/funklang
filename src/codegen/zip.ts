// src/codegen/zip.ts
//
// A minimal stored (method 0, uncompressed) ZIP writer: several exported files as
// one download (a phone browser blocks a burst of separate downloads). UTF-8 names,
// a fixed 1980-01-01 timestamp so the bytes depend only on the files.

let table: Uint32Array | null = null;

/** CRC-32 (IEEE 802.3, the ZIP / PNG polynomial 0xEDB88320). */
export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01

/** The files in one stored ZIP archive. */
export function zipStore(files: ReadonlyArray<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const entries = files.map((f) => ({ name: enc.encode(f.name), bytes: f.bytes, crc: crc32(f.bytes), offset: 0 }));
  const localSize = entries.reduce((n, e) => n + 30 + e.name.length + e.bytes.length, 0);
  const centralSize = entries.reduce((n, e) => n + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const v = new DataView(out.buffer);
  let o = 0;
  const common = (at: number, e: typeof entries[number]): void => {
    v.setUint16(at, 20, true);              // version needed
    v.setUint16(at + 2, 0x0800, true);      // flags: UTF-8 names
    v.setUint16(at + 4, 0, true);           // stored
    v.setUint16(at + 6, 0, true);           // time
    v.setUint16(at + 8, DOS_DATE, true);    // date
    v.setUint32(at + 10, e.crc, true);
    v.setUint32(at + 14, e.bytes.length, true);
    v.setUint32(at + 18, e.bytes.length, true);
    v.setUint16(at + 22, e.name.length, true);
    v.setUint16(at + 24, 0, true);          // extra
  };
  for (const e of entries) {
    e.offset = o;
    v.setUint32(o, 0x04034b50, true);
    common(o + 4, e);
    out.set(e.name, o + 30);
    out.set(e.bytes, o + 30 + e.name.length);
    o += 30 + e.name.length + e.bytes.length;
  }
  const cd = o;
  for (const e of entries) {
    v.setUint32(o, 0x02014b50, true);
    v.setUint16(o + 4, 20, true);           // version made by
    common(o + 6, e);
    // comment length, disk, internal / external attributes stay 0
    v.setUint32(o + 42, e.offset, true);
    out.set(e.name, o + 46);
    o += 46 + e.name.length;
  }
  v.setUint32(o, 0x06054b50, true);
  v.setUint16(o + 8, entries.length, true);
  v.setUint16(o + 10, entries.length, true);
  v.setUint32(o + 12, o - cd, true);
  v.setUint32(o + 16, cd, true);
  return out;
}
