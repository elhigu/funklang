import { describe, it, expect } from 'vitest';
import { refrender, hasRefrender } from './refrender';
import { loctroFixture, hasLoctro } from '../../tools/external-paths';

describe.skipIf(!hasRefrender() || !hasLoctro())('refrender helper', () => {
  it('runs against loctro5 instrument 0 and returns Int16 samples', () => {
    const out = refrender(loctroFixture(), 0);
    expect(out.length).toBeGreaterThan(0);
    expect(out.BYTES_PER_ELEMENT).toBe(2);
  });
});
