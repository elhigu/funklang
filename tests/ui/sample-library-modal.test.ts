// @vitest-environment jsdom
//
// The SAMPLES popup (sample library): 12 import slots with the V1.5 budget; load
// any audio (decodeAudioData is mocked here), pick the channel and rate, trim in
// the wave view, ▶ / Space plays exactly the trimmed range as the Amiga will, and
// Save writes the slot.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PatchModel } from '../../src/patch/model';
import { emptyPatch } from '../../src/patch/types';
import { mountSampleLibraryModal } from '../../src/ui/sample-library-modal';
import type { AudioDecoder } from '../../src/ui/sample-import';
import { convertSample } from '../../src/ui/sample-import';
import { adpcmRoundTrip } from '../../src/dsp/adpcm';

// jsdom has no canvas: the wave view's painting is a no-op here.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;

const N = 20000;
const LEFT = Float32Array.from({ length: N }, (_, i) => 0.6 * Math.sin(i / 9));
const RIGHT = Float32Array.from({ length: N }, (_, i) => (i % 50 < 25 ? 0.3 : -0.3));

function setup(patch = emptyPatch()) {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  document.body.appendChild(root);
  const model = new PatchModel(patch);
  const play = vi.fn();
  const decode: AudioDecoder = vi.fn(async () => ({
    sampleRate: 16574, numberOfChannels: 2, length: N,
    getChannelData: (c: number) => (c === 0 ? LEFT : RIGHT),
  }));
  const modal = mountSampleLibraryModal(root, { model, play, decode });
  modal.open();
  const $ = <T extends HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const load = async (name = 'loop.mp3'): Promise<void> => {
    const input = $<HTMLInputElement>('#smp-file');
    const file = { name, arrayBuffer: async () => new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]).buffer };
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect($('#smp-editor').classList.contains('hidden')).toBe(false));
  };
  const setVal = (sel: string, v: string): void => {
    const el = $<HTMLInputElement>(sel);
    el.value = v;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const pick = (sel: string): void => {
    const el = $<HTMLInputElement>(sel);
    el.checked = !el.checked;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  return { root, model, play, decode, modal, $, load, setVal, pick };
}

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

  it('the row ADPCM box toggles the slot; ✕ clears it', () => {
    const p = emptyPatch();
    p.importedSamples[2] = { name: 'snare', data: new Int8Array(800), adpcm: false };
    const { root, model, $ } = setup(p);
    const box = root.querySelector('tr[data-slot="2"] .smp-row-adpcm') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(model.patch.importedSamples[2]!.adpcm).toBe(true);
    expect($('#smp-budget').textContent).toContain('400 / 32767');
    (root.querySelector('tr[data-slot="2"] .smp-row-clear') as HTMLButtonElement).click();
    expect(model.patch.importedSamples[2]).toEqual({ name: 'Sample_3', data: new Int8Array(0), adpcm: false });
  });
});

describe('SAMPLES popup — load, channel, rate, trim, play, save', () => {
  it('loads through decodeAudioData and selects the whole sample (mixed channels)', async () => {
    const { $, load, decode } = setup();
    await load();
    expect(decode).toHaveBeenCalledTimes(1);
    expect($('#smp-source').textContent).toMatch(/16574 Hz.*2 ch/);
    expect($<HTMLInputElement>('#smp-start').value).toBe('0');
    expect($<HTMLInputElement>('#smp-end').value).toBe(String(N));
    expect($<HTMLInputElement>('#smp-name').value).toBe('loop');
  });

  it('channel select: left / right / mixed change what is saved', async () => {
    const { $, load, model, setVal } = setup();
    await load();
    const audio = { rate: 16574, channels: [Float64Array.from(LEFT), Float64Array.from(RIGHT)] };
    for (const mode of ['left', 'right', 'mix'] as const) {
      const radio = $<HTMLInputElement>(`input[name="smp-channel"][value="${mode}"]`);
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
      setVal('#smp-end', '1000');
      $<HTMLButtonElement>('#smp-save').click();
      expect([...model.patch.importedSamples[0]!.data]).toEqual([...convertSample(audio, mode, 16574).subarray(0, 1000)]);
    }
  });

  it('rate → output length, and the pitch / speed at C-3', async () => {
    const { $, load, setVal } = setup();
    await load();
    expect($('#smp-speed').textContent).toContain('original pitch at C-3');
    setVal('#smp-rate', '8287');
    expect($<HTMLInputElement>('#smp-end').value).toBe(String(N / 2));
    expect($('#smp-speed').textContent).toContain('2.00× speed');
    setVal('#smp-rate', '99999'); // above the source rate (16574): clamped to it
    expect($<HTMLInputElement>('#smp-rate').value).toBe('16574');
  });

  it('trim is clamped: min 2 samples (even), max what the budget leaves, ADPCM counting half', async () => {
    const p = emptyPatch();
    p.importedSamples[5] = { name: 'big', data: new Int8Array(30000), adpcm: false };
    const { $, load, setVal, pick } = setup(p);
    await load();
    expect($<HTMLInputElement>('#smp-end').value).toBe('2766'); // 32767 − 30000, even
    expect($('#smp-max').textContent).toContain('2766');
    setVal('#smp-end', '9000');
    expect($<HTMLInputElement>('#smp-end').value).toBe('2766');
    pick('#smp-adpcm'); // ADPCM: twice the samples fit
    expect($('#smp-max').textContent).toContain('5534');
    setVal('#smp-end', '9000');
    expect($<HTMLInputElement>('#smp-end').value).toBe('5534');
    setVal('#smp-start', '5533');
    expect($<HTMLInputElement>('#smp-start').value).toBe('5532');
    expect($('#smp-len').textContent).toContain('2 samples');
    pick('#smp-adpcm'); // off again: the selection shrinks back into the budget
    expect(Number($<HTMLInputElement>('#smp-end').value) - Number($<HTMLInputElement>('#smp-start').value)).toBeLessThanOrEqual(2766);
  });

  it('▶ and Space play exactly the trimmed range, 8-bit at the C-3 rate', async () => {
    const { $, load, setVal, play } = setup();
    await load();
    setVal('#smp-start', '100');
    setVal('#smp-end', '1100');
    $<HTMLButtonElement>('#smp-play').click();
    const audio = { rate: 16574, channels: [Float64Array.from(LEFT), Float64Array.from(RIGHT)] };
    const want = convertSample(audio, 'mix', 16574).subarray(100, 1100);
    expect(play).toHaveBeenCalledTimes(1);
    const [s, rate] = play.mock.calls[0]! as [Int16Array, number];
    expect(rate).toBe(16574);
    expect([...s]).toEqual([...want].map((v) => v * 256));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    expect(play).toHaveBeenCalledTimes(2);
    expect([...(play.mock.calls[1]![0] as Int16Array)]).toEqual([...s]);
  });

  it('with ADPCM on, the preview is the ADPCM-decoded sound', async () => {
    const { $, load, setVal, play, pick } = setup();
    await load();
    setVal('#smp-end', '2000');
    pick('#smp-adpcm');
    $<HTMLButtonElement>('#smp-play').click();
    const audio = { rate: 16574, channels: [Float64Array.from(LEFT), Float64Array.from(RIGHT)] };
    const want = adpcmRoundTrip(convertSample(audio, 'mix', 16574).slice(0, 2000));
    expect([...(play.mock.calls[0]![0] as Int16Array)]).toEqual([...want].map((v) => v * 256));
  });

  it('Space in the name field types a space instead of playing', async () => {
    const { $, load, play } = setup();
    await load();
    const name = $<HTMLInputElement>('#smp-name');
    name.focus();
    name.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    expect(play).not.toHaveBeenCalled();
  });

  it('Save writes the trimmed 8-bit data, the name and the ADPCM flag to the chosen slot', async () => {
    const { root, $, load, setVal, model, pick } = setup();
    await load('My Loop.wav.mp3');
    (root.querySelector('tr[data-slot="7"]') as HTMLElement).click();
    expect($('#smp-save').textContent).toContain('8');
    setVal('#smp-start', '10');
    setVal('#smp-end', '510');
    setVal('#smp-name', 'loop A');
    pick('#smp-adpcm');
    $<HTMLButtonElement>('#smp-save').click();
    const audio = { rate: 16574, channels: [Float64Array.from(LEFT), Float64Array.from(RIGHT)] };
    const s = model.patch.importedSamples[7]!;
    expect(s.name).toBe('loop A');
    expect(s.adpcm).toBe(true);
    expect([...s.data]).toEqual([...convertSample(audio, 'mix', 16574).subarray(10, 510)]);
    expect(root.querySelector('tr[data-slot="7"]')!.textContent).toContain('500');
  });

  it('no intro paragraph: the panel copy is terse (the help modal explains)', () => {
    const { root } = setup();
    expect(root.textContent).not.toContain('Pick a slot, then load');
    expect(root.querySelector('.samples-inner .size-breakdown-note')).toBeNull();
  });

  it('channel: clicking a label picks that channel (stereo source)', async () => {
    const { $, root, load } = setup();
    await load();
    const label = [...root.querySelectorAll('.smp-group label')].find((l) => l.textContent!.trim() === 'left') as HTMLLabelElement;
    label.click();
    expect($<HTMLInputElement>('input[name="smp-channel"][value="left"]').checked).toBe(true);
    expect($<HTMLInputElement>('input[name="smp-channel"][value="mix"]').checked).toBe(false);
    expect($('#smp-mono').classList.contains('hidden')).toBe(true);
  });

  it('channel: a mono source shows the radios disabled and says "mono" (not silently ignored)', async () => {
    const { $, root, load, decode } = setup();
    (decode as ReturnType<typeof vi.fn>).mockImplementation(async () => ({
      sampleRate: 16574, numberOfChannels: 1, length: N, getChannelData: () => LEFT,
    }));
    await load();
    const radios = [...root.querySelectorAll<HTMLInputElement>('input[name="smp-channel"]')];
    expect(radios.every((r) => r.disabled)).toBe(true);
    expect($('#smp-mono').classList.contains('hidden')).toBe(false);
    expect($('#smp-mono').textContent).toBe('mono');
  });

  it('Escape closes the popup', () => {
    const { modal } = setup();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(modal.isOpen()).toBe(false);
  });
});
