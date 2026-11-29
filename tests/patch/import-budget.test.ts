// V1.5 `Patch.StoredImportLength` / `TotalStoredImportLength`: an ADPCM import is
// stored in (n + 1) / 2 bytes, and the editor's import budget is 32767 bytes.
import { describe, it, expect } from 'vitest';
import { emptyPatch } from '../../src/patch/types';
import {
  IMPORT_BUDGET, MAX_IMPORT_LENGTH, storedImportLength, totalStoredImportLength, importBudgetLeft, maxImportLength,
} from '../../src/patch/queries';
import { chipUsage } from '../../src/patch/chip-ram';

describe('import budget (V1.5 Patch.TotalStoredImportLength)', () => {
  it('V1.5 limits: 32767 bytes in all, 65535 samples per slot', () => {
    expect([IMPORT_BUDGET, MAX_IMPORT_LENGTH]).toEqual([32767, 65535]);
  });

  it('an ADPCM slot with data counts (n + 1) / 2; a flag on an empty slot counts 0', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(1001);
    p.importedSamples[0]!.adpcm = true;
    p.importedSamples[1]!.data = new Int8Array(300);
    p.importedSamples[2]!.adpcm = true;
    expect([0, 1, 2].map((k) => storedImportLength(p, k))).toEqual([501, 300, 0]);
    expect(totalStoredImportLength(p)).toBe(801);
  });

  it('what is left for a slot excludes the slot itself', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(10000);
    p.importedSamples[4]!.data = new Int8Array(2000);
    p.importedSamples[4]!.adpcm = true;
    expect(importBudgetLeft(p, 0)).toBe(32767 - 1000);
    expect(importBudgetLeft(p, 4)).toBe(32767 - 10000);
    expect(importBudgetLeft(p, 7)).toBe(32767 - 11000);
  });

  it('the longest import a slot can take: ADPCM doubles it, capped at 65535 and even', () => {
    const p = emptyPatch();
    expect(maxImportLength(p, 0, false)).toBe(32766);
    expect(maxImportLength(p, 0, true)).toBe(65534);
    p.importedSamples[1]!.data = new Int8Array(30000);
    expect(maxImportLength(p, 0, false)).toBe(2766);
    expect(maxImportLength(p, 0, true)).toBe(5534);
    p.importedSamples[1]!.data = new Int8Array(32767);
    expect(maxImportLength(p, 0, true)).toBe(0);
  });

  it('chip / exe usage counts imports at their stored size', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(500);
    p.importedSamples[3]!.data = new Int8Array(21);
    p.importedSamples[3]!.adpcm = true;
    expect(chipUsage(p, 0).importBytes).toBe(511);
  });
});
