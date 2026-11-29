// The sample library's patch edits: save a sample to a slot, toggle ADPCM, clear
// (V1.5 `ClearImport`), all undoable and announced as one patch-level change.
import { describe, it, expect } from 'vitest';
import { PatchModel } from '../../src/patch/model';
import { HistoryManager } from '../../src/patch/history';
import { emptyPatch } from '../../src/patch/types';
import type { PatchChange } from '../../src/patch/events';
import { emptySlot } from '../../src/patch/types';
import type { Patch } from '../../src/patch/types';
import { renderPatch } from '../../src/dsp/engine';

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

describe('PatchModel.editImport — the SAMPLES popup writes edits live', () => {
  it('writes the data / name and announces ONE coalescable patch-level meta event', () => {
    const m = new PatchModel(emptyPatch());
    m.setImport(3, { name: 'kick', data: Int8Array.of(1, 2, 3, 4), adpcm: true });
    const seen: PatchChange[] = [];
    m.events.on((e) => seen.push(e));
    m.editImport(3, { data: Int8Array.of(5, 6) }, 'trim');
    expect([...m.patch.importedSamples[3]!.data]).toEqual([5, 6]);
    expect(m.patch.importedSamples[3]!.adpcm).toBe(true);
    expect(m.patch.importedSamples[3]!.name).toBe('kick');
    expect(seen).toEqual([{ instrIdx: -1, kind: 'meta', coalesceKey: { instrIdx: -1, slotIdx: 3, field: 'import.trim' } }]);
  });

  it('names stay unique (the duplicate-name rule of setImport)', () => {
    const m = new PatchModel(emptyPatch());
    m.setImport(0, { name: 'kick', data: Int8Array.of(1, 2), adpcm: false });
    m.setImport(1, { name: 'snare', data: Int8Array.of(1, 2), adpcm: false });
    m.editImport(1, { name: 'kick' }, 'name');
    expect(m.patch.importedSamples[1]!.name).toBe('kick 2');
    m.editImport(1, { name: '  ' }, 'name');
    expect(m.patch.importedSamples[1]!.name).toBe('Sample_2');
  });

  it('one gesture = one undo step: same-field edits coalesce until sealed', () => {
    const m = new PatchModel(emptyPatch());
    const h = new HistoryManager(m, { coalesceWindowMs: 1e9 });
    m.setImport(0, { name: 'a', data: Int8Array.of(1, 2, 3, 4, 5, 6), adpcm: false });
    for (const n of [6, 4, 2]) m.editImport(0, { data: Int8Array.of(1, 2, 3, 4, 5, 6).slice(0, n) }, 'trim'); // one drag
    h.sealCoalesce();
    m.editImport(0, { data: Int8Array.of(9, 9) }, 'trim'); // the next drag
    h.undo();
    expect([...m.patch.importedSamples[0]!.data]).toEqual([1, 2]);
    h.undo();
    expect([...m.patch.importedSamples[0]!.data]).toEqual([1, 2, 3, 4, 5, 6]);
    h.undo();
    expect(m.patch.importedSamples[0]!.data.length).toBe(0);
  });
});

describe('PatchModel.swapImports — drag a sample to another slot', () => {
  const withOps = (): Patch => {
    const p = emptyPatch();
    p.importedSamples[0] = { name: 'kick', data: Int8Array.from({ length: 600 }, (_, i) => ((i * 7) % 256) - 128), adpcm: false };
    p.importedSamples[4] = { name: 'hat', data: Int8Array.from({ length: 300 }, (_, i) => (i % 2 ? 90 : -90)), adpcm: true };
    const mk = (imp: number, len: number): Patch['instruments'][number] => ({
      ...p.instruments[0]!, name: `i${imp}`, sampleLength: len,
      slots: [{ ...emptySlot(), outVar: 1, fn: 20, gain: imp }],
    });
    p.instruments[0] = mk(0, 512);
    p.instruments[1] = mk(4, 400);
    p.instruments[2] = mk(7, 64); // an empty slot, untouched by a 0↔4 swap
    p.instruments[3] = { ...mk(0, 256), slots: [{ ...emptySlot(), outVar: 1, fn: 20, gain: 4 }, { ...emptySlot(), outVar: 2, fn: 20, gain: 0 }] };
    return p;
  };
  const bytes = (p: Patch): number[][] => renderPatch(p).map((r) => (r ? [...r.bytes] : []));

  it('swaps the two slots and remaps every imported op so the patch sounds the same (bit-exact)', () => {
    const p = withOps();
    const before = bytes(structuredClone(p));
    const m = new PatchModel(p);
    m.swapImports(0, 4);
    expect(m.patch.importedSamples[0]!.name).toBe('hat');
    expect(m.patch.importedSamples[0]!.adpcm).toBe(true);
    expect(m.patch.importedSamples[4]!.name).toBe('kick');
    expect(m.patch.instruments[0]!.slots[0]!.gain).toBe(4);
    expect(m.patch.instruments[1]!.slots[0]!.gain).toBe(0);
    expect(m.patch.instruments[2]!.slots[0]!.gain).toBe(7);
    expect(m.patch.instruments[3]!.slots.map((s) => s.gain)).toEqual([0, 4]);
    expect(bytes(m.patch)).toEqual(before);
  });

  it('a drop on an empty slot is a move; default names follow the slot', () => {
    const p = withOps();
    p.importedSamples[2] = { name: 'Sample_3', data: Int8Array.of(1, 2), adpcm: false }; // default-named sample
    const before = bytes(structuredClone(p));
    const m = new PatchModel(p);
    m.swapImports(4, 9);
    expect(m.patch.importedSamples[4]).toEqual({ name: 'Sample_5', data: new Int8Array(0), adpcm: false });
    expect(m.patch.importedSamples[9]!.name).toBe('hat');
    expect(m.patch.instruments[1]!.slots[0]!.gain).toBe(9);
    m.swapImports(2, 10);
    expect(m.patch.importedSamples[10]!.name).toBe('Sample_11');
    expect(m.patch.importedSamples[2]!.name).toBe('Sample_3');
    expect(bytes(m.patch)).toEqual(before);
    const names = m.patch.importedSamples.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('is one undo step and one structure event; a swap with itself does nothing', () => {
    const m = new PatchModel(withOps());
    const h = new HistoryManager(m);
    const seen: PatchChange[] = [];
    m.events.on((e) => seen.push(e));
    m.swapImports(3, 3);
    expect(seen).toEqual([]);
    m.swapImports(0, 4);
    expect(seen).toEqual([{ instrIdx: -1, kind: 'structure' }]);
    h.undo();
    expect(m.patch.importedSamples[0]!.name).toBe('kick');
    expect(m.patch.instruments[0]!.slots[0]!.gain).toBe(0);
  });
});
