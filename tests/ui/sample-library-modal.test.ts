// @vitest-environment jsdom
//
// The SAMPLES popup (sample library): 12 import slots with the V1.5 budget. A
// loaded file is written to the selected slot at once; every edit (channel, rate
// knob, trim, ADPCM, name) writes the slot live, one undo step per gesture;
// selecting a slot restores its editor (from the session's original audio while
// it is in memory, else its stored data). ▶ / Space play the slot as the Amiga
// will, at the note picked in the popup.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PatchModel } from '../../src/patch/model';
import { HistoryManager } from '../../src/patch/history';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import { mountSampleLibraryModal } from '../../src/ui/sample-library-modal';
import type { AudioDecoder } from '../../src/ui/sample-import';
import { convertSample } from '../../src/ui/sample-import';
import { adpcmRoundTrip } from '../../src/dsp/adpcm';
import { noteRateHz } from '../../src/ui/note-table';

// jsdom has no canvas: the wave view's painting is a no-op here.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;

const N = 20000;
const LEFT = Float32Array.from({ length: N }, (_, i) => 0.6 * Math.sin(i / 9));
const RIGHT = Float32Array.from({ length: N }, (_, i) => (i % 50 < 25 ? 0.3 : -0.3));
const AUDIO = { rate: 16574, channels: [Float64Array.from(LEFT), Float64Array.from(RIGHT)] };
const conv = (mode: 'left' | 'right' | 'mix', rate = 16574): Int8Array => convertSample(AUDIO, mode, rate);

function setup(patch = emptyPatch()) {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  document.body.appendChild(root);
  const model = new PatchModel(patch);
  const history = new HistoryManager(model, { coalesceWindowMs: 1e9 });
  const play = vi.fn();
  const decode = vi.fn(async () => ({
    sampleRate: 16574, numberOfChannels: 2, length: N,
    getChannelData: (c: number) => (c === 0 ? LEFT : RIGHT),
  })) as ReturnType<typeof vi.fn> & AudioDecoder;
  const sealUndo = vi.fn(() => history.sealCoalesce());
  const modal = mountSampleLibraryModal(root, { model, play, decode, sealUndo });
  modal.open();
  const $ = <T extends HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const load = async (name = 'loop.mp3'): Promise<void> => {
    const input = $<HTMLInputElement>('#smp-file');
    const file = { name, arrayBuffer: async () => new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]).buffer };
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    const before = model.events;
    let done = false;
    const off = before.on(() => { done = true; });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(done || $('#smp-error').textContent !== '').toBe(true));
    off();
  };
  const row = (k: number): HTMLElement => root.querySelector(`tr[data-slot="${k}"]`) as HTMLElement;
  const select = (k: number): void => (row(k).querySelector('.smp-name') as HTMLElement).click();
  /** Type a value into a knob (double-click opens its editor, Enter applies). */
  const setKnob = (host: string, v: number): void => {
    $(`${host} .kval`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const ed = $<HTMLInputElement>(`${host} input.kedit`);
    ed.value = String(v);
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };
  const knob = (host: string): number => Number($(`${host} .kbar`).getAttribute('aria-valuenow'));
  const knobMax = (host: string): number => Number($(`${host} .kbar`).getAttribute('aria-valuemax'));
  const channel = (mode: string): void => {
    ([...root.querySelectorAll('.smp-channel label')].find((l) => l.textContent!.trim() === mode) as HTMLLabelElement).click();
  };
  const toggle = (sel: string): void => {
    const el = $<HTMLInputElement>(sel);
    el.checked = !el.checked;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const pickNote = (note: string): void => {
    const sel = $<HTMLSelectElement>('#smp-note');
    sel.value = note;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const slotData = (k: number): number[] => [...model.patch.importedSamples[k]!.data];
  const played = (i = -1): { s: number[]; rate: number } => {
    const c = play.mock.calls.at(i)! as [Int16Array, number];
    return { s: [...c[0]], rate: c[1] };
  };
  return { root, model, history, play, decode, sealUndo, modal, $, load, row, select, setKnob, knob, knobMax, channel, toggle, pickNote, slotData, played };
}

const x256 = (d: ArrayLike<number>): number[] => [...Array.from(d)].map((v) => v * 256);

beforeEach(() => { document.body.innerHTML = ''; });

describe('SAMPLES popup — slot list', () => {
  it('lists the 12 import slots with name, length, ADPCM and the budget (ADPCM counts half)', () => {
    const p = emptyPatch();
    p.importedSamples[0] = { name: 'kick', data: new Int8Array(1000), adpcm: false };
    p.importedSamples[9] = { name: 'pad', data: new Int8Array(3001), adpcm: true };
    const { root, $ } = setup(p);
    const rows = root.querySelectorAll('tr[data-slot]');
    expect(rows.length).toBe(12);
    expect(rows[0]!.textContent).toContain('kick');
    expect(rows[0]!.textContent).toContain('1000');
    expect(rows[3]!.textContent).toContain('(empty)');
    expect((rows[9]!.querySelector('.smp-row-adpcm') as HTMLInputElement).checked).toBe(true);
    expect(rows[9]!.textContent).toContain('1501');
    expect($('#smp-budget').textContent).toContain('2501 / 32767');
  });

  it('the row ADPCM box toggles the slot; ✕ clears it (undoable)', () => {
    const p = emptyPatch();
    p.importedSamples[2] = { name: 'snare', data: new Int8Array(800), adpcm: false };
    const { model, history, $, row } = setup(p);
    const box = row(2).querySelector('.smp-row-adpcm') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(model.patch.importedSamples[2]!.adpcm).toBe(true);
    expect($('#smp-budget').textContent).toContain('400 / 32767');
    (row(2).querySelector('.smp-row-clear') as HTMLButtonElement).click();
    expect(model.patch.importedSamples[2]).toEqual({ name: 'Sample_3', data: new Int8Array(0), adpcm: false });
    history.undo();
    expect(model.patch.importedSamples[2]!.name).toBe('snare');
    expect(row(2).textContent).toContain('snare');
  });

  it('the wheel over the list steps the selected slot (wrapping, like the instrument list) and loads it', () => {
    const p = emptyPatch();
    p.importedSamples[1] = { name: 'two', data: new Int8Array(300), adpcm: false };
    const { $, root, select } = setup(p);
    const wheel = (dy: number): boolean => $('#smp-list').dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
    const selected = (): string | undefined => (root.querySelector('tr.smp-selected') as HTMLElement | null)?.dataset['slot'];
    expect(wheel(100)).toBe(false); // the list doesn't scroll itself: the selection does
    expect(selected()).toBe('0');
    wheel(100);
    expect(selected()).toBe('1');
    expect($('.smp-wave-meta').textContent).toContain('len 300');
    wheel(-100); wheel(-100);
    expect(selected()).toBe('11'); // wraps past the top
    select(11); wheel(100);
    expect(selected()).toBe('0'); // and past the bottom
  });

  it('selecting a slot (click or wheel) plays it, like the instrument list; an empty slot is silent', () => {
    const p = emptyPatch();
    p.importedSamples[1] = { name: 'two', data: Int8Array.from({ length: 300 }, (_, i) => (i % 20) - 10), adpcm: false };
    const { $, select, play, played } = setup(p);
    select(1);
    expect(play).toHaveBeenCalledTimes(1);
    expect(played().s.length).toBe(300);
    expect(played().rate).toBe(noteRateHz('C-3'));
    select(4);
    expect(play).toHaveBeenCalledTimes(1);
    $('#smp-list').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    $('#smp-list').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    $('#smp-list').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    expect(play).toHaveBeenCalledTimes(2); // landed on slot 2 (index 1) again
  });

  it('the wheel scrolls the list so the selected row sits below the sticky header (not under it)', () => {
    const { $, root } = setup();
    const list = $('#smp-list');
    const ROW = 20, HEAD = 24, VIEW = 100; // list box: top 0, 100 px tall; header 24 px; rows 20 px from y = 24 in content
    let top = 0;
    Object.defineProperty(list, 'scrollTop', { get: () => top, set: (v: number) => { top = Math.max(0, v); }, configurable: true });
    const rect = (y: number, h: number): DOMRect => ({ top: y, bottom: y + h, height: h, left: 0, right: 0, width: 0, x: 0, y, toJSON: () => ({}) }) as DOMRect;
    list.getBoundingClientRect = () => rect(0, VIEW);
    (root.querySelector('#smp-list thead') as HTMLElement).getBoundingClientRect = () => rect(0, HEAD);
    const rowRect = (k: number): DOMRect => rect(HEAD + k * ROW - top, ROW);
    HTMLTableRowElement.prototype.getBoundingClientRect = function (this: HTMLTableRowElement) {
      return this.dataset['slot'] !== undefined ? rowRect(Number(this.dataset['slot'])) : rect(0, HEAD);
    };
    const wheel = (dy: number): void => { list.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })); };
    for (let i = 0; i < 8; i++) wheel(100); // slot 8 (index 7)
    expect(rowRect(7).bottom).toBeLessThanOrEqual(VIEW);
    for (let k = 6; k >= 0; k--) {
      wheel(-100);
      expect(rowRect(k).top, `slot ${k + 1}`).toBeGreaterThanOrEqual(HEAD);
      expect(rowRect(k).bottom).toBeLessThanOrEqual(VIEW);
    }
    delete (HTMLTableRowElement.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  });

  it('ADPCM is toggled only in the list (no second ADPCM box in the editor)', () => {
    const { root } = setup();
    expect(root.querySelector('#smp-adpcm')).toBeNull();
    expect(root.querySelectorAll('.smp-row-adpcm').length).toBe(12);
  });

  it('no intro paragraph and no Save button: the panel copy is terse (the help modal explains)', () => {
    const { root, $ } = setup();
    expect(root.textContent).not.toContain('Pick a slot, then load');
    expect(root.querySelector('.samples-inner .size-breakdown-note')).toBeNull();
    expect($('#smp-save')).toBeNull();
  });
});

describe('SAMPLES popup — loading writes the slot', () => {
  it('a loaded file goes straight into the selected slot: mixed, the C-3 rate, all of it, named after the file', async () => {
    const { load, select, slotData, model, $, decode } = setup();
    select(4);
    await load('My Loop.wav.mp3');
    expect(decode).toHaveBeenCalledTimes(1);
    expect(slotData(4)).toEqual([...conv('mix')]);
    expect(model.patch.importedSamples[4]!.name).toBe('My Loop.wav');
    expect($('#smp-source').textContent).toMatch(/16574 Hz.*2 ch/);
    expect($<HTMLInputElement>('#smp-name').value).toBe('My Loop.wav');
  });

  it('with nothing selected it takes the first empty slot (slot 1 when none is empty)', async () => {
    const p = emptyPatch();
    p.importedSamples[0] = { name: 'a', data: new Int8Array(10), adpcm: false };
    p.importedSamples[1] = { name: 'b', data: new Int8Array(10), adpcm: false };
    const s1 = setup(p);
    expect(s1.$('#smp-target').textContent).toBe('3');
    await s1.load();
    expect(s1.slotData(2).length).toBe(N);
    expect(s1.row(2).classList.contains('smp-selected')).toBe(true);
    const full = emptyPatch();
    for (let k = 0; k < 12; k++) full.importedSamples[k] = { name: `s${k}`, data: new Int8Array(10), adpcm: false };
    const s2 = setup(full);
    await s2.load();
    expect(s2.slotData(0).length).toBe(N);
  });

  it('a name another slot uses gets a number; the load is one undo step', async () => {
    const p = emptyPatch();
    p.importedSamples[0] = { name: 'loop', data: new Int8Array(10), adpcm: false };
    const { load, select, model, history } = setup(p);
    select(3);
    await load('loop.wav');
    expect(model.patch.importedSamples[3]!.name).toBe('loop 2');
    history.undo();
    expect(model.patch.importedSamples[3]!.data.length).toBe(0);
  });

  it('over the budget nothing is trimmed for you: the popup says the sample block is too big', async () => {
    const p = emptyPatch();
    p.importedSamples[5] = { name: 'big', data: new Int8Array(30000), adpcm: false };
    const { $, load, select, slotData, setKnob, knob, toggle } = setup(p);
    const over = (): boolean => !$('#smp-over-msg').classList.contains('hidden');
    select(0);
    expect(over()).toBe(false);
    await load();
    expect(slotData(0).length).toBe(N); // all of it: no autotrim to the budget
    expect($('#smp-budget').textContent).toContain(`${30000 + N} / 32767`);
    expect($('#smp-budget').classList.contains('smp-over')).toBe(true);
    expect(over()).toBe(true);
    expect($('#smp-over-msg').textContent).toContain('Sample block too big');
    expect($('#smp-max').textContent).toContain('65534'); // only the per-sample limit
    setKnob('#smp-end', 9000);
    expect(knob('#smp-end')).toBe(9000);
    expect(over()).toBe(true); // 39000
    toggle('tr.smp-selected .smp-row-adpcm'); // stored 4500 → 34500, still over
    expect(over()).toBe(true);
    setKnob('#smp-end', 4000); // ADPCM 2000 → 32000: fits
    expect(over()).toBe(false);
    expect($('#smp-budget').classList.contains('smp-over')).toBe(false);
    toggle('tr.smp-selected .smp-row-adpcm'); // off: the slot keeps its 4000 samples (no shrink) and the block is too big again
    expect(slotData(0).length).toBe(4000);
    expect(over()).toBe(true);
  });
});

describe('SAMPLES popup — live edits', () => {
  it('channel: clicking a label writes that channel to the slot; a mono file says "mono"', async () => {
    const { $, load, slotData, channel, root, decode, select } = setup();
    await load();
    channel('left');
    expect($<HTMLInputElement>('input[name="smp-channel"][value="left"]').checked).toBe(true);
    expect(slotData(0)).toEqual([...conv('left')]);
    channel('right');
    expect(slotData(0)).toEqual([...conv('right')]);
    expect($('#smp-mono').classList.contains('hidden')).toBe(true);
    decode.mockImplementation(async () => ({ sampleRate: 16574, numberOfChannels: 1, length: N, getChannelData: () => LEFT }));
    select(1);
    await load();
    const radios = [...root.querySelectorAll<HTMLInputElement>('input[name="smp-channel"]')];
    expect(radios.every((r) => r.disabled)).toBe(true);
    expect($('#smp-mono').classList.contains('hidden')).toBe(false);
  });

  it('rate is a knob (the shared component): range up to the source rate, the slot follows it', async () => {
    const { $, load, slotData, setKnob, knob, knobMax } = setup();
    await load();
    expect($('#smp-rate .knob')).not.toBeNull();
    expect(knob('#smp-rate')).toBe(16574);
    expect(knobMax('#smp-rate')).toBe(16574);
    setKnob('#smp-rate', 8287);
    expect(slotData(0)).toEqual([...conv('mix', 8287)]);
    expect(knob('#smp-end')).toBe(N / 2);
    setKnob('#smp-rate', 99999); // above the source rate: clamped to it
    expect(knob('#smp-rate')).toBe(16574);
  });

  it('a wave-view trim drag writes the slot live and is ONE undo step', async () => {
    const { root, load, slotData, history, sealUndo } = setup();
    await load();
    const canvas = root.querySelector('#smp-wave canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 140, width: 1000, height: 140, x: 0, y: 0, toJSON: () => '' });
    const m = (el: EventTarget, type: string, x: number): void => { el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 70, bubbles: true })); };
    m(canvas, 'mousedown', 1000);
    for (const x of [900, 800, 700]) m(document, 'mousemove', x);
    expect(slotData(0).length).toBe(14000);
    m(document, 'mouseup', 700);
    expect(sealUndo).toHaveBeenCalled();
    history.undo();
    expect(slotData(0).length).toBe(N);
  });

  it('name: typing renames the slot live (one undo step); a taken name gets a number', async () => {
    const p = emptyPatch();
    p.importedSamples[3] = { name: 'kick', data: new Int8Array(10), adpcm: false };
    const { $, load, model, history } = setup(p);
    await load('loop.wav');
    const name = $<HTMLInputElement>('#smp-name');
    for (const v of ['k', 'ki', 'kick']) { name.value = v; name.dispatchEvent(new Event('input', { bubbles: true })); }
    name.dispatchEvent(new Event('change', { bubbles: true }));
    expect(model.patch.importedSamples[0]!.name).toBe('kick 2');
    expect(name.value).toBe('kick 2');
    history.undo();
    expect(model.patch.importedSamples[0]!.name).toBe('loop');
  });
});

describe('SAMPLES popup — preview', () => {
  it('▶ / Space play the slot as the Amiga will, at the note picked in the popup (default C-3)', async () => {
    const { $, load, setKnob, play, played, pickNote } = setup();
    await load();
    setKnob('#smp-start', 100);
    setKnob('#smp-end', 1100);
    expect($('#smp-note').tagName).toBe('SELECT');
    expect($('#smp-note').classList.contains('note-select')).toBe(true);
    expect($('#smp-play').textContent).toBe('▶ play'); // the note is in its own select
    $<HTMLButtonElement>('#smp-play').click();
    expect(played()).toEqual({ s: x256(conv('mix').subarray(100, 1100)), rate: noteRateHz('C-3') });
    pickNote('A-2');
    expect($('#smp-play').textContent).toBe('▶ play');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    expect(play).toHaveBeenCalledTimes(2);
    expect(played()).toEqual({ s: x256(conv('mix').subarray(100, 1100)), rate: noteRateHz('A-2') });
  });

  it('the popup note does not touch the stored rate', async () => {
    const { load, pickNote, slotData, knob } = setup();
    await load();
    pickNote('C-1');
    expect(knob('#smp-rate')).toBe(16574);
    expect(slotData(0)).toEqual([...conv('mix')]);
  });

  it('what plays follows the channel, the rate and ADPCM', async () => {
    const { $, load, channel, setKnob, toggle, played } = setup();
    await load();
    setKnob('#smp-end', 2000);
    channel('left');
    $<HTMLButtonElement>('#smp-play').click();
    expect(played().s).toEqual(x256(conv('left').subarray(0, 2000)));
    setKnob('#smp-rate', 8287);
    $<HTMLButtonElement>('#smp-play').click();
    expect(played().s).toEqual(x256(conv('left', 8287).subarray(0, 1000)));
    toggle('tr.smp-selected .smp-row-adpcm');
    $<HTMLButtonElement>('#smp-play').click();
    expect(played().s).toEqual(x256(adpcmRoundTrip(conv('left', 8287).slice(0, 1000))));
  });

  it('Space in the name field types a space instead of playing', async () => {
    const { $, load, play } = setup();
    await load();
    const name = $<HTMLInputElement>('#smp-name');
    name.focus();
    name.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    expect(play).not.toHaveBeenCalled();
  });
});

describe('SAMPLES popup — selecting a slot loads it into the editor', () => {
  it('restores channel, rate, trim, name and the source while its audio is in memory', async () => {
    const { $, load, select, channel, setKnob, knob, slotData } = setup();
    select(0);
    await load('one.wav');
    channel('left');
    setKnob('#smp-rate', 8287);
    setKnob('#smp-start', 200);
    setKnob('#smp-end', 4000);
    select(1);
    await load('two.wav');
    expect($<HTMLInputElement>('input[name="smp-channel"][value="mix"]').checked).toBe(true);
    select(0);
    expect($<HTMLInputElement>('input[name="smp-channel"][value="left"]').checked).toBe(true);
    expect(knob('#smp-rate')).toBe(8287);
    expect([knob('#smp-start'), knob('#smp-end')]).toEqual([200, 4000]);
    expect($<HTMLInputElement>('#smp-name').value).toBe('one');
    expect($('#smp-source').textContent).toContain('one.wav');
    expect($('.smp-wave-meta').textContent).toContain(`len ${N / 2}`);
    expect(slotData(0)).toEqual([...conv('left', 8287).subarray(200, 4000)]);
  });

  it('a slot without its original audio shows its stored data; channel and rate are hidden', () => {
    const p = emptyPatch();
    const stored = Int8Array.from({ length: 1000 }, (_, i) => (i % 200) - 100);
    p.importedSamples[6] = { name: 'from file', data: stored, adpcm: false };
    const { $, select, knob } = setup(p);
    select(6);
    expect($('.smp-wave-meta').textContent).toContain('len 1000');
    expect([knob('#smp-start'), knob('#smp-end')]).toEqual([0, 1000]);
    expect($('#smp-source').textContent).toContain('stored');
    expect($('.smp-channel').classList.contains('hidden')).toBe(true);
    expect($('.smp-rate-row').classList.contains('hidden')).toBe(true);
  });

  it('channel and rate show again for a slot whose original audio is in memory, and hide for an empty slot', async () => {
    const { $, load, select } = setup();
    select(2);
    expect($('.smp-channel').classList.contains('hidden')).toBe(true);
    expect($('.smp-rate-row').classList.contains('hidden')).toBe(true);
    await load();
    expect($('.smp-channel').classList.contains('hidden')).toBe(false);
    expect($('.smp-rate-row').classList.contains('hidden')).toBe(false);
    expect($('#smp-trim').classList.contains('hidden')).toBe(true); // live trim over the original: no button
  });

  it('stored data: the trim is a selection; TRIM cuts the slot to it (one undo step) and the view shows the shorter sample', () => {
    const p = emptyPatch();
    const stored = Int8Array.from({ length: 1000 }, (_, i) => (i % 200) - 100);
    p.importedSamples[6] = { name: 'from file', data: stored, adpcm: false };
    const { $, select, setKnob, knob, slotData, history, play } = setup(p);
    select(6);
    const trimBtn = $<HTMLButtonElement>('#smp-trim');
    expect(trimBtn.classList.contains('hidden')).toBe(false);
    expect(trimBtn.disabled).toBe(true); // nothing selected away yet
    setKnob('#smp-start', 100);
    setKnob('#smp-end', 600);
    expect(slotData(6)).toEqual([...stored]); // not written until TRIM
    expect(trimBtn.disabled).toBe(false);
    $<HTMLButtonElement>('#smp-play').click(); // ▶ plays the selection
    expect((play.mock.calls.at(-1)![0] as Int16Array).length).toBe(500);
    trimBtn.click();
    expect(slotData(6)).toEqual([...stored.subarray(100, 600)]);
    expect($('.smp-wave-meta').textContent).toContain('len 500');
    expect([knob('#smp-start'), knob('#smp-end')]).toEqual([0, 500]);
    expect(trimBtn.disabled).toBe(true);
    history.undo();
    expect(slotData(6)).toEqual([...stored]);
    expect($('.smp-wave-meta').textContent).toContain('len 1000');
  });

  it('an empty slot shows an empty editor with LOAD', () => {
    const { $, select } = setup();
    select(2);
    expect($('.smp-wave-meta').textContent).toBe('(no sample)');
    expect($('#smp-target').textContent).toBe('3');
    expect($<HTMLButtonElement>('#smp-play').disabled).toBe(true);
    expect($<HTMLInputElement>('#smp-name').disabled).toBe(true);
  });

  it('undo while the popup is open puts the editor back too', async () => {
    const { load, setKnob, knob, history, sealUndo } = setup();
    await load();
    setKnob('#smp-end', 5000);
    sealUndo();
    setKnob('#smp-end', 3000);
    history.undo();
    expect(knob('#smp-end')).toBe(5000);
  });

  it('Escape closes the popup', () => {
    const { modal } = setup();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(modal.isOpen()).toBe(false);
  });
});

describe('SAMPLES popup — drag a sample to another slot', () => {
  const ptr = (type: string, x: number, y: number, pointerType = 'touch'): Event => {
    const Ctor = (globalThis as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
    const e = new Ctor(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    if (!('pointerId' in e) || (e as PointerEvent).pointerId === undefined) Object.defineProperty(e, 'pointerId', { value: 7 });
    Object.defineProperty(e, 'pointerType', { value: pointerType });
    return e;
  };
  /** Drag slot `a`'s ⠿ handle and drop it on slot `b` (elementFromPoint stubbed: jsdom has no layout). */
  const dragDrop = (s: ReturnType<typeof setup>, a: number, b: number): void => {
    const target = s.row(b).querySelector('.smp-name') as HTMLElement;
    (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = () => target;
    (s.row(a).querySelector('.smp-drag') as HTMLElement).dispatchEvent(ptr('pointerdown', 10, 10));
    document.dispatchEvent(ptr('pointermove', 10, 50));
    expect(s.row(b).classList.contains('smp-drop')).toBe(true);
    document.dispatchEvent(ptr('pointerup', 10, 50));
  };

  it('dropping slot A on slot B swaps them, remaps the imported ops, one undo step; the session source follows', async () => {
    const p = emptyPatch();
    p.importedSamples[5] = { name: 'hat', data: Int8Array.of(1, 2, 3, 4), adpcm: false };
    p.instruments[0] = { ...p.instruments[0]!, sampleLength: 64, slots: [{ ...emptySlot(), fn: 20, gain: 0, outVar: 1 }] };
    const s = setup(p);
    s.select(0);
    await s.load('one.wav');
    s.channel('left');
    dragDrop(s, 0, 5);
    expect(s.model.patch.importedSamples[5]!.name).toBe('one');
    expect(s.model.patch.importedSamples[0]!.name).toBe('hat');
    expect(s.model.patch.instruments[0]!.slots[0]!.gain).toBe(5);
    expect(s.row(5).classList.contains('smp-selected')).toBe(true); // the selection follows the sample
    expect(s.$<HTMLInputElement>('input[name="smp-channel"][value="left"]').checked).toBe(true);
    expect(s.$('#smp-source').textContent).toContain('one.wav');
    s.history.undo();
    expect(s.model.patch.importedSamples[0]!.name).toBe('one');
    expect(s.model.patch.instruments[0]!.slots[0]!.gain).toBe(0);
  });

  it('with a mouse the whole row drags (past a few pixels); a plain click still just selects', async () => {
    const p = emptyPatch();
    p.importedSamples[5] = { name: 'hat', data: Int8Array.of(1, 2, 3, 4), adpcm: false };
    p.importedSamples[8] = { name: 'kick', data: Int8Array.of(5, 6), adpcm: false };
    const s = setup(p);
    const target = s.row(2).querySelector('.smp-name') as HTMLElement;
    (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = () => target;
    // a click without movement: no move
    (s.row(8).querySelector('.smp-name') as HTMLElement).dispatchEvent(ptr('pointerdown', 10, 10, 'mouse'));
    document.dispatchEvent(ptr('pointerup', 10, 11, 'mouse'));
    expect(s.model.patch.importedSamples[8]!.name).toBe('kick');
    // a drag from the row's name: moves slot 6 (index 5) to the empty slot 3 (index 2)
    (s.row(5).querySelector('.smp-name') as HTMLElement).dispatchEvent(ptr('pointerdown', 10, 10, 'mouse'));
    document.dispatchEvent(ptr('pointermove', 10, 40, 'mouse'));
    expect(s.row(2).classList.contains('smp-drop')).toBe(true);
    document.dispatchEvent(ptr('pointerup', 10, 40, 'mouse'));
    expect(s.model.patch.importedSamples[2]!.name).toBe('hat');
    expect(s.model.patch.importedSamples[5]!.data.length).toBe(0);
  });

  it('a finger on the row (not the handle) does not drag, so the list still scrolls', async () => {
    const p = emptyPatch();
    p.importedSamples[5] = { name: 'hat', data: Int8Array.of(1, 2, 3, 4), adpcm: false };
    const s = setup(p);
    const target = s.row(2).querySelector('.smp-name') as HTMLElement;
    (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = () => target;
    (s.row(5).querySelector('.smp-name') as HTMLElement).dispatchEvent(ptr('pointerdown', 10, 10, 'touch'));
    document.dispatchEvent(ptr('pointermove', 10, 40, 'touch'));
    document.dispatchEvent(ptr('pointerup', 10, 40, 'touch'));
    expect(s.model.patch.importedSamples[5]!.name).toBe('hat');
  });

  it('a drop on an empty slot is a move; an empty slot has no handle', async () => {
    const s = setup();
    await s.load('one.wav');
    expect(s.row(3).querySelector('.smp-drag')!.textContent).toBe('');
    dragDrop(s, 0, 3);
    expect(s.slotData(3).length).toBe(N);
    expect(s.slotData(0).length).toBe(0);
  });
});
