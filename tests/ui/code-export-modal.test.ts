// @vitest-environment jsdom
//
// EXPORT panel contents. AmigaKlang V1.5 dropped the C generator export, so the
// panel offers only what upstream has (asm, the assembled .bin, .mod) — no C.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/asm/assemble-bin', () => ({
  assembleBin: vi.fn(async () => ({ ok: true, size: 4, bytes: new Uint8Array(4) })),
}));

import { emptyPatch, emptySlot } from '../../src/patch/types';
import { mountCodeExportModal } from '../../src/ui/code-export-modal';

describe('code export modal', () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('offers asm, bin and mod downloads but no C export', () => {
    const modal = mountCodeExportModal(root);
    modal.open(emptyPatch());
    expect(root.querySelector('#dl-asm')).not.toBeNull();
    expect(root.querySelector('#dl-bin')).not.toBeNull();
    expect(root.querySelector('#dl-mod')).not.toBeNull();
    expect(root.querySelector('#dl-c')).toBeNull();
    const note = root.querySelector('.size-breakdown-note')!.textContent ?? '';
    expect(note).not.toMatch(/\bC\b/);
  });
});

describe('code export modal · V1.5 CanExport', () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('refuses the asm / bin export while a bytebeat formula does not parse ("Error in instruments")', () => {
    const p = emptyPatch();
    const ins = p.instruments[2]!;
    ins.name = 'bad'; ins.sampleLength = 1000;
    ins.slots = [{ ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula: 't*' }];
    const modal = mountCodeExportModal(root);
    expect(() => modal.open(p)).not.toThrow();
    expect(modal.isOpen()).toBe(true);
    expect((root.querySelector('#dl-asm') as HTMLButtonElement).disabled).toBe(true);
    expect((root.querySelector('#dl-bin') as HTMLButtonElement).disabled).toBe(true);
    const text = root.querySelector('.code-export-inner')!.textContent ?? '';
    expect(text).toContain('Error in instruments');
    expect(text).toContain('Instrument 03, slot 1: Formula: formula incomplete at 3.');
  });
});
