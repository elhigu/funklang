import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { v15FormatFixtures } from '../_helpers/refrender-v15';
import { parseAki, serializeAki } from '../../src/fileio/aki';
import { emptyInstrument, emptySlot } from '../../src/patch/types';
import type { Instrument } from '../../src/patch/types';

function makeInstrument(): Instrument {
  const ins = emptyInstrument(''); // .aki has no name on disk
  ins.sampleLength = 12345;
  // A V1.5-normalised loop (load applies CheckLoopParams): even offset,
  // length = sampleLength - offset.
  ins.loopOffset = 100;
  ins.loopLength = 12245;
  // a few non-empty slots, then trailing empties
  const s0 = emptySlot();
  s0.outVar = 1;
  s0.fn = 2;
  s0.instance = 3;
  s0.freq = -1;
  s0.freqVal = 32767;
  s0.gain = 5;
  s0.gainVal = 6;
  s0.width = 7;
  s0.widthVal = 8;
  s0.val1 = -32768;
  s0.val1Value = 9;
  s0.val2 = 10;
  s0.val2Value = 11;

  const s1 = emptySlot();
  s1.outVar = 4;
  s1.fn = 9;
  s1.gain = 12;

  ins.slots = [s0, s1];
  return ins;
}

describe('parseAki / serializeAki', () => {
  it('serializes to exactly 668 bytes', () => {
    const ins = makeInstrument();
    const bytes = serializeAki(ins);
    expect(bytes.length).toBe(668);
  });

  it('round-trips an instrument byte-for-byte', () => {
    const ins = makeInstrument();
    const bytes = serializeAki(ins);
    const parsed = parseAki(bytes);
    const bytes2 = serializeAki(parsed);
    expect(Array.from(bytes2)).toEqual(Array.from(bytes));
  });

  it('round-trips preserving non-empty slot fields', () => {
    const ins = makeInstrument();
    const bytes = serializeAki(ins);
    const parsed = parseAki(bytes);
    expect(parsed.name).toBe('');
    expect(parsed.sampleLength).toBe(12345);
    expect(parsed.loopOffset).toBe(100);
    expect(parsed.loopLength).toBe(12245);
    expect(parsed.slots.length).toBe(2);
    expect(parsed.slots[0]).toEqual(ins.slots[0]);
    expect(parsed.slots[1]).toEqual(ins.slots[1]);
  });

  it('rejects wrong magic', () => {
    const bytes = new Uint8Array(668);
    expect(() => parseAki(bytes)).toThrow(/magic/i);
  });

  it('rejects a file shorter than 668 bytes', () => {
    const bytes = new Uint8Array(100);
    expect(() => parseAki(bytes)).toThrow(/wrong file or corrupted/);
  });
});

// AmigaKlang V1.5 SaveInstrument / LoadInstrument: an optional AKBB tail with the
// instrument's bytebeat formulas after the 668-byte body.
describe('.aki AKBB tail (V1.5)', () => {
  const bb = (): Instrument => {
    const ins = emptyInstrument('');
    ins.sampleLength = 3000; ins.loopLength = 3000;
    ins.slots = [
      { ...emptySlot(), fn: 2, outVar: 1, freqVal: 100, gainVal: 50 },
      { ...emptySlot(), fn: 26, outVar: 2, gainVal: 77, formula: 't>>3' },
      { ...emptySlot(), fn: 26, outVar: 3, gainVal: 99, formula: 't*t' },
    ];
    return ins;
  };

  it('is written only when the instrument has a bytebeat slot, tagged with the instrument index', () => {
    expect(serializeAki(makeInstrument()).length).toBe(668);
    const b = serializeAki(bb(), 4);
    expect(Buffer.from(b.subarray(668, 672)).toString('latin1')).toBe('AKBB');
    const v = new DataView(b.buffer, b.byteOffset);
    expect(v.getInt32(672, true)).toBe(1); // version
    expect(v.getInt32(676, true)).toBe(2); // count
    expect([b[680], b[681]]).toEqual([4, 1]); // instrument 4, slot 1
  });

  it('round-trips the formulas (and accepts more than 668 bytes)', () => {
    const back = parseAki(serializeAki(bb(), 4));
    expect(back.slots.map((s) => s.formula)).toEqual([undefined, 't>>3', 't*t']);
    expect(Array.from(serializeAki(back, 4))).toEqual(Array.from(serializeAki(bb(), 4)));
  });

  it('ignores the stored instrument byte on load', () => {
    const b = serializeAki(bb(), 30);
    expect(parseAki(b).slots[2]!.formula).toBe('t*t');
  });

  it('rejects a tail that is not AKBB, and a newer formula format', () => {
    const tail = (bytes: number[]): Uint8Array => {
      const b = serializeAki(makeInstrument());
      const out = new Uint8Array(b.length + bytes.length);
      out.set(b); out.set(bytes, b.length);
      return out;
    };
    expect(() => parseAki(tail([1, 2, 3, 4]))).toThrow(/wrong file or corrupted/);
    expect(() => parseAki(tail([0x41, 0x4b, 0x42, 0x42, 2, 0, 0, 0, 0, 0, 0, 0]))).toThrow(/newer AmigaKlang \(formula format 2\)/);
  });
});

describe.skipIf(v15FormatFixtures('.aki').length === 0)('V1.5-written .aki round-trip', () => {
  const file = (name: string): Uint8Array =>
    new Uint8Array(readFileSync(v15FormatFixtures('.aki').find((f) => f.endsWith(`/${name}`))!));

  it('bytebeat.aki (saved from instrument index 4) is byte-identical after load → save', () => {
    const bytes = file('bytebeat.aki');
    const ins = parseAki(bytes);
    expect(ins.slots[1]!.formula).toBe('t>>3');
    expect(ins.slots[6]!.formula).toBe('t*t');
    expect(Buffer.from(serializeAki(ins, 4))).toEqual(Buffer.from(bytes));
  });

  it('plain.aki is byte-identical after load → save', () => {
    const bytes = file('plain.aki');
    expect(Buffer.from(serializeAki(parseAki(bytes), 5))).toEqual(Buffer.from(bytes));
  });
});
