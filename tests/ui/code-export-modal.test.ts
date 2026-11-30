// @vitest-environment jsdom
//
// EXPORT panel contents: the asm, the assembled .bin, .mod — and the C export
// (funklang's V1.5 C, bit-exact when compiled; see tests/codegen/c-export-native.test.ts).
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/asm/assemble-bin', () => ({
  assembleBin: vi.fn(async () => ({ ok: true, size: 4, bytes: new Uint8Array(4) })),
}));

import { emptyPatch, emptySlot } from '../../src/patch/types';
import { mountCodeExportModal } from '../../src/ui/code-export-modal';
import { emitAkGenerateUnz, emitArmGenerate } from '../../src/asm/akgen';

describe('code export modal', () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('offers asm, bin and mod downloads', () => {
    const modal = mountCodeExportModal(root);
    modal.open(emptyPatch());
    expect(root.querySelector('#dl-asm')).not.toBeNull();
    expect(root.querySelector('#dl-bin')).not.toBeNull();
    expect(root.querySelector('#dl-mod')).not.toBeNull();
  });

  it('offers the C export: the whole set as a .zip and Inst.h alone', () => {
    const p = emptyPatch();
    p.instruments[0]!.sampleLength = 100;
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 64 }];
    mountCodeExportModal(root).open(p);
    const zip = root.querySelector('#dl-c-zip') as HTMLButtonElement;
    const inst = root.querySelector('#dl-inst-h') as HTMLButtonElement;
    expect(zip.disabled).toBe(false);
    expect(inst.disabled).toBe(false);
    expect(root.querySelector('.code-export-inner')!.textContent).toContain('AmigaKlang V1.5');
  });

  it('refuses the C export for a vocoder, with the reason', () => {
    const p = emptyPatch();
    p.instruments[1]!.sampleLength = 100;
    p.instruments[1]!.slots = [{ ...emptySlot(), fn: 24, outVar: 1, val1: 1, val2: 2 }];
    mountCodeExportModal(root).open(p);
    for (const id of ['dl-c-zip', 'dl-inst-h']) {
      const btn = root.querySelector(`#${id}`) as HTMLButtonElement;
      expect(btn.disabled, id).toBe(true);
      expect(btn.title, id).toBe('Instrument 02, slot 1: the vocoder is not supported by funklang, so it has no C.');
    }
  });

  it('the C export stays available while the asm is refused (a bytebeat that does not parse is silent in C too)', () => {
    const p = emptyPatch();
    p.instruments[0]!.sampleLength = 100;
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula: 't*' }];
    mountCodeExportModal(root).open(p);
    expect((root.querySelector('#dl-asm') as HTMLButtonElement).disabled).toBe(true);
    expect((root.querySelector('#dl-c-zip') as HTMLButtonElement).disabled).toBe(false);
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

describe('code export modal · example songs', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('writes the patch into the chosen example song (preselected for the loaded example patch) and downloads it under the song name', async () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const p = emptyPatch();
    p.instruments[0]!.name = 'saw'; p.instruments[0]!.sampleLength = 600;
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 800, gainVal: 64 }];
    const song = new Uint8Array(1084 + 1024);
    song[950] = 1; song.set([0x4d, 0x2e, 0x4b, 0x2e], 1080);
    const index = [
      { song: 'a.mod', patch: 'A.akp' },
      { song: 'Virgill-colombia.mod', patch: 'Virgill - colombia.akp' },
    ];
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('index.json')) return new Response(JSON.stringify(index));
      if (url.endsWith('Virgill-colombia.mod')) return new Response(song);
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;
    const names: string[] = [];
    const blobs: Blob[] = [];
    const origCreate = URL.createObjectURL;
    URL.createObjectURL = ((b: Blob) => { blobs.push(b); return 'blob:x'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { names.push(this.download); };
    try {
      mountCodeExportModal(root, { fetchImpl }).open(p, 0, 'Virgill - colombia.akp');
      const sel = root.querySelector('#ex-song') as HTMLSelectElement;
      await vi.waitFor(() => expect(sel.options.length).toBe(3)); // the label + 2 songs
      expect(sel.value).toBe('Virgill-colombia.mod'); // the loaded patch's own song
      (root.querySelector('#dl-ex-song') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(names).toEqual(['Virgill-colombia.mod']));
      expect(blobs[0]!.size).toBe(1084 + 1024 + 600);
      expect(root.querySelector('#export-status')!.textContent).toBe('updated Virgill-colombia.mod — 1 samples, 8 bit');
    } finally {
      URL.createObjectURL = origCreate;
      HTMLAnchorElement.prototype.click = origClick;
    }
  });
});

describe('code export modal · the sample block budget', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('refuses the code exports while the imports are over 32767 bytes ("Sample block too big"); sample files stay', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const p = emptyPatch();
    p.instruments[0]!.name = 'saw'; p.instruments[0]!.sampleLength = 1000;
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 64 }];
    p.importedSamples[0]!.data = new Int8Array(30000);
    p.importedSamples[1]!.data = new Int8Array(4000);
    mountCodeExportModal(root).open(p);
    for (const id of ['dl-asm', 'dl-bin', 'dl-asm16', 'dl-asm-arm', 'dl-isamp']) {
      expect((root.querySelector(`#${id}`) as HTMLButtonElement).disabled, id).toBe(true);
    }
    const text = root.querySelector('.code-export-inner')!.textContent ?? '';
    expect(text).toContain('Sample block too big: 34000 bytes (max 32767)');
    expect((root.querySelector('#dl-mod') as HTMLButtonElement).disabled).toBe(false);
    expect((root.querySelector('#dl-wav') as HTMLButtonElement).disabled).toBe(false);
  });

  it('ADPCM slots count half: 30000 + 2×2000 ADPCM fits', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const p = emptyPatch();
    p.importedSamples[0]!.data = new Int8Array(30000);
    p.importedSamples[1]!.data = new Int8Array(4000);
    p.importedSamples[1]!.adpcm = true;
    mountCodeExportModal(root).open(p);
    expect(root.querySelector('.code-export-inner')!.textContent).not.toContain('Sample block too big');
    expect((root.querySelector('#dl-asm') as HTMLButtonElement).disabled).toBe(false);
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

describe('code export modal · V1.5 16-bit (UNZ) and Archimedes asm', () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  const saw = (): ReturnType<typeof emptyPatch> => {
    const p = emptyPatch();
    p.instruments[0]!.name = 'saw'; p.instruments[0]!.sampleLength = 1000;
    p.instruments[0]!.slots = [{ ...emptySlot(), fn: 2, outVar: 1, freqVal: 500, gainVal: 64 }];
    return p;
  };

  /** Click `sel`; resolve the downloaded file's name and text. */
  async function downloadOf(sel: string): Promise<{ name: string; text: string }> {
    const blobs: Blob[] = [];
    const names: string[] = [];
    const origCreate = URL.createObjectURL;
    const origClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = ((b: Blob) => { blobs.push(b); return 'blob:x'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { names.push(this.download); };
    try {
      (root.querySelector(sel) as HTMLButtonElement).click();
    } finally {
      URL.createObjectURL = origCreate;
      HTMLAnchorElement.prototype.click = origClick;
    }
    expect(blobs.length).toBe(1);
    const text = await new Promise<string>((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result as string);
      fr.readAsText(blobs[0]!);
    });
    return { name: names[0]!, text };
  }

  it('downloads exemusic16.asm (aklang2asm -unz) and arcmusic.asm (aklang2asm -arm)', async () => {
    const p = saw();
    mountCodeExportModal(root).open(p);
    const u = root.querySelector('#dl-asm16') as HTMLButtonElement;
    const a = root.querySelector('#dl-asm-arm') as HTMLButtonElement;
    expect(u.textContent).toContain('exemusic16.asm');
    expect(a.textContent).toContain('arcmusic.asm');
    expect(u.disabled).toBe(false);
    expect(a.disabled).toBe(false);
    expect(await downloadOf('#dl-asm16')).toEqual({ name: 'exemusic16.asm', text: emitAkGenerateUnz(p) });
    expect(await downloadOf('#dl-asm-arm')).toEqual({ name: 'arcmusic.asm', text: emitArmGenerate(p) });
  });

  it('refuses both while an instrument has an error (V1.5 CanExport)', () => {
    const p = saw();
    p.instruments[1]!.name = 'bad'; p.instruments[1]!.sampleLength = 1000;
    p.instruments[1]!.slots = [{ ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula: 't*' }];
    mountCodeExportModal(root).open(p);
    expect((root.querySelector('#dl-asm16') as HTMLButtonElement).disabled).toBe(true);
    expect((root.querySelector('#dl-asm-arm') as HTMLButtonElement).disabled).toBe(true);
  });

  it('refuses only the target aklang2asm refuses, with its reason (vol without an input: -arm only)', () => {
    const p = saw();
    p.instruments[0]!.slots.push({ ...emptySlot(), fn: 1, outVar: 2, val1: 0, gain: 4, gainVal: 0 });
    mountCodeExportModal(root).open(p);
    const a = root.querySelector('#dl-asm-arm') as HTMLButtonElement;
    expect(a.disabled).toBe(true);
    expect(a.title).toContain('-arm: vol');
    expect((root.querySelector('#dl-asm16') as HTMLButtonElement).disabled).toBe(false);
    expect((root.querySelector('#dl-asm') as HTMLButtonElement).disabled).toBe(false);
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
    await vi.waitFor(() => expect(names).toEqual(['mysong.mod']));
    const out = await bytesOf(created[0]!);
    expect(out.length).toBe(1084 + 2 * 1024 + 1200);
    expect(out[1084 + 1024 + 5]).toBe(0x77);
    expect(status()).toBe('updated mysong.mod — 2 samples, 8 bit');
    restore();
  });

  it('refuses an upload that is no module with V1.5\'s message and downloads nothing', async () => {
    mountCodeExportModal(root).open(patchWithTwo(), 0);
    upload('up-mod', 'x.mod', new Uint8Array(2000));
    await vi.waitFor(() => expect(status()).toBe('Not an Amiga mod file!!'));
    expect(names).toEqual([]);
    upload('up-xm', 'x.xm', new Uint8Array(2000));
    await vi.waitFor(() => expect(status()).toBe('Not an XM file (Extended Module 1.04)!!'));
    expect(names).toEqual([]);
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
