import { describe, it, expect } from 'vitest';
import {
  minLoopOffset, maxLoopOffset, validLoopOffsets, clampLoopOffset, loopLengthFor,
} from '../../src/patch/loop-rules';

describe('loop-rules', () => {
  // AmigaKlang V1.5: any even offset from 0 up to sampleLength - 2.
  it.each([
    [2,  [0]],
    [4,  [0, 2]],
    [6,  [0, 2, 4]],
    [8,  [0, 2, 4, 6]],
  ])('validLoopOffsets(SL=%i) = %j', (sl, expected) => {
    expect(validLoopOffsets(sl)).toEqual(expected);
  });

  describe('minLoopOffset / maxLoopOffset', () => {
    it('min is 0', () => {
      expect(minLoopOffset(2)).toBe(0);
      expect(minLoopOffset(100)).toBe(0);
      expect(minLoopOffset(8192)).toBe(0);
    });
    it('max is SL - 2 (leaves at least 2 samples in the loop)', () => {
      expect(maxLoopOffset(2)).toBe(0);
      expect(maxLoopOffset(4)).toBe(2);
      expect(maxLoopOffset(10)).toBe(8);
      expect(maxLoopOffset(8192)).toBe(8190);
    });
    it('handles SL=0 / negative defensively', () => {
      expect(minLoopOffset(0)).toBe(0);
      expect(maxLoopOffset(0)).toBe(0);
      expect(validLoopOffsets(0)).toEqual([]);
    });
  });

  describe('clampLoopOffset (V1.5 NormalizeLoop)', () => {
    it('keeps low offsets', () => {
      expect(clampLoopOffset(10, 0)).toBe(0);
      expect(clampLoopOffset(10, 2)).toBe(2);
    });
    it('snaps above-max down to max', () => {
      expect(clampLoopOffset(10, 999)).toBe(8);
    });
    it('rounds odd values UP to the next even', () => {
      expect(clampLoopOffset(10, 5)).toBe(6);
      expect(clampLoopOffset(10, 3)).toBe(4);
      expect(clampLoopOffset(10, 9)).toBe(8); // 10 is past max
    });
    it('keeps valid values as-is', () => {
      expect(clampLoopOffset(10, 6)).toBe(6);
      expect(clampLoopOffset(2,  0)).toBe(0);
    });
  });

  describe('loopLengthFor', () => {
    it('always equals sampleLength - loopOffset', () => {
      expect(loopLengthFor(10, 4)).toBe(6);
      expect(loopLengthFor(8192, 4096)).toBe(4096);
    });
    it('never negative', () => {
      expect(loopLengthFor(4, 10)).toBe(0);
    });
  });
});
