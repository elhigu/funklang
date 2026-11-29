// A stored (uncompressed) ZIP, so "all instruments as WAV" is one download (a phone
// browser would refuse 31 separate ones).
import { describe, it, expect } from 'vitest';
import { zipStore, crc32 } from '../../src/codegen/zip';

const dv = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

describe('zipStore', () => {
  it('crc32 is the ZIP / PNG CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('writes local headers, the data stored, a central directory and its end record', () => {
    const a = Uint8Array.of(1, 2, 3);
    const b = new Uint8Array(1000).fill(7);
    const z = zipStore([{ name: 'a.wav', bytes: a }, { name: 'AmigaKlang 02 ä.wav', bytes: b }]);
    const v = dv(z);
    // first local header
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(6, true)).toBe(0x0800); // UTF-8 names
    expect(v.getUint16(8, true)).toBe(0);      // stored
    expect(v.getUint32(14, true)).toBe(crc32(a));
    expect([v.getUint32(18, true), v.getUint32(22, true), v.getUint16(26, true)]).toEqual([3, 3, 5]);
    expect(new TextDecoder().decode(z.subarray(30, 35))).toBe('a.wav');
    expect([...z.subarray(35, 38)]).toEqual([1, 2, 3]);
    // end of central directory
    const eocd = z.length - 22;
    expect(v.getUint32(eocd, true)).toBe(0x06054b50);
    expect(v.getUint16(eocd + 8, true)).toBe(2);
    expect(v.getUint16(eocd + 10, true)).toBe(2);
    const cdSize = v.getUint32(eocd + 12, true);
    const cdOff = v.getUint32(eocd + 16, true);
    expect(cdOff + cdSize).toBe(eocd);
    // the second central entry points at the second local header, whose data is b
    expect(v.getUint32(cdOff, true)).toBe(0x02014b50);
    const second = cdOff + 46 + 5;
    expect(v.getUint32(second, true)).toBe(0x02014b50);
    const nameLen = v.getUint16(second + 28, true);
    expect(new TextDecoder().decode(z.subarray(second + 46, second + 46 + nameLen))).toBe('AmigaKlang 02 ä.wav');
    const lh = v.getUint32(second + 42, true);
    expect(v.getUint32(lh, true)).toBe(0x04034b50);
    expect(v.getUint32(lh + 14, true)).toBe(crc32(b));
    expect(z[lh + 30 + nameLen]).toBe(7);
  });
});
