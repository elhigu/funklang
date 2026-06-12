// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import { resetSlotForOp } from '../../src/schema/op-metadata';
import { emitMod } from '../../src/codegen/mod';

const HEADER = 1084;
const PATTERN = 1024;

function patchWithSample(len: number): ReturnType<typeof emptyPatch> {
  const p = emptyPatch();
  const ins = p.instruments[0]!;
  ins.name = 'lead';
  ins.sampleLength = len;
  ins.slots = [{ ...resetSlotForOp(emptySlot(), 2), outVar: 1, freqVal: 1000, gainVal: 64 }]; // osc_saw → v1
  return p;
}

describe('emitMod', () => {
  it('produces a valid ProTracker M.K. header', () => {
    const mod = emitMod(emptyPatch());
    expect(String.fromCharCode(mod[1080]!, mod[1081]!, mod[1082]!, mod[1083]!)).toBe('M.K.');
    expect(mod[950]).toBe(1);    // 1 position
    expect(mod[951]).toBe(127);  // restart
    expect(mod.length).toBe(HEADER + PATTERN);   // no samples → header + one empty pattern
  });

  it('bakes an instrument sample into slot 1 with the right header + data', () => {
    const len = 256;
    const mod = emitMod(patchWithSample(len));
    // total = header + pattern + sample bytes
    expect(mod.length).toBe(HEADER + PATTERN + len);
    // sample 0 header at offset 20: name, length (words BE), finetune, volume
    expect(String.fromCharCode(mod[20]!, mod[21]!, mod[22]!, mod[23]!)).toBe('lead');
    const lenWords = (mod[42]! << 8) | mod[43]!;
    expect(lenWords).toBe(len >> 1);
    expect(mod[44]).toBe(0);     // finetune
    expect(mod[45]).toBe(64);    // volume
    // sample data lives after the pattern and isn't all-zero (osc_saw with gain).
    const data = mod.subarray(HEADER + PATTERN);
    expect(data.length).toBe(len);
    expect(data.some((b) => b !== 0)).toBe(true);
  });

  it('marks a one-shot (no loop_gen) with loop length 1 word', () => {
    const mod = emitMod(patchWithSample(64));
    // loop start (46..47) = 0, loop length (48..49) = 1 word
    expect((mod[46]! << 8) | mod[47]!).toBe(0);
    expect((mod[48]! << 8) | mod[49]!).toBe(1);
  });

  it('leaves empty instruments as empty slots', () => {
    const mod = emitMod(emptyPatch());
    // sample 1 header length word = 0
    expect((mod[42]! << 8) | mod[43]!).toBe(0);
  });
});
