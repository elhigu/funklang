// src/ui/sample-library-modal.ts
//
// The SAMPLES popup (top menu): the sample library for the patch's 12 import
// slots (AmigaKlang V1.5). The slot list (name, length, ADPCM, stored bytes, the
// 32767-byte budget) sits above one editor for the selected slot:
//
//   - LOAD writes the file into the selected slot at once (mixed channels, the
//     C-3 rate, all of it clamped to the budget; the first empty slot when none
//     is selected). One undo step.
//   - every edit — channel, the rate knob, the trim (wave-view handles or the
//     start / end knobs), ADPCM, the name — writes the slot live; one undo step
//     per gesture (the knob / drag seals it on release).
//   - selecting a slot loads it into the editor: from the original audio while
//     this session still has it (sample-session.ts), else the slot's stored data,
//     which can't be re-converted (channel and rate hidden); its trim is a
//     selection that ✂ TRIM cuts the slot to (one undo step).
//   - ▶ / Space play the slot as the Amiga will (ADPCM-decoded when on) at the
//     note picked in the popup's own note select (default C-3).
//
// Follows the EXPORT / ABOUT modal pattern (overlay appended to root, `.hidden`
// toggle, ✕ / click-outside / Esc to close). The pipeline is in sample-import.ts.
import type { PatchModel } from '../patch/model';
import { N_IMPORTS } from '../patch/types';
import { IMPORT_BUDGET, MAX_IMPORT_LENGTH, storedImportLength, totalStoredImportLength } from '../patch/queries';
import { adpcmPackedLength, importPlaybackData } from '../dsp/adpcm';
import { makeWaveViewer, type WaveViewer } from './wave-viewer';
import { makeKnob, type Knob } from './knob';
import { makeNoteSelect } from './note-select';
import { DEFAULT_NOTE, noteRateHz } from './note-table';
import { openTouchTuner } from './touch-tuner';
import type { TunableParam } from './param-list';
import type { ImportedSample, Slot } from '../patch/types';
import {
  type AudioDecoder, type ChannelMode, type DecodedAudio, type Trim,
  clampTrim, decodeAudioFile, maxTargetRate, MIN_TARGET_RATE, DEFAULT_TARGET_RATE,
} from './sample-import';
import {
  SampleSession, type SlotEdit, fileEdit, storedEdit, trimmedData, withChannel, withRate, withTrim,
} from './sample-session';

export interface SampleLibraryModal {
  open(): void;
  close(): void;
  isOpen(): boolean;
}

export interface SampleLibraryDeps {
  model: PatchModel;
  /** Play a 16-bit buffer at a rate (the app's Player). */
  play: (sample: Int16Array, rate: number) => void;
  /** Seal the current undo step (one gesture = one undo; the app's history). */
  sealUndo?: (() => void) | undefined;
  /** Override the browser decoder (tests). */
  decode?: AudioDecoder | undefined;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const toInt16 = (b: Int8Array): Int16Array => {
  const out = new Int16Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b[i]! << 8;
  return out;
};

const NO_SOURCE_HINT = 'load the original audio to change';

function bodyHtml(): string {
  return `
    <div class="size-breakdown-inner samples-inner" role="document">
      <header><h2>SAMPLES</h2><button id="smp-close" aria-label="Close">✕</button></header>
      <section>
        <div id="smp-list" class="smp-list">
          <table class="smp-table">
            <thead><tr><th></th><th>#</th><th>name</th><th class="num">length</th><th>ADPCM</th><th class="num">bytes</th><th></th></tr></thead>
            <tbody id="smp-rows"></tbody>
          </table>
        </div>
        <div class="smp-budget-row">import budget: <strong id="smp-budget"></strong> <span class="size-dim">bytes (ADPCM counts half)</span></div>
        <div id="smp-over-msg" class="smp-error hidden" role="alert"></div>
      </section>
      <section class="smp-editor">
        <div class="smp-load-row">
          <label class="smp-load-btn" title="WAV, MP3, OGG, FLAC, M4A … (anything this browser can decode) or RAW (8-bit signed). Written to the slot at once">
            LOAD…<input id="smp-file" type="file" accept="audio/*,.wav,.raw,.mp3,.ogg,.oga,.flac,.m4a,.aac,.aif,.aiff,.opus,.webm">
          </label>
          <span>slot <strong id="smp-target">1</strong></span>
          <span id="smp-source" class="size-dim"></span>
        </div>
        <div id="smp-error" class="smp-error" role="alert"></div>
        <div class="smp-controls">
          <span class="smp-group smp-channel" title="Which channel of a multi-channel file to import">channel
            <label><input type="radio" name="smp-channel" value="mix" checked> mixed</label>
            <label><input type="radio" name="smp-channel" value="left"> left</label>
            <label><input type="radio" name="smp-channel" value="right"> right</label>
            <span id="smp-mono" class="size-dim hidden" title="The file has one channel">mono</span>
          </span>
          <span class="smp-group">name <input id="smp-name" type="text" maxlength="40" spellcheck="false"></span>
        </div>
        <div class="smp-controls smp-knobs smp-rate-row">
          <span id="smp-rate" class="smp-knob-host" title="The rate the sample is stored at (Hz). 16574 = its original pitch at C-3; lower = fewer bytes"></span>
        </div>
        <div id="smp-wave" class="smp-wave"></div>
        <div class="smp-controls smp-knobs">
          <span id="smp-start" class="smp-knob-host"></span>
          <span id="smp-end" class="smp-knob-host"></span>
          <button id="smp-trim" type="button" class="hidden" title="Cut the slot to the selection">✂ TRIM</button>
        </div>
        <div class="smp-controls">
          <span id="smp-len"></span>
          <span id="smp-max" class="size-dim"></span>
        </div>
        <div class="smp-controls">
          <button id="smp-play" type="button" class="smp-play" title="Play the slot as the Amiga will, at the note beside it (Space)">▶ play</button>
          <label class="smp-group" title="The note the preview plays at">note <span id="smp-note-host"></span></label>
          <label class="smp-group" title="Store this slot 4-bit ADPCM: half the bytes, a little noisier"><input id="smp-adpcm" type="checkbox"> ADPCM</label>
        </div>
      </section>
    </div>`;
}

export function mountSampleLibraryModal(root: HTMLElement, deps: SampleLibraryDeps): SampleLibraryModal {
  const { model } = deps;
  const seal = (): void => deps.sealUndo?.();
  const overlay = document.createElement('div');
  overlay.id = 'samples-overlay';
  overlay.className = 'size-breakdown-overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = bodyHtml();
  root.appendChild(overlay);

  const q = <T extends HTMLElement>(id: string): T => overlay.querySelector(`#${id}`) as T;
  const rowsEl = q<HTMLElement>('smp-rows');
  const listEl = q<HTMLElement>('smp-list');
  const budgetEl = q<HTMLElement>('smp-budget');
  const overMsg = q<HTMLElement>('smp-over-msg');
  const fileEl = q<HTMLInputElement>('smp-file');
  const targetEl = q<HTMLElement>('smp-target');
  const sourceEl = q<HTMLElement>('smp-source');
  const errorEl = q<HTMLElement>('smp-error');
  const channelEl = overlay.querySelector('.smp-channel') as HTMLElement;
  const monoEl = q<HTMLElement>('smp-mono');
  const rateHost = q<HTMLElement>('smp-rate');
  const startHost = q<HTMLElement>('smp-start');
  const endHost = q<HTMLElement>('smp-end');
  const lenEl = q<HTMLElement>('smp-len');
  const maxEl = q<HTMLElement>('smp-max');
  const adpcmEl = q<HTMLInputElement>('smp-adpcm');
  const nameEl = q<HTMLInputElement>('smp-name');
  const playEl = q<HTMLButtonElement>('smp-play');
  const trimEl = q<HTMLButtonElement>('smp-trim');
  const rateRow = overlay.querySelector('.smp-rate-row') as HTMLElement;
  const radios = [...overlay.querySelectorAll<HTMLInputElement>('input[name="smp-channel"]')];

  const session = new SampleSession();
  /** The selected slot (null until one is picked or a file is loaded). */
  let slot: number | null = null;
  /** The selected slot's edit (null = empty slot / nothing selected). */
  let edit: SlotEdit | null = null;
  /** The popup's own preview note. */
  let note = DEFAULT_NOTE;
  /** Our own writes: the model listener only refreshes the list for these. */
  let writing = false;

  const imp = (k: number): ImportedSample => model.patch.importedSamples[k]!;
  const firstEmpty = (): number => {
    const k = model.patch.importedSamples.findIndex((s) => s.data.length === 0);
    return k < 0 ? 0 : k;
  };
  const target = (): number => slot ?? firstEmpty();
  // Only the per-sample limit stops a trim; the 32767-byte block total is not
  // enforced by trimming — going over is shown here and refused by EXPORT.
  const SLOT_MAX = MAX_IMPORT_LENGTH - (MAX_IMPORT_LENGTH & 1);
  const maxLen = (_k?: number): number => SLOT_MAX;

  const showError = (msg: string): void => { errorEl.textContent = msg; };

  // ── slot list ──
  const renderRows = (): void => {
    const p = model.patch;
    let html = '';
    for (let k = 0; k < N_IMPORTS; k++) {
      const s = p.importedSamples[k]!;
      const has = s.data.length > 0;
      html += `<tr data-slot="${k}" class="${k === slot ? 'smp-selected' : ''}">
        <td class="smp-drag" title="Drag to another slot to move (swaps with a full slot)" aria-label="Move slot ${k + 1}">${has ? '⠿' : ''}</td>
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
    overMsg.classList.toggle('hidden', total <= IMPORT_BUDGET);
    overMsg.textContent = total > IMPORT_BUDGET
      ? `Sample block too big: ${total} bytes (max ${IMPORT_BUDGET}). EXPORT refuses the code until you shorten, ADPCM or clear slots.`
      : '';
    targetEl.textContent = String(target() + 1);
  };

  /** Scroll the list just enough to show slot `k` below the sticky header
   *  (scrollIntoView ignores the header in some browsers, hiding the row under it). */
  const scrollToSlot = (k: number): void => {
    const tr = rowsEl.querySelector(`tr[data-slot="${k}"]`) as HTMLElement | null;
    const list = overlay.querySelector('#smp-list') as HTMLElement | null;
    if (!tr || !list) return;
    const box = list.getBoundingClientRect();
    const head = (list.querySelector('thead') as HTMLElement | null)?.getBoundingClientRect().height ?? 0;
    const r = tr.getBoundingClientRect();
    if (r.top < box.top + head) list.scrollTop -= box.top + head - r.top;
    else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom;
  };

  // ── editor widgets ──
  const viewer: WaveViewer = makeWaveViewer(q<HTMLElement>('smp-wave'), {
    trim: {
      onChange: (s, e, moving) => {
        if (!edit || slot === null) return null;
        const t = clampTrim(s, e, edit.full.length, maxLen(slot), moving === 'move' ? 'both' : moving);
        if (t) trimTo(t);
        return t;
      },
      onCommit: seal,
    },
  });
  // Its own class so the editor's `.wave-viewer-meta` stays unique on the page.
  const waveMeta = q<HTMLElement>('smp-wave').querySelector('.wave-viewer-meta');
  if (waveMeta) waveMeta.className = 'smp-wave-meta';

  /** A knob that seals its undo step when the gesture ends (release / Enter). */
  const knob = (host: HTMLElement, label: string, min: number, max: number, value: number,
    onChange: (v: number) => void, tune: () => void, extra: { scale?: 'pow'; defaultValue?: number } = {}): Knob => {
    const k = makeKnob({ label, min, max, value, onChange, onTouchTune: tune, ...extra });
    k.el.addEventListener('pointerup', seal);
    k.el.addEventListener('pointercancel', seal);
    k.el.addEventListener('keydown', (e) => { if (e.key === 'Enter') queueMicrotask(seal); });
    k.el.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) seal(); });
    host.appendChild(k.el);
    return k;
  };

  /** Over the original audio the trim writes the slot live; over stored data it is
   *  only a selection until TRIM cuts the slot to it. */
  const trimTo = (t: Trim): void => {
    if (!edit) return;
    if (edit.source) { write(withTrim(edit, t), 'trim'); return; }
    edit = withTrim(edit, t);
    startKnob.setValue(t.start);
    endKnob.setValue(t.end);
    showTrimBtn();
    showLength();
  };
  const isPartial = (e: SlotEdit | null): boolean => !!e && (e.trim.start > 0 || e.trim.end < e.full.length);
  const showTrimBtn = (): void => {
    trimEl.classList.toggle('hidden', !edit || !!edit.source);
    trimEl.disabled = !isPartial(edit);
  };

  const setRate = (v: number): void => {
    if (!edit?.source || slot === null) return;
    write(withRate(edit, v, maxLen(slot)), 'rate');
    showEditor();
  };
  const setTrimFrom = (v: number, moving: 'start' | 'end'): void => {
    if (!edit || slot === null) return;
    const s = moving === 'start' ? v : edit.trim.start;
    const e = moving === 'end' ? v : edit.trim.end;
    const t = clampTrim(s, e, edit.full.length, maxLen(slot), moving);
    if (t) trimTo(t);
    showEditor();
  };

  /** A finger on a knob opens the touch value tuner (rate, or the trim pair). */
  const tuner = (which: 'rate' | 'trim'): void => {
    if (!edit || slot === null) return;
    const p = (field: keyof Slot, label: string, min: number, max: number, value: number, scale: 'linear' | 'pow'): TunableParam =>
      ({ slotIdx: 0, field, label, min, max, step: 1, scale, value });
    const params = which === 'rate'
      ? [p('gain', 'rate Hz', MIN_TARGET_RATE, edit.source ? maxTargetRate(edit.source.audio.rate) : DEFAULT_TARGET_RATE, edit.source?.rate ?? DEFAULT_TARGET_RATE, 'pow')]
      : [p('val1', 'start', 0, edit.full.length, edit.trim.start, 'linear'), p('val2', 'end', 0, edit.full.length, edit.trim.end, 'linear')];
    if (which === 'rate' && !edit.source) return;
    openTouchTuner(root, {
      title: `SAMPLES · slot ${slot + 1}`,
      params,
      activeIndex: 0,
      apply: (tp, v) => (tp.field === 'gain' ? setRate(v) : setTrimFrom(v, tp.field === 'val1' ? 'start' : 'end')),
      sealUndo: seal,
      wave: () => toInt16(imp(slot!).data),
    });
  };

  const rateKnob = knob(rateHost, 'rate', MIN_TARGET_RATE, DEFAULT_TARGET_RATE, DEFAULT_TARGET_RATE, setRate, () => tuner('rate'),
    { scale: 'pow', defaultValue: DEFAULT_TARGET_RATE });
  const startKnob = knob(startHost, 'start', 0, 2, 0, (v) => setTrimFrom(v, 'start'), () => tuner('trim'));
  const endKnob = knob(endHost, 'end', 0, 2, 0, (v) => setTrimFrom(v, 'end'), () => tuner('trim'));

  const noteSel = makeNoteSelect({
    id: 'smp-note', value: note, title: 'The note the preview plays at',
    onChange: (n) => { note = n; showPlayLabel(); showLength(); },
  });
  q<HTMLElement>('smp-note-host').appendChild(noteSel);
  const showPlayLabel = (): void => { playEl.textContent = '▶ play'; };

  const enable = (host: HTMLElement, on: boolean, hint: string): void => {
    host.classList.toggle('smp-off', !on);
    host.title = on ? (host === rateHost ? 'The rate the sample is stored at (Hz). 16574 = its original pitch at C-3; lower = fewer bytes' : '') : hint;
    const bar = host.querySelector('.kbar') as HTMLElement | null;
    if (bar) bar.tabIndex = on ? 0 : -1;
  };

  const showLength = (): void => {
    if (!edit || slot === null) { lenEl.textContent = ''; maxEl.textContent = ''; return; }
    const n = edit.trim.end - edit.trim.start;
    const bytes = imp(slot).adpcm ? adpcmPackedLength(n) : n;
    lenEl.textContent = `${n} samples · ${bytes} bytes · ${(n / noteRateHz(note)).toFixed(2)} s at ${note}`;
    maxEl.textContent = `max ${maxLen(slot)}`;
  };

  /** Show the selected slot's edit in every control (no writes). */
  let shownFull: Int8Array | null = null;
  const showEditor = (): void => {
    targetEl.textContent = String(target() + 1);
    const has = !!edit && slot !== null;
    const src = edit?.source ?? null;
    // wave view: reset the view window when the data it shows changes length
    const full = edit?.full ?? null;
    if (full !== shownFull) {
      if (!full || !shownFull || full.length !== shownFull.length) viewer.setSample(null);
      viewer.setSample(full && full.length ? toInt16(full) : null);
      shownFull = full;
    }
    viewer.setTrim(edit ? edit.trim : null);
    // source line
    if (!edit) sourceEl.textContent = slot === null ? 'pick a slot or load a file' : 'empty — load a file';
    else if (src) {
      const ch = src.audio.channels;
      sourceEl.textContent = `${src.fileName} · ${src.audio.rate} Hz · ${ch.length} ch · ${(ch[0]!.length / src.audio.rate).toFixed(2)} s`;
      sourceEl.title = '';
    } else {
      sourceEl.textContent = `stored data · ${edit.full.length} samples`;
      sourceEl.title = `No original audio for this slot in this session: ${NO_SOURCE_HINT} channel / rate`;
    }
    // channel
    const nch = src ? src.audio.channels.length : 0;
    for (const r of radios) {
      r.checked = r.value === (src?.channel ?? 'mix');
      r.disabled = !src || nch < 2;
    }
    monoEl.classList.toggle('hidden', !src || nch >= 2);
    channelEl.classList.toggle('hidden', !src);
    rateRow.classList.toggle('hidden', !src);
    showTrimBtn();
    channelEl.title = has && !src ? NO_SOURCE_HINT : 'Which channel of a multi-channel file to import';
    // rate
    rateKnob.setRange(MIN_TARGET_RATE, src ? maxTargetRate(src.audio.rate) : DEFAULT_TARGET_RATE);
    rateKnob.setValue(src?.rate ?? DEFAULT_TARGET_RATE);
    enable(rateHost, !!src, has ? NO_SOURCE_HINT : '');
    // trim
    startKnob.setRange(0, edit?.full.length ?? 2);
    endKnob.setRange(0, edit?.full.length ?? 2);
    startKnob.setValue(edit?.trim.start ?? 0);
    endKnob.setValue(edit?.trim.end ?? 0);
    enable(startHost, has, '');
    enable(endHost, has, '');
    // ADPCM, name, play
    adpcmEl.disabled = !has;
    adpcmEl.checked = has ? imp(slot!).adpcm : false;
    nameEl.disabled = !has;
    if (document.activeElement !== nameEl) nameEl.value = has ? imp(slot!).name : '';
    playEl.disabled = !has;
    showPlayLabel();
    showLength();
  };

  /** Load the slot's state into the editor (its session edit, else its stored data). */
  const loadSlot = (): void => {
    edit = slot === null ? null : session.reconcile(slot, imp(slot).data);
    showEditor();
  };

  /** Write an edit to the selected slot live (coalesced per `field` until sealed). */
  const write = (e: SlotEdit, field: string): void => {
    if (slot === null) return;
    edit = e;
    session.remember(slot, e);
    writing = true;
    try { model.editImport(slot, { data: trimmedData(e) }, field); } finally { writing = false; }
    renderRows();
    startKnob.setValue(e.trim.start);
    endKnob.setValue(e.trim.end);
    showLength();
  };

  /** Select a slot (a click or the wheel): load it into the editor and play it, like the instrument list. */
  const select = (k: number): void => {
    slot = k;
    showError('');
    renderRows();
    loadSlot();
    playSlot(k);
  };

  // The wheel over the list steps the selection (wrapping), like the instrument
  // list; the list scrolls only to keep the selected slot in view.
  listEl.addEventListener('wheel', (e) => {
    if (e.deltaY === 0) return;
    e.preventDefault();
    const dir = e.deltaY > 0 ? 1 : -1;
    const k = slot === null ? (dir > 0 ? 0 : N_IMPORTS - 1) : (slot + dir + N_IMPORTS) % N_IMPORTS;
    select(k);
    scrollToSlot(k);
  }, { passive: false });

  /** ADPCM on / off for a slot (the data stays; going over the budget is only reported). */
  const setAdpcm = (k: number, on: boolean): void => {
    writing = true;
    try { model.setImportAdpcm(k, on); } finally { writing = false; }
    renderRows();
    if (k === slot) showEditor();
  };

  const playSlot = (k: number): void => {
    // The selected slot's stored data plays its selection (what TRIM will keep).
    const sel = k === slot && edit && !edit.source && isPartial(edit) ? { ...imp(k), data: trimmedData(edit) } : imp(k);
    const d = importPlaybackData(sel);
    if (d && d.length > 0) deps.play(toInt16(d), noteRateHz(note));
  };

  rowsEl.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const tr = t.closest('tr[data-slot]') as HTMLElement | null;
    if (!tr || dragJustEnded) return;
    const k = Number(tr.dataset['slot']);
    if (t.closest('.smp-row-clear')) {
      writing = true;
      try { model.clearImport(k); } finally { writing = false; }
      session.clear(k);
      renderRows();
      if (k === slot) loadSlot();
      return;
    }
    if (t.closest('.smp-row-play')) { playSlot(k); return; }
    if (t.closest('.smp-row-adpcm')) return; // handled on change
    if (k !== slot) select(k);
  });
  rowsEl.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.classList.contains('smp-row-adpcm')) return;
    setAdpcm(Number((t.closest('tr[data-slot]') as HTMLElement).dataset['slot']), t.checked);
  });

  // ── load: straight into the slot ──
  const loadBytes = async (name: string, bytes: Uint8Array): Promise<void> => {
    showError('');
    const k = target();
    sourceEl.textContent = `decoding ${name}…`;
    let audio: DecodedAudio;
    try {
      audio = await decodeAudioFile(name, bytes, deps.decode);
    } catch (e) {
      showEditor();
      showError((e as Error).message);
      return;
    }
    if (audio.channels.length === 0 || audio.channels[0]!.length < 2) {
      showEditor();
      showError(`${name}: no samples.`);
      return;
    }
    const e = fileEdit(name, audio, maxLen(k));
    if (!e) {
      showEditor();
      showError(`No room in the import budget for slot ${k + 1}: clear a slot or switch one to ADPCM.`);
      return;
    }
    slot = k;
    edit = e;
    session.remember(k, e);
    writing = true;
    try {
      model.setImport(k, { name: name.replace(/\.[^./\\]*$/, ''), data: trimmedData(e), adpcm: imp(k).adpcm });
    } finally { writing = false; }
    renderRows();
    scrollToSlot(k);
    showEditor();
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
    if (slot === null || !edit) return;
    if (t.name === 'smp-channel' && edit.source) {
      write(withChannel(edit, t.value as ChannelMode, maxLen(slot)), 'channel');
      seal();
      showEditor();
    } else if (t === adpcmEl) {
      setAdpcm(slot, adpcmEl.checked);
    } else if (t === nameEl) {
      seal();
      nameEl.value = imp(slot).name; // the model's (unique) name
    }
  });
  nameEl.addEventListener('input', () => {
    if (slot === null || !edit) return;
    writing = true;
    try { model.editImport(slot, { name: nameEl.value }, 'name'); } finally { writing = false; }
    renderRows();
  });

  playEl.addEventListener('click', () => { if (slot !== null) playSlot(slot); });
  trimEl.addEventListener('click', () => {
    if (!edit || edit.source || slot === null || !isPartial(edit)) return;
    const data = trimmedData(edit);
    seal();
    edit = storedEdit(data);
    session.remember(slot, edit);
    writing = true;
    try { model.editImport(slot, { data }, 'trim'); } finally { writing = false; }
    seal();
    renderRows();
    showEditor();
  });

  // ── drag a sample to another slot (pointer events: mouse and touch, from the ⠿ handle) ──
  // A drag starts on the ⠿ handle (mouse or finger), or anywhere on a full row
  // with a mouse once it moves a few pixels (a plain click still selects). A
  // finger on the row itself scrolls the list instead.
  const DRAG_SLOP_PX = 4;
  let drag: { from: number; pointerId: number; over: number | null; active: boolean; x: number; y: number } | null = null;
  let dragJustEnded = false;
  const rowAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint?.(x, y) as HTMLElement | null;
    const tr = el?.closest?.('#smp-rows tr[data-slot]') as HTMLElement | null;
    return tr ? Number(tr.dataset['slot']) : null;
  };
  const markOver = (k: number | null): void => {
    for (const tr of rowsEl.querySelectorAll('tr.smp-drop')) tr.classList.remove('smp-drop');
    if (k !== null && drag && k !== drag.from) rowsEl.querySelector(`tr[data-slot="${k}"]`)?.classList.add('smp-drop');
  };
  rowsEl.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (e.button > 0 || drag) return;
    const handle = !!t.closest('.smp-drag');
    if (!handle && (e.pointerType !== 'mouse' || t.closest('button, input'))) return;
    const tr = t.closest('tr[data-slot]') as HTMLElement | null;
    if (!tr) return;
    const k = Number(tr.dataset['slot']);
    if (imp(k).data.length === 0) return;
    if (handle) e.preventDefault();
    drag = { from: k, pointerId: e.pointerId, over: null, active: handle, x: e.clientX, y: e.clientY };
    if (handle) tr.classList.add('smp-dragging');
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', onDragEnd);
    document.addEventListener('pointercancel', onDragCancel);
  });
  const onDragMove = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_SLOP_PX) return;
      drag.active = true;
      window.getSelection?.()?.removeAllRanges();
      rowsEl.querySelector(`tr[data-slot="${drag.from}"]`)?.classList.add('smp-dragging');
    }
    drag.over = rowAt(e.clientX, e.clientY);
    markOver(drag.over);
    // Near the list's top / bottom edge the list scrolls, so every slot is reachable.
    const r = listEl.getBoundingClientRect();
    if (e.clientY < r.top + 16) listEl.scrollTop -= 8;
    else if (e.clientY > r.bottom - 16) listEl.scrollTop += 8;
  };
  const stopDrag = (): void => {
    document.removeEventListener('pointermove', onDragMove);
    document.removeEventListener('pointerup', onDragEnd);
    document.removeEventListener('pointercancel', onDragCancel);
    drag = null;
    markOver(null);
    for (const tr of rowsEl.querySelectorAll('tr.smp-dragging')) tr.classList.remove('smp-dragging');
  };
  const onDragCancel = (e: PointerEvent): void => { if (drag && e.pointerId === drag.pointerId) stopDrag(); };
  const onDragEnd = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) { stopDrag(); return; } // a plain click: the click handler selects
    const from = drag.from;
    const to = rowAt(e.clientX, e.clientY) ?? drag.over;
    stopDrag();
    if (to === null || to === from) return;
    moveSample(from, to);
    // The click that follows a drop must not re-select the row under the finger.
    dragJustEnded = true;
    setTimeout(() => { dragJustEnded = false; }, 0);
  };
  /** Swap slots `from` and `to` (a move when `to` is empty); the selection follows the sample. */
  const moveSample = (from: number, to: number): void => {
    writing = true;
    try { model.swapImports(from, to); } finally { writing = false; }
    session.swap(from, to);
    if (slot === from) slot = to;
    else if (slot === to) slot = from;
    renderRows();
    loadSlot();
  };

  // ── follow the patch: undo / redo, a file opened, edits made elsewhere ──
  const onModel = (): void => {
    if (writing || !isOpen()) return;
    renderRows();
    if (!drag) loadSlot();
  };

  // ── open / close, keys ──
  const isOpen = (): boolean => !overlay.classList.contains('hidden');
  const isTextField = (el: Element | null): boolean => {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable) return true;
    return el.tagName === 'INPUT' && ['text', 'number', 'search', ''].includes((el as HTMLInputElement).type);
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (!isOpen() || document.getElementById('touch-tuner-overlay')) return; // the tuner owns the keys
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
    if ((ev.key === ' ' || ev.code === 'Space') && !isTextField(document.activeElement) && !isTextField(ev.target as Element)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (slot !== null) playSlot(slot);
    }
  };
  let offModel: (() => void) | null = null;
  const open = (): void => {
    renderRows();
    loadSlot();
    overlay.classList.remove('hidden');
    document.addEventListener('keydown', onKey, true);
    offModel ??= model.events.on(onModel);
  };
  const close = (): void => {
    overlay.classList.add('hidden');
    document.removeEventListener('keydown', onKey, true);
    offModel?.(); offModel = null;
    if (drag) stopDrag();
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
