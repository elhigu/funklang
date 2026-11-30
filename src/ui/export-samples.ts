// src/ui/export-samples.ts
//
// The EXPORT panel's "sample files" section: the rendered instruments as AmigaKlang
// V1.5 writes them — "Save actual sample" (.wav of the current instrument), "Export
// all WAVs" (one zip here: a phone refuses a burst of downloads), "Export samples to
// amiga mod" and "… to XM" (new, or into a module the user uploads: its song is kept,
// the result downloads under the uploaded name) — plus funklang's test .mod. The
// status line repeats V1.5's message boxes.
import type { Patch } from '../patch/types';
import { download } from './download';
import { instrumentWav, allInstrumentWavs, instrumentNumber, safeFileName, WAV_EXPORT_RATE } from '../codegen/wav';
import { zipStore } from '../codegen/zip';
import { modWithSamples, renderedBytes, ModuleFormatError } from '../codegen/mod';
import { emitXm, xmWithSamples } from '../codegen/xm';
import { emitTestMod } from '../codegen/test-mod';
import { renderPatchWide } from '../dsp/engine';
import { isExportedInstrument } from '../patch/queries';
import { attachWheelStep } from './wheel';

/** AmigaKlang V1.5's example songs, bundled in public/examples/songs (index.json pairs each with its patch). */
const SONGS_DIR = 'examples/songs/';
interface ExampleSong { song: string; patch: string }
/** Path-encode a file name (as the example loader: `#` / `?` too; `&` stays literal). */
const pathPart = (name: string): string => encodeURI(name).replace(/#/g, '%23').replace(/\?/g, '%3F');

export interface SampleExportOptions {
  /** The loaded patch's file name: its own example song is preselected. */
  patchFileName?: string | undefined;
  /** Injectable fetch (tests); defaults to the global. */
  fetchImpl?: typeof fetch | undefined;
}

const BIN = 'application/octet-stream';
const usedCount = (patch: Patch): number => patch.instruments.filter(isExportedInstrument).length;

/** The section markup (inside the EXPORT panel). */
export function sampleExportsHtml(patch: Patch, activeIdx: number): string {
  const ins = patch.instruments[activeIdx];
  const hasSample = !!ins && ins.sampleLength > 0;
  return `
        <section class="code-export-samples">
          <h3>Sample files</h3>
          <div class="code-export-row">
            <span>WAV: 8 bit, ${WAV_EXPORT_RATE} Hz (C-3), loops in the smpl chunk</span>
            <span class="code-export-actions">
              <button id="dl-wav"${hasSample ? '' : ' disabled'} title="The current instrument (${instrumentNumber(activeIdx)}) as a .wav">⬇ .wav (${instrumentNumber(activeIdx)})</button>
              <button id="dl-wav-all" title="Every instrument longer than 2 samples, one .wav each, in a .zip">⬇ all .wav (.zip)</button>
            </span>
          </div>
          <div class="code-export-row">
            <span>ProTracker .mod: 8 bit. An existing module keeps its song; its samples are replaced</span>
            <span class="code-export-actions">
              <label class="code-export-upload" title="Pick a .mod: its sample data is overwritten, its song stays">.mod into existing…<input id="up-mod" type="file" accept=".mod,audio/x-mod,application/octet-stream"></label>
              <select id="ex-song" class="param-enum-select" title="AmigaKlang's example songs (one per example patch)"><option value="" disabled selected>example song…</option></select>
              <button id="dl-ex-song" disabled title="Write this patch's samples into the chosen example song and download it">⬇ into song</button>
            </span>
          </div>
          <div class="code-export-row">
            <span>XM: 16 bit mono (C-5 = C-3 in ProTracker). An existing XM keeps its song and instrument settings</span>
            <span class="code-export-actions">
              <button id="dl-xm" title="A new 12-channel XM with every instrument">⬇ .xm</button>
              <label class="code-export-upload" title="Pick an .xm (FastTracker 2 / XM 1.04): its samples are replaced, its song stays">.xm into existing…<input id="up-xm" type="file" accept=".xm,audio/x-xm,application/octet-stream"></label>
            </span>
          </div>
          <div class="code-export-row">
            <span>test .mod: every instrument at C-3, one after the other (a looped one plays its loop twice), 0.5 s apart</span>
            <span class="code-export-actions"><button id="dl-test-mod" title="Play it in a tracker, or give it to the original AmigaKlang's Export Amiga Exe to hear the Amiga render the same samples">⬇ test .mod</button></span>
          </div>
          <p id="export-status" class="code-export-status" role="status"></p>
        </section>`;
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

/** `n–m` (1-based) for a list of instrument indices. */
const range = (xs: number[]): string => (xs.length === 1 ? `${xs[0]! + 1}` : `${xs[0]! + 1}–${xs[xs.length - 1]! + 1}`);

/** Wire the section's buttons and uploads. */
export function wireSampleExports(overlay: HTMLElement, patch: Patch, activeIdx: number, opts: SampleExportOptions = {}): void {
  const statusEl = overlay.querySelector('#export-status') as HTMLElement;
  const status = (text: string, error = false): void => {
    statusEl.textContent = text;
    statusEl.classList.toggle('code-export-error', error);
  };
  const guard = (fn: () => void): void => {
    try { fn(); } catch (e) {
      if (e instanceof ModuleFormatError) status(e.message, true);
      else status(`export failed: ${(e as Error).message}`, true);
    }
  };
  const on = (id: string, fn: () => void): void => {
    overlay.querySelector(`#${id}`)?.addEventListener('click', () => guard(fn));
  };

  on('dl-wav', () => {
    const ins = patch.instruments[activeIdx]!;
    const bytes = renderedBytes(patch)[activeIdx] ?? new Int8Array(0);
    const name = `${instrumentNumber(activeIdx)} ${safeFileName(ins.name)}.wav`;
    download(name, instrumentWav(patch, activeIdx, bytes), 'audio/wav');
    status(`${name}: ${Math.max(0, ins.sampleLength)} samples, 8 bit, ${WAV_EXPORT_RATE} Hz`);
  });
  on('dl-wav-all', () => {
    const files = allInstrumentWavs(patch, renderedBytes(patch));
    download('AmigaKlang-wav.zip', zipStore(files), 'application/zip');
    status(`${files.length} samples written to AmigaKlang-wav.zip (8 bit, ${WAV_EXPORT_RATE} Hz = C-3, loops in the smpl chunk)`);
  });
  // The panel's existing ⬇ .mod (new module) reports like V1.5 too.
  overlay.querySelector('#dl-mod')?.addEventListener('click', () => status(`created exemusic.mod — ${usedCount(patch)} samples, 8 bit`));
  on('dl-xm', () => {
    const { bytes, count } = emitXm(patch);
    download('exemusic.xm', bytes, BIN);
    status(`created exemusic.xm — ${count} samples, 16 bit mono (C-5 = C-3 in ProTracker)`);
  });
  on('dl-test-mod', () => {
    const t = emitTestMod(patch);
    download('funklang-test.mod', t.bytes, BIN);
    status(`funklang-test.mod — ${t.played} instruments at C-3${t.skipped.length ? `; not played (no room in 64 patterns): ${range(t.skipped)}` : ''}`);
  });

  const upload = (id: string, apply: (src: Uint8Array) => { bytes: Uint8Array; message: string }): void => {
    const input = overlay.querySelector(`#${id}`) as HTMLInputElement | null;
    input?.addEventListener('change', () => {
      const f = input.files?.[0];
      if (!f) return;
      void readFile(f).then((buf) => guard(() => {
        const r = apply(new Uint8Array(buf));
        download(f.name, r.bytes, BIN);
        status(`updated ${f.name} — ${r.message}`);
      }), (e: unknown) => status(`could not read ${f.name}: ${(e as Error).message}`, true));
      input.value = '';
    });
  };
  // Example songs: pick one (the loaded example patch's own song is preselected),
  // then ⬇ into song writes the samples into it, like an uploaded .mod.
  const doFetch = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const songSel = overlay.querySelector('#ex-song') as HTMLSelectElement | null;
  const songBtn = overlay.querySelector('#dl-ex-song') as HTMLButtonElement | null;
  if (songSel && songBtn) {
    attachWheelStep(songSel);
    songSel.addEventListener('change', () => { songBtn.disabled = !songSel.value; });
    void doFetch(`${SONGS_DIR}index.json`).then((r) => (r.ok ? r.json() : [])).then((list: ExampleSong[]) => {
      for (const e of list) {
        const o = document.createElement('option');
        o.value = e.song;
        o.textContent = e.song.replace(/\.mod$/i, '');
        songSel.appendChild(o);
      }
      const own = list.find((e) => e.patch === opts.patchFileName);
      if (own) songSel.value = own.song;
      songBtn.disabled = !songSel.value;
    }, () => { songSel.disabled = true; });
    songBtn.addEventListener('click', () => {
      const name = songSel.value;
      if (!name) return;
      status(`loading ${name}…`);
      void doFetch(`${SONGS_DIR}${pathPart(name)}`)
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .then((buf) => guard(() => {
          download(name, modWithSamples(new Uint8Array(buf), patch, renderedBytes(patch)), BIN);
          status(`updated ${name} — ${usedCount(patch)} samples, 8 bit`);
        }), (e: unknown) => status(`could not load ${name}: ${(e as Error).message}`, true));
    });
  }

  upload('up-mod', (src) => ({ bytes: modWithSamples(src, patch, renderedBytes(patch)), message: `${usedCount(patch)} samples, 8 bit` }));
  upload('up-xm', (src) => {
    const { bytes, count } = xmWithSamples(src, patch, renderPatchWide(patch));
    return { bytes, message: `${count} samples, 16 bit mono (C-5 = C-3 in ProTracker)` };
  });
}

