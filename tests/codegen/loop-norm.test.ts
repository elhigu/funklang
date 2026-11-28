import { describe, it, expect } from 'vitest';
import { normalizeLoop } from '../../src/codegen/loop-norm';

// AmigaKlang V1.5 Patch.NormalizeLoop: offset rounded UP to even, clamped to
// 0..(len-2) (even), length = sampleLength - offset.
describe('normalizeLoop (V1.5)', () => {
  it('rounds an odd offset up to even', () => {
    expect(normalizeLoop(8192, 4095)).toEqual({ off: 4096, len: 4096 });
  });
  it('allows a loop from the very start', () => {
    expect(normalizeLoop(8192, 0)).toEqual({ off: 0, len: 8192 });
  });
  it('clamps past the end to len-2', () => {
    expect(normalizeLoop(8192, 9000)).toEqual({ off: 8190, len: 2 });
  });
  it('handles tiny and empty samples', () => {
    expect(normalizeLoop(2, 0)).toEqual({ off: 0, len: 2 });
    expect(normalizeLoop(0, 0)).toEqual({ off: 0, len: 0 });
  });
  it('keeps a low even offset (no half-length minimum any more)', () => {
    expect(normalizeLoop(8000, 512)).toEqual({ off: 512, len: 7488 });
  });
  it('clamps negative offsets to 0', () => {
    expect(normalizeLoop(100, -7)).toEqual({ off: 0, len: 100 });
  });
});
