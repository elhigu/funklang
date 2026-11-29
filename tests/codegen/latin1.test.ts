// .NET 8 `Encoding.Latin1.GetBytes` — what V1.5's XM writer uses for names. It is not a
// plain "? above U+00FF": .NET best-fits ~300 characters (Ā → A, — → -, ～ → ~ …);
// every other UTF-16 unit (also each half of a surrogate pair) becomes '?'.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { latin1Bytes } from '../../src/codegen/latin1';
import { hasRefrenderV15 } from '../_helpers/refrender-v15';
import { dotnetBin } from '../../tools/external-paths';

describe('latin1Bytes (.NET Encoding.Latin1)', () => {
  it('keeps U+0000..U+00FF, best-fits some, ? for the rest, two ? for a surrogate pair', () => {
    expect([...latin1Bytes('aäÿ')]).toEqual([0x61, 0xe4, 0xff]);
    expect([...latin1Bytes('—Ā～')]).toEqual([45, 65, 126]);
    expect([...latin1Bytes('Ω\u{1F600}')]).toEqual([63, 63, 63]);
  });

  it.skipIf(!hasRefrenderV15())('matches the real .NET 8 encoder for every BMP character', () => {
    const DLL = resolve(import.meta.dirname, '../../tools/refrender-v15/out/RefRenderV15.dll');
    const out = execFileSync(dotnetBin()!, [DLL, 'latin1', 'x']).toString('utf8').trim().split('\n');
    const want = new Map<string, string>(out.map((l) => l.split('=') as [string, string]));
    for (let c = 0x100; c <= 0xffff; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const key = c.toString(16).toUpperCase().padStart(4, '0');
      expect({ key, b: [...latin1Bytes(String.fromCharCode(c))].join(',') }).toEqual({ key, b: want.get(key) ?? '63' });
    }
    expect([...latin1Bytes('😀')].join(',')).toBe(want.get('pair'));
    expect([...latin1Bytes('\uD83Dx')].join(',')).toBe(want.get('lone'));
  });
});
