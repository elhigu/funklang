// The sample library's patch edits: save a sample to a slot, toggle ADPCM, clear
// (V1.5 `ClearImport`), all undoable and announced as one patch-level change.
import { describe, it, expect } from 'vitest';
import { PatchModel } from '../../src/patch/model';
import { HistoryManager } from '../../src/patch/history';
import { emptyPatch } from '../../src/patch/types';
import type { PatchChange } from '../../src/patch/events';

describe('PatchModel import edits', () => {
  it('setImport writes name, data and ADPCM flag; one patch-level structure event', () => {
    const m = new PatchModel(emptyPatch());
    const seen: PatchChange[] = [];
    m.events.on((e) => seen.push(e));
    m.setImport(4, { name: 'kick', data: Int8Array.of(1, 2, 3, 4), adpcm: true });
    expect(m.patch.importedSamples[4]).toEqual({ name: 'kick', data: Int8Array.of(1, 2, 3, 4), adpcm: true });
    expect(seen).toEqual([{ instrIdx: -1, kind: 'structure' }]);
  });

  it('a name another slot already has gets a number (names stay unique, as V1.5 needs)', () => {
    const m = new PatchModel(emptyPatch());
    m.setImport(0, { name: 'kick', data: Int8Array.of(1, 2), adpcm: false });
    m.setImport(1, { name: 'kick', data: Int8Array.of(1, 2), adpcm: false });
    m.setImport(2, { name: 'Sample_4', data: Int8Array.of(1, 2), adpcm: false });
    m.setImport(0, { name: 'kick', data: Int8Array.of(5, 6), adpcm: false }); // its own name is fine
    expect(m.patch.importedSamples.slice(0, 3).map((s) => s.name)).toEqual(['kick', 'kick 2', 'Sample_4 2']); // slot 4 still has its default name
    m.setImport(3, { name: '   ', data: Int8Array.of(1, 2), adpcm: false });
    expect(m.patch.importedSamples[3]!.name).toBe('Sample_4');
  });

  it('setImportAdpcm toggles the flag only; clearImport restores V1.5 defaults', () => {
    const m = new PatchModel(emptyPatch());
    m.setImport(7, { name: 'hat', data: Int8Array.of(9, 9), adpcm: false });
    m.setImportAdpcm(7, true);
    expect(m.patch.importedSamples[7]!.adpcm).toBe(true);
    expect([...m.patch.importedSamples[7]!.data]).toEqual([9, 9]);
    m.clearImport(7);
    expect(m.patch.importedSamples[7]).toEqual({ name: 'Sample_8', data: new Int8Array(0), adpcm: false });
  });

  it('every edit is one undo step', () => {
    const m = new PatchModel(emptyPatch());
    const h = new HistoryManager(m);
    m.setImport(0, { name: 'a', data: Int8Array.of(1, 2), adpcm: false });
    m.setImportAdpcm(0, true);
    m.clearImport(0);
    h.undo();
    expect(m.patch.importedSamples[0]!.name).toBe('a');
    expect(m.patch.importedSamples[0]!.adpcm).toBe(true);
    h.undo();
    expect(m.patch.importedSamples[0]!.adpcm).toBe(false);
    h.undo();
    expect(m.patch.importedSamples[0]!.data.length).toBe(0);
  });
});
