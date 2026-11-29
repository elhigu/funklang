// src/ui/sample-library-modal.ts
//
// The SAMPLES popup (top menu): the sample library for the patch's 12 import
// slots (AmigaKlang V1.5). Lists every slot (name, length, ADPCM, stored bytes,
// the 32767-byte budget), and imports a new sample into the selected slot:
// load any audio the browser can decode (or a WAV / RAW, read like V1.5), pick the
// channel and the target rate, trim it in the wave view (handles stop at 2 samples
// and at what the budget leaves, ADPCM counting half), ▶ / Space plays the trimmed
// range as the Amiga will (8-bit at the C-3 rate, ADPCM-decoded when ADPCM is on),
// and Save writes it to the slot. Follows the EXPORT / ABOUT modal pattern
// (overlay appended to root, `.hidden` toggle, ✕ / click-outside / Esc to close).
// The pipeline itself is in sample-import.ts.
import type { PatchModel } from '../patch/model';
import { N_IMPORTS } from '../patch/types';
import { IMPORT_BUDGET, maxImportLength, storedImportLength, totalStoredImportLength } from '../patch/queries';
import { adpcmPackedLength, adpcmRoundTrip, importPlaybackData } from '../dsp/adpcm';
import { BASE_RATE } from '../dsp/sequencer';
import { makeWaveViewer, type WaveViewer } from './wave-viewer';
import {
  type AudioDecoder, type ChannelMode, type DecodedAudio, type Trim,
  c3Speed, clampTrim, convertSample, decodeAudioFile, defaultTrim, maxTargetRate, MIN_TARGET_RATE, DEFAULT_TARGET_RATE,
} from './sample-import';

export interface SampleLibraryModal {
  open(): void;
  close(): void;
  isOpen(): boolean;
}

export interface SampleLibraryDeps {
  model: PatchModel;
  /** Play a 16-bit buffer at a rate (the app's Player). */
  play: (sample: Int16Array, rate: number) => void;
  /** Override the browser decoder (tests). */
  decode?: AudioDecoder | undefined;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const toInt16 = (b: Int8Array): Int16Array => {
  const out = new Int16Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b[i]! << 8;
  return out;
};

/** The pending import: the decoded file and the user's choices. */
interface Pending {
  fileName: string;
  audio: DecodedAudio;
  channel: ChannelMode;
  rate: number;
  adpcm: boolean;
  /** 8-bit at `rate` for `channel` (the whole file). */
  data: Int8Array;
  trim: Trim | null;
}

function bodyHtml(): string {
  return `
    <div class="size-breakdown-inner samples-inner" role="document">
      <header><h2>SAMPLES</h2><button id="smp-close" aria-label="Close">✕</button></header>
      <p class="size-breakdown-note">The patch's 12 import slots (AmigaKlang V1.5), played by the
      <strong>imported</strong> op. They are stored in the Amiga exe, so all of them together get
      <strong>32767 bytes</strong>; an <strong>ADPCM</strong> slot is stored 4-bit and counts half
      (the patch keeps the 8-bit sample). Pick a slot, then load a sound into it.</p>
      <section>
        <table class="smp-table">
          <thead><tr><th>#</th><th>name</th><th class="num">length</th><th>ADPCM</th><th class="num">bytes</th><th></th></tr></thead>
          <tbody id="smp-rows"></tbody>
        </table>
        <div class="smp-budget-row">import budget: <strong id="smp-budget"></strong> <span class="size-dim">bytes (ADPCM counts half)</span></div>
      </section>
      <section class="smp-load-row">
        <label class="smp-load-btn" title="WAV, MP3, OGG, FLAC, M4A … (anything this browser can decode) or RAW (8-bit signed)">
          LOAD SOUND…<input id="smp-file" type="file" accept="audio/*,.wav,.raw,.mp3,.ogg,.oga,.flac,.m4a,.aac,.aif,.aiff,.opus,.webm">
        </label>
        <span>into slot <strong id="smp-target-label">1</strong>:</span>
        <span id="smp-source" class="size-dim">nothing loaded</span>
      </section>
      <div id="smp-error" class="smp-error" role="alert"></div>
      <section id="smp-editor" class="smp-editor hidden">
        <div class="smp-controls">
          <span class="smp-group" title="Which channel of a multi-channel file to import">channel
            <label><input type="radio" name="smp-channel" value="mix" checked> mixed</label>
            <label><input type="radio" name="smp-channel" value="left"> left</label>
            <label><input type="radio" name="smp-channel" value="right"> right</label>
          </span>
          <span class="smp-group" title="The rate the sample is stored at. 16574 Hz = its original pitch at C-3; lower = fewer bytes and faster / higher at C-3; higher (up to the file's rate) = slower / lower">rate
            <input id="smp-rate" type="number" inputmode="numeric" min="${MIN_TARGET_RATE}" step="1" value="${DEFAULT_TARGET_RATE}"> Hz
            <button id="smp-rate-c3" type="button" title="Original pitch at C-3">C-3</button>
            <span id="smp-speed" class="size-dim"></span>
          </span>
        </div>
        <div id="smp-wave" class="smp-wave"></div>
        <div class="smp-controls">
          <span class="smp-group">start <input id="smp-start" type="number" inputmode="numeric" min="0" step="2"></span>
          <span class="smp-group">end <input id="smp-end" type="number" inputmode="numeric" min="0" step="2"></span>
          <span id="smp-len"></span>
          <span id="smp-max" class="size-dim"></span>
        </div>
        <div class="smp-controls">
          <button id="smp-play" type="button" class="smp-play" title="Play the trimmed part as the Amiga will (Space)">▶ PLAY</button>
          <label class="smp-group" title="Store this slot 4-bit ADPCM: half the bytes, a little noisier (heard in the preview)"><input id="smp-adpcm" type="checkbox"> ADPCM</label>
          <span class="smp-group">name <input id="smp-name" type="text" maxlength="40" spellcheck="false"></span>
          <button id="smp-save" type="button" class="smp-save">SAVE TO SLOT 1</button>
        </div>
      </section>
    </div>`;
}

export function mountSampleLibraryModal(root: HTMLElement, deps: SampleLibraryDeps): SampleLibraryModal {
  const { model } = deps;
  const overlay = document.createElement('div');
  overlay.id = 'samples-overlay';
  overlay.className = 'size-breakdown-overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = bodyHtml();
  root.appendChild(overlay);

  const q = <T extends HTMLElement>(id: string): T => overlay.querySelector(`#${id}`) as T;
  const rowsEl = q<HTMLElement>('smp-rows');
  const budgetEl = q<HTMLElement>('smp-budget');
  const fileEl = q<HTMLInputElement>('smp-file');
  const sourceEl = q<HTMLElement>('smp-source');
  const errorEl = q<HTMLElement>('smp-error');
  const editorEl = q<HTMLElement>('smp-editor');
  const rateEl = q<HTMLInputElement>('smp-rate');
  const speedEl = q<HTMLElement>('smp-speed');
  const startEl = q<HTMLInputElement>('smp-start');
  const endEl = q<HTMLInputElement>('smp-end');
  const lenEl = q<HTMLElement>('smp-len');
  const maxEl = q<HTMLElement>('smp-max');
  const adpcmEl = q<HTMLInputElement>('smp-adpcm');
  const nameEl = q<HTMLInputElement>('smp-name');
  const saveEl = q<HTMLButtonElement>('smp-save');
  const playEl = q<HTMLButtonElement>('smp-play');

  let slot = 0;
  let pending: Pending | null = null;

  const maxLen = (): number => maxImportLength(model.patch, slot, pending?.adpcm ?? false);

  // ── slot list ──
  const renderRows = (): void => {
    const p = model.patch;
    let html = '';
    for (let k = 0; k < N_IMPORTS; k++) {
      const s = p.importedSamples[k]!;
      const has = s.data.length > 0;
      html += `<tr data-slot="${k}" class="${k === slot ? 'smp-selected' : ''}" title="Click to load into slot ${k + 1}">
        <td>${k + 1}</td>
        <td class="smp-name">${has ? esc(s.name) : '<span class="size-dim">(empty)</span>'}</td>
        <td class="num">${has ? s.data.length : ''}</td>
        <td><input type="checkbox" class="smp-row-adpcm" aria-label="ADPCM slot ${k + 1}"${s.adpcm ? ' checked' : ''}${has ? '' : ' disabled'}></td>
        <td class="num">${has ? storedImportLength(p, k) : ''}</td>
        <td class="smp-row-actions">${has
          ? `<button type="button" class="smp-row-play" aria-label="Play slot ${k + 1}">▶</button><button type="button" class="smp-row-clear" aria-label="Clear slot ${k + 1}" title="Clear this slot">✕</button>`
          : ''}</td>
      </tr>`;
    }
    rowsEl.innerHTML = html;
    const total = totalStoredImportLength(p);
    budgetEl.textContent = `${total} / ${IMPORT_BUDGET}`;
    budgetEl.classList.toggle('smp-over', total > IMPORT_BUDGET);
    q<HTMLElement>('smp-target-label').textContent = String(slot + 1);
    saveEl.textContent = `SAVE TO SLOT ${slot + 1}`;
  };

  rowsEl.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const tr = t.closest('tr[data-slot]') as HTMLElement | null;
    if (!tr) return;
    const k = Number(tr.dataset['slot']);
    if (t.closest('.smp-row-clear')) { model.clearImport(k); renderRows(); return; }
    if (t.closest('.smp-row-play')) {
      const d = importPlaybackData(model.patch.importedSamples[k]);
      if (d && d.length > 0) deps.play(toInt16(d), BASE_RATE);
      return;
    }
    if (t.closest('.smp-row-adpcm')) return; // handled on change
    slot = k;
    renderRows();
    if (pending) { pending.trim = clampTrim(pending.trim?.start ?? 0, pending.trim?.end ?? 0, pending.data.length, maxLen(), 'both') ?? defaultTrim(pending.data.length, maxLen()); showTrim(); }
  });
  rowsEl.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.classList.contains('smp-row-adpcm')) return;
    const k = Number((t.closest('tr[data-slot]') as HTMLElement).dataset['slot']);
    model.setImportAdpcm(k, t.checked);
    renderRows();
    if (pending) showTrim();
  });

  // ── the pending sample ──
  const viewer: WaveViewer = makeWaveViewer(q<HTMLElement>('smp-wave'), {
    trim: {
      onChange: (s, e, moving) => {
        if (!pending) return null;
        const t = clampTrim(s, e, pending.data.length, maxLen(), moving);
        if (t) { pending.trim = t; showTrimText(); }
        return t;
      },
    },
  });

  // Its own class so the editor's `.wave-viewer-meta` stays unique on the page.
  const waveMeta = q<HTMLElement>('smp-wave').querySelector('.wave-viewer-meta');
  if (waveMeta) waveMeta.className = 'smp-wave-meta';

  const showError = (msg: string): void => { errorEl.textContent = msg; };

  const showTrimText = (): void => {
    if (!pending) return;
    const t = pending.trim;
    const max = maxLen();
    maxEl.textContent = `max ${max} samples for slot ${slot + 1}${pending.adpcm ? ' (ADPCM)' : ''}`;
    if (!t) {
      startEl.value = ''; endEl.value = '';
      lenEl.textContent = 'no room';
      showError(`No room in the import budget for slot ${slot + 1}: clear a slot or switch one to ADPCM.`);
    } else {
      startEl.value = String(t.start);
      endEl.value = String(t.end);
      const n = t.end - t.start;
      const bytes = pending.adpcm ? adpcmPackedLength(n) : n;
      lenEl.textContent = `${n} samples · ${bytes} bytes · ${(n / BASE_RATE).toFixed(2)} s at C-3`;
      if (errorEl.textContent?.startsWith('No room')) showError('');
    }
    saveEl.disabled = !t;
    playEl.disabled = !t;
  };

  /** Re-clamp the selection to the current max and show it. */
  const showTrim = (): void => {
    if (!pending) return;
    const t = pending.trim;
    pending.trim = t ? clampTrim(t.start, t.end, pending.data.length, maxLen(), 'both') : defaultTrim(pending.data.length, maxLen());
    viewer.setTrim(pending.trim);
    showTrimText();
  };

  const reconvert = (): void => {
    if (!pending) return;
    const oldLen = pending.data.length;
    pending.data = convertSample(pending.audio, pending.channel, pending.rate);
    // Keep the selection on the same part of the sound when the rate changes.
    if (pending.trim && oldLen > 0 && oldLen !== pending.data.length) {
      const f = pending.data.length / oldLen;
      pending.trim = { start: Math.round(pending.trim.start * f), end: Math.round(pending.trim.end * f) };
    }
    viewer.setSample(toInt16(pending.data));
    speedEl.textContent = c3Speed(pending.rate).text;
    showTrim();
  };

  const loadBytes = async (name: string, bytes: Uint8Array): Promise<void> => {
    showError('');
    sourceEl.textContent = `decoding ${name}…`;
    let audio: DecodedAudio;
    try {
      audio = await decodeAudioFile(name, bytes, deps.decode);
    } catch (e) {
      sourceEl.textContent = 'nothing loaded';
      showError((e as Error).message);
      return;
    }
    if (audio.channels.length === 0 || audio.channels[0]!.length < 2) {
      showError(`${name}: no samples.`);
      return;
    }
    const rate = Math.min(DEFAULT_TARGET_RATE, maxTargetRate(audio.rate));
    pending = { fileName: name, audio, channel: 'mix', rate, adpcm: false, data: new Int8Array(0), trim: null };
    const nch = audio.channels.length;
    sourceEl.textContent = `${name} · ${audio.rate} Hz · ${nch} ch · ${(audio.channels[0]!.length / audio.rate).toFixed(2)} s`;
    for (const r of overlay.querySelectorAll<HTMLInputElement>('input[name="smp-channel"]')) {
      r.checked = r.value === 'mix';
      r.disabled = nch < 2 && r.value !== 'mix';
    }
    rateEl.max = String(maxTargetRate(audio.rate));
    rateEl.value = String(rate);
    adpcmEl.checked = false;
    nameEl.value = name.replace(/\.[^./\\]*$/, '');
    editorEl.classList.remove('hidden');
    reconvert();
    pending.trim = defaultTrim(pending.data.length, maxLen());
    viewer.setTrim(pending.trim);
    showTrimText();
  };

  fileEl.addEventListener('change', () => {
    const f = fileEl.files?.[0] as (File | undefined);
    if (!f) return;
    void (async () => {
      try {
        await loadBytes(f.name, new Uint8Array(await readFile(f)));
      } catch (e) {
        showError(`${f.name}: ${(e as Error).message}`);
      }
      fileEl.value = ''; // the same file can be loaded again
    })();
  });

  overlay.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (!pending) return;
    if (t.name === 'smp-channel') { pending.channel = t.value as ChannelMode; reconvert(); }
    else if (t === rateEl) {
      const max = maxTargetRate(pending.audio.rate);
      const v = Math.round(Number(rateEl.value));
      pending.rate = Number.isFinite(v) ? Math.min(max, Math.max(MIN_TARGET_RATE, v)) : DEFAULT_TARGET_RATE;
      rateEl.value = String(pending.rate);
      reconvert();
    } else if (t === adpcmEl) { pending.adpcm = adpcmEl.checked; showTrim(); }
    else if (t === startEl || t === endEl) {
      const cur = pending.trim ?? { start: 0, end: 0 };
      const moving = t === startEl ? 'start' : 'end';
      const s = moving === 'start' ? Number(startEl.value) : cur.start;
      const en = moving === 'end' ? Number(endEl.value) : cur.end;
      const next = clampTrim(Number.isFinite(s) ? s : cur.start, Number.isFinite(en) ? en : cur.end, pending.data.length, maxLen(), moving);
      if (next) pending.trim = next;
      viewer.setTrim(pending.trim);
      showTrimText();
    }
  });
  q<HTMLButtonElement>('smp-rate-c3').addEventListener('click', () => {
    if (!pending) return;
    pending.rate = Math.min(DEFAULT_TARGET_RATE, maxTargetRate(pending.audio.rate));
    rateEl.value = String(pending.rate);
    reconvert();
  });

  /** The trimmed 8-bit data, as the patch would store it. */
  const trimmed = (): Int8Array | null =>
    pending && pending.trim ? pending.data.slice(pending.trim.start, pending.trim.end) : null;

  const playTrimmed = (): void => {
    const d = trimmed();
    if (!d) return;
    deps.play(toInt16(pending!.adpcm ? adpcmRoundTrip(d) : d), BASE_RATE);
  };
  playEl.addEventListener('click', playTrimmed);

  saveEl.addEventListener('click', () => {
    const d = trimmed();
    if (!d || !pending) return;
    model.setImport(slot, { name: nameEl.value, data: d, adpcm: pending.adpcm });
    renderRows();
    showTrim();
  });

  // ── open / close, keys ──
  const isOpen = (): boolean => !overlay.classList.contains('hidden');
  const isTextField = (el: Element | null): boolean => {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable) return true;
    return el.tagName === 'INPUT' && ['text', 'number', 'search', ''].includes((el as HTMLInputElement).type);
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (!isOpen()) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
    if ((ev.key === ' ' || ev.code === 'Space') && !isTextField(document.activeElement) && !isTextField(ev.target as Element)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (pending) playTrimmed();
      else {
        const d = importPlaybackData(model.patch.importedSamples[slot]);
        if (d && d.length > 0) deps.play(toInt16(d), BASE_RATE);
      }
    }
  };
  let offModel: (() => void) | null = null;
  const open = (): void => {
    // Start on the first empty slot (or keep the last one used).
    if (!pending) {
      const empty = model.patch.importedSamples.findIndex((s) => s.data.length === 0);
      slot = empty < 0 ? 0 : empty;
    }
    renderRows();
    overlay.classList.remove('hidden');
    document.addEventListener('keydown', onKey, true);
    offModel ??= model.events.on(() => { if (isOpen()) renderRows(); });
  };
  const close = (): void => {
    overlay.classList.add('hidden');
    document.removeEventListener('keydown', onKey, true);
    offModel?.(); offModel = null;
  };
  q<HTMLButtonElement>('smp-close').addEventListener('click', close);
  overlay.addEventListener('click', (ev) => { if (ev.target === overlay) close(); });

  return { open, close, isOpen };
}

/** File bytes (FileReader fallback for environments without Blob.arrayBuffer). */
function readFile(f: File): Promise<ArrayBuffer> {
  if (typeof f.arrayBuffer === 'function') return f.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(f);
  });
}
