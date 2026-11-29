// AmigaKlang V1.5 `Adpcm.cs` (Yamaha-style 4-bit ADPCM) — funklang's port must be
// byte-exact with the REAL V1.5 codec (tools/refrender-v15 `adpcm` mode) on
// random and edge inputs. A frozen digest guards the port when the oracle is absent.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { adpcmEncode, adpcmDecode, adpcmDecodeWide, adpcmPackedLength, ADPCM_STEPS } from '../../src/dsp/adpcm';
import { hasRefrenderV15, refAdpcmV15 } from '../_helpers/refrender-v15';

const sha = (b: ArrayBufferView): string =>
  createHash('sha256').update(Buffer.from(b.buffer, b.byteOffset, b.byteLength)).digest('hex');

/** Deterministic xorshift32 so the cases are the same on every run. */
function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
}

function cases(): Int8Array[] {
  const out: Int8Array[] = [];
  out.push(new Int8Array(0), Int8Array.of(0), Int8Array.of(127), Int8Array.of(-128), Int8Array.of(-128, 127));
  out.push(new Int8Array(257)); // silence, odd length
  out.push(Int8Array.from({ length: 1000 }, (_, i) => (((i / 23) | 0) & 1 ? 127 : -128))); // full-scale square
  out.push(Int8Array.from({ length: 999 }, (_, i) => ((i * 3) & 0xff) - 128)); // saw ramps
  out.push(Int8Array.from({ length: 2048 }, (_, i) => Math.round(Math.sin(i / 7) * 120)));
  out.push(Int8Array.from({ length: 1501 }, (_, i) => Math.round(Math.sin(i / 300) * 30 + Math.sin(i / 2.1) * 90)));
  out.push(Int8Array.from({ length: 600 }, (_, i) => (i < 300 ? 0 : i & 1 ? 127 : -128))); // silence, then Nyquist
  const r = rng(0x5eed);
  for (let k = 0; k < 24; k++) {
    const len = 1 + (r() % 700);
    const kind = k % 3;
    out.push(Int8Array.from({ length: len }, (_, i) =>
      kind === 0 ? (r() & 0xff) - 128 : kind === 1 ? ((r() & 0x0f) - 8) : Math.round(Math.sin(i / (2 + (k % 9))) * (r() & 0x7f))));
  }
  return out;
}

describe('ADPCM codec (V1.5 Adpcm.cs)', () => {
  it('packs two samples per byte, rounding up', () => {
    expect([0, 1, 2, 3, 65535].map(adpcmPackedLength)).toEqual([0, 1, 1, 2, 32768]);
    expect(adpcmEncode(Int8Array.of(1, 2, 3)).length).toBe(2);
  });

  it('uses V1.5\'s step table', () => {
    expect([...ADPCM_STEPS]).toEqual([57, 57, 57, 57, 77, 102, 128, 153]);
  });

  it('decodes nibbles high first with Value 0 / Step 127 at the start', () => {
    // nibble 7: (2*7+1)*127>>3 = 238; nibble 0x8|0 = -(1*step>>3) with the new step 127*153>>6 = 303 → -37
    const wide = adpcmDecodeWide(Uint8Array.of(0x78), 2);
    expect([...wide]).toEqual([238, 238 - ((1 * 303) >> 3)]);
    expect([...adpcmDecode(Uint8Array.of(0x78), 2)]).toEqual([238 >> 8, (238 - 37) >> 8]);
  });

  it('matches a frozen digest of the V1.5 encoder over the test inputs', () => {
    const all = cases().map((d) => sha(adpcmEncode(d))).join(',');
    expect(createHash('sha256').update(all).digest('hex').slice(0, 16)).toBe(FROZEN);
  });

  it.skipIf(!hasRefrenderV15())('Encode / Decode / DecodeWide are byte-exact with the real V1.5 Adpcm', () => {
    const inputs = cases();
    const ref = refAdpcmV15(inputs);
    for (let k = 0; k < inputs.length; k++) {
      const packed = adpcmEncode(inputs[k]!);
      expect({ k, packed: sha(packed) }).toEqual({ k, packed: sha(ref[k]!.packed) });
      expect(sha(adpcmDecode(packed, inputs[k]!.length))).toBe(sha(ref[k]!.decoded));
      expect(sha(adpcmDecodeWide(packed, inputs[k]!.length))).toBe(sha(ref[k]!.wide));
    }
  });

  it.skipIf(!hasRefrenderV15())('stays byte-exact over 300 random inputs and one long (32767-sample) sample', () => {
    const r = rng(0xadc0de);
    const inputs: Int8Array[] = [];
    for (let k = 0; k < 300; k++) {
      const len = r() % 400;
      const amp = 1 + (r() % 128);
      const mode = r() % 4;
      let acc = 0;
      inputs.push(Int8Array.from({ length: len }, (_, i) => {
        if (mode === 0) return ((r() % (2 * amp)) - amp) | 0;
        if (mode === 1) { acc = Math.max(-128, Math.min(127, acc + (r() % 9) - 4)); return acc; } // random walk
        if (mode === 2) return (i & 8) ? Math.min(127, amp) : -amp;
        return Math.round(Math.sin(i * (1 + (k % 17)) / 13) * Math.min(127, amp));
      }));
    }
    inputs.push(Int8Array.from({ length: 32767 }, (_, i) => Math.round(Math.sin(i / 11) * 100 * Math.exp(-i / 20000) + ((i * 7919) % 13) - 6)));
    const ref = refAdpcmV15(inputs);
    const bad = inputs.findIndex((d, k) => sha(adpcmEncode(d)) !== sha(ref[k]!.packed));
    expect(bad).toBe(-1);
  });
});

// sha256 over the per-case Encode digests, first 16 hex chars — frozen from the V1.5 oracle run.
const FROZEN = '2c1eff2271090937';
