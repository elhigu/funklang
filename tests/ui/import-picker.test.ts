// @vitest-environment jsdom
// The imported-sample op's import picker: AmigaKlang V1.5 has 12 import slots.
import { describe, it, expect, beforeEach } from 'vitest';
import { PatchModel } from '../../src/patch/model';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import { renderSlotGrid } from '../../src/ui/slot-grid';

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});

describe('imported sample · import picker', () => {
  it('lists the 12 V1.5 import slots; an empty one reads (empty) whatever its default name', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(10);
    p.importedSamples[0]!.name = 'kick';
    p.importedSamples[11]!.data = new Int8Array(10); // keeps its default name Sample_12
    const ins = p.instruments[0]!;
    ins.name = 'imp'; ins.sampleLength = 1000; ins.loopLength = 1000;
    ins.slots = [{ ...emptySlot(), fn: 20, outVar: 1, gain: 9 }];
    renderSlotGrid(root, new PatchModel(p), 0);
    const sel = root.querySelector('select.param-ref-select[title="sample"]') as HTMLSelectElement;
    expect(sel).not.toBeNull();
    const labels = Array.from(sel.options, (o) => o.textContent);
    expect(labels.length).toBe(12);
    expect(labels[0]).toBe('1 kick');
    expect(labels[2]).toBe('3 (empty)');
    expect(labels[11]).toBe('12 Sample_12');
    expect(sel.value).toBe('9');
  });
});
