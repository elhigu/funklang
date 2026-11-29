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

describe('code export modal · external sample data (Isamp.raw)', () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('has no Isamp.raw download when the patch has no imports', () => {
    const modal = mountCodeExportModal(root);
    modal.open(emptyPatch());
    expect(root.querySelector('#dl-isamp')).toBeNull();
  });

  it('offers Isamp.raw (the a2 data, V1.5 BuildImportedSamples) with its stored size when imports hold data', () => {
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(100);
    p.importedSamples[2]!.data = new Int8Array(51);
    p.importedSamples[2]!.adpcm = true;
    const created: Blob[] = [];
    const origCreate = URL.createObjectURL;
    URL.createObjectURL = ((b: Blob) => { created.push(b); return 'blob:x'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
    try {
      const modal = mountCodeExportModal(root);
      modal.open(p);
      const btn = root.querySelector('#dl-isamp') as HTMLButtonElement;
      expect(btn).not.toBeNull();
      expect(btn.textContent).toContain('Isamp.raw');
      expect(root.querySelector('.code-export-inner')!.textContent).toContain('126 bytes');
      btn.click();
      expect(created.length).toBe(1);
      expect(created[0]!.size).toBe(126);
    } finally {
      URL.createObjectURL = origCreate;
    }
  });
});

describe('code export modal · sample files (WAV / XM / .mod / test .mod)', () => {
  let root: HTMLElement;
  let created: Blob[];
  let names: string[];
  const origCreate = URL.createObjectURL;
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
    created = []; names = [];
    URL.createObjectURL = ((b: Blob) => { created.push(b); return 'blob:x'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { names.push(this.download); };
  });
  const restore = (): void => { URL.createObjectURL = origCreate; };

  function patchWithTwo(): ReturnType<typeof emptyPatch> {
    const p = emptyPatch();
    for (const [i, name] of [[0, 'kick'], [3, 'lead/a']] as const) {
      const ins = p.instruments[i]!;
      ins.name = name; ins.sampleLength = 600;
      ins.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 800, gainVal: 64 }];
    }
    return p;
  }
  const bytesOf = (b: Blob): Promise<Uint8Array> => new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(b);
  });
  const upload = (id: string, name: string, bytes: Uint8Array): void => {
    const input = root.querySelector(`#${id}`) as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([bytes as BlobPart], name)] });
    input.dispatchEvent(new Event('change'));
  };
  const status = (): string => root.querySelector('#export-status')!.textContent ?? '';
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  it('offers every sample export', () => {
    mountCodeExportModal(root).open(patchWithTwo(), 3);
    for (const id of ['dl-wav', 'dl-wav-all', 'dl-mod', 'up-mod', 'dl-xm', 'up-xm', 'dl-test-mod']) {
      expect(root.querySelector(`#${id}`), id).not.toBeNull();
    }
    restore();
  });

  it('⬇ .wav writes the CURRENT instrument (8-bit WAV, V1.5 name rules)', async () => {
    mountCodeExportModal(root).open(patchWithTwo(), 3);
    (root.querySelector('#dl-wav') as HTMLButtonElement).click();
    expect(names).toEqual(['04 lead_a.wav']);
    const b = await bytesOf(created[0]!);
    expect(String.fromCharCode(...b.subarray(0, 4))).toBe('RIFF');
    expect(b.length).toBe(44 + 600);
    restore();
  });

  it('⬇ all .wav is one zip with a WAV per used instrument', async () => {
    mountCodeExportModal(root).open(patchWithTwo(), 0);
    (root.querySelector('#dl-wav-all') as HTMLButtonElement).click();
    expect(names).toEqual(['AmigaKlang-wav.zip']);
    const z = await bytesOf(created[0]!);
    const text = new TextDecoder('latin1').decode(z);
    expect(text).toContain('AmigaKlang 01 kick.wav');
    expect(text).toContain('AmigaKlang 04 lead_a.wav');
    expect(status()).toContain('2 samples');
    restore();
  });

  it('⬇ .xm writes a new Extended Module and says how many samples', async () => {
    mountCodeExportModal(root).open(patchWithTwo(), 0);
    (root.querySelector('#dl-xm') as HTMLButtonElement).click();
    expect(names).toEqual(['exemusic.xm']);
    expect(String.fromCharCode(...(await bytesOf(created[0]!)).subarray(0, 17))).toBe('Extended Module: ');
    expect(status()).toBe('created exemusic.xm — 2 samples, 16 bit mono (C-5 = C-3 in ProTracker)');
    restore();
  });

  it('.mod into existing: keeps the uploaded song and downloads under its name', async () => {
    mountCodeExportModal(root).open(patchWithTwo(), 0);
    const song = new Uint8Array(1084 + 2 * 1024 + 10);
    song[950] = 2; song[953] = 1; song.set([0x4d, 0x2e, 0x4b, 0x2e], 1080);
    song[1084 + 1024 + 5] = 0x77; // pattern 1 data
    upload('up-mod', 'mysong.mod', song);
    await settle(); await settle();
    expect(names).toEqual(['mysong.mod']);
    const out = await bytesOf(created[0]!);
    expect(out.length).toBe(1084 + 2 * 1024 + 1200);
    expect(out[1084 + 1024 + 5]).toBe(0x77);
    expect(status()).toBe('updated mysong.mod — 2 samples, 8 bit');
    restore();
  });

  it('refuses an upload that is no module with V1.5\'s message and downloads nothing', async () => {
    mountCodeExportModal(root).open(patchWithTwo(), 0);
    upload('up-mod', 'x.mod', new Uint8Array(2000));
    await settle(); await settle();
    expect(names).toEqual([]);
    expect(status()).toBe('Not an Amiga mod file!!');
    upload('up-xm', 'x.xm', new Uint8Array(2000));
    await settle(); await settle();
    expect(names).toEqual([]);
    expect(status()).toBe('Not an XM file (Extended Module 1.04)!!');
    restore();
  });

  it('⬇ test .mod plays every instrument and reports the ones that did not fit', () => {
    const p = emptyPatch();
    for (let i = 0; i < 31; i++) {
      const ins = p.instruments[i]!;
      ins.name = `x${i}`; ins.sampleLength = 65534; ins.loopOffset = 2; ins.loopLength = 65532;
      ins.slots = [{ ...emptySlot(), fn: 22, outVar: 1 }];
    }
    mountCodeExportModal(root).open(p, 0);
    (root.querySelector('#dl-test-mod') as HTMLButtonElement).click();
    expect(names).toEqual(['funklang-test.mod']);
    expect(status()).toMatch(/^funklang-test\.mod — \d+ instruments at C-3; not played \(no room in 64 patterns\): \d+–31$/);
    restore();
  });
});
