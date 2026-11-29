// src/ui/code-export-modal.ts
//
// "EXPORT CODE" panel: shows the generated m68k assembly (byte-exact Aklang2Asm
// port) for the current patch, the EXACT assembled .bin size (vasm-WASM,
// computed live), and download buttons for .asm / .bin / .mod — plus, when the
// patch has imports, Isamp.raw (the external sample data AK_Generate's a2 points
// at, V1.5 `ExeCreator.BuildImportedSamples`) — and V1.5's two other asm exports,
// exemusic16.asm (aklang2asm -unz) and arcmusic.asm (-arm), and funklang's C export
// (src/codegen/c-export.ts: the patch as portable C that renders V1.5's samples
// exactly; a .zip with everything, or Inst.h alone) — all client-side. Presentation
// only; pattern follows size-breakdown-modal.ts.
// The "sample files" section (V1.5 "Save actual sample", "Export all WAVs", "Export
// samples to amiga mod / XM") and funklang's test .mod live in export-samples.ts.
import type { Patch } from '../patch/types';
import { emitAkGenerate, emitAkGenerateUnz, emitArmGenerate } from '../asm/akgen';
import { patchSlotErrors } from '../patch/validation';
import { emitMod } from '../codegen/mod';
import { assembleBin } from '../asm/assemble-bin';
import { fmtBytes } from './format';
import { buildImportedSamples } from '../asm/isamp';
import { IMPORT_BUDGET, totalStoredImportLength } from '../patch/queries';
import { sampleExportsHtml, wireSampleExports } from './export-samples';
import { cExportRefusal, cExportZip, emitCInst } from '../codegen/c-export';

export interface CodeExportModal {
  /** `activeIdx`: the instrument "⬇ .wav" writes (the editor's current one). */
  /** `patchFileName`: the loaded file, so its own example song is preselected. */
  open(patch: Patch, activeIdx?: number, patchFileName?: string): void;
  close(): void;
  isOpen(): boolean;
}

function download(name: string, data: string | Uint8Array, mime: string): void {
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function mountCodeExportModal(root: HTMLElement, mountOpts: { fetchImpl?: typeof fetch } = {}): CodeExportModal {
  const overlay = document.createElement('div');
  overlay.id = 'code-export-overlay';
  overlay.className = 'size-breakdown-overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  root.appendChild(overlay);

  const close = (): void => overlay.classList.add('hidden');
  const isOpen = (): boolean => !overlay.classList.contains('hidden');
  overlay.addEventListener('click', (ev) => { if (ev.target === overlay) close(); });

  const open = (patch: Patch, activeIdx = 0, patchFileName = ''): void => {
    // V1.5 CanExport: no asm / bin while an instrument has an error ("Error in instruments").
    const errors = patchSlotErrors(patch);
    let asm = '';
    let failure = errors.length > 0 ? `Error in instruments:\n${errors.join('\n')}` : '';
    // funklang's check (V1.5 only turns the total red): the imports must fit the
    // 32767-byte sample block of the exe.
    const block = totalStoredImportLength(patch);
    if (!failure && block > IMPORT_BUDGET) {
      failure = `Sample block too big: ${block} bytes (max ${IMPORT_BUDGET}). Shorten, ADPCM or clear slots in SAMPLES.`;
    }
    if (!failure) {
      try { asm = emitAkGenerate(patch); } catch (e) { failure = (e as Error).message; }
    }
    const isampLen = totalStoredImportLength(patch);
    overlay.innerHTML = `
      <div class="size-breakdown-inner code-export-inner" role="document">
        <header><h2>EXPORT CODE</h2><button id="code-export-close" aria-label="Close">✕</button></header>
        <p class="size-breakdown-note">Generated entirely in the browser. The <strong>.bin</strong> is the byte-exact Amiga generation code (assembled by vasm); its size is exact. The <strong>.mod</strong> bakes every instrument's rendered sample into an empty ProTracker module so you can load them in a tracker.</p>
        <section>
          <div class="code-export-row">
            <span>exact .bin size: <strong id="code-export-size">computing…</strong></span>
            <span class="code-export-actions">
              <button id="dl-asm">⬇ .asm</button>
              <button id="dl-bin" disabled>⬇ .bin</button>
              <button id="dl-mod">⬇ .mod</button>
            </span>
          </div>
          <div class="code-export-row">
            <span>other aklang2asm 1.23 targets (asm text):</span>
            <span class="code-export-actions">
              <button id="dl-asm16">⬇ exemusic16.asm (UNZ 16-bit)</button>
              <button id="dl-asm-arm">⬇ arcmusic.asm (Archimedes)</button>
            </span>
          </div>
          <div class="code-export-row">
            <span>C (AmigaKlang V1.5): compiled with any C compiler it renders these exact samples</span>
            <span class="code-export-actions">
              <button id="dl-c-zip" title="Inst.h, Ilen.h, Iset.h, synthnodes.h, synth.c, a host main.c and Makefile (+ Isamp.raw)">⬇ C (.zip)</button>
              <button id="dl-inst-h" title="The per-instrument statements alone (upstream's exe_creator layout)">⬇ Inst.h</button>
            </span>
          </div>
          ${isampLen > 0 ? `<div class="code-export-row">
            <span>external samples (a2): <strong>${isampLen} bytes</strong> — delta-coded imports, then ADPCM</span>
            <span class="code-export-actions"><button id="dl-isamp" title="The imported-sample data AK_Generate reads through a2 (AmigaKlang V1.5's Isamp.raw)">⬇ Isamp.raw</button></span>
          </div>` : ''}
        </section>
        ${sampleExportsHtml(patch, activeIdx)}
        <section>
          <h3>m68k assembly (AK_Generate)</h3>
          <pre class="code-export-pre" id="code-export-asm"></pre>
        </section>
      </div>`;
    (overlay.querySelector('#code-export-asm') as HTMLElement).textContent = failure || asm;
    (overlay.querySelector('#code-export-close') as HTMLButtonElement).addEventListener('click', close);
    const asmBtn = overlay.querySelector('#dl-asm') as HTMLButtonElement;
    if (failure) asmBtn.disabled = true;
    else asmBtn.addEventListener('click', () => download('exemusic.asm', asm, 'text/plain'));
    // V1.5 "Export ASM Source (16 bit)" / "(Archimedes)": refused like the asm, and where
    // aklang2asm itself refuses the patch for that target (the reason is the tooltip).
    const textExport = (sel: string, file: string, what: string, gen: (p: Patch) => string): void => {
      const btn = overlay.querySelector(sel) as HTMLButtonElement;
      let text = '';
      let why = failure;
      if (!why) { try { text = gen(patch); } catch (e) { why = (e as Error).message; } }
      if (why) { btn.disabled = true; btn.title = why; return; }
      btn.title = what;
      btn.addEventListener('click', () => download(file, text, 'text/plain'));
    };
    textExport('#dl-asm16', 'exemusic16.asm', 'aklang2asm -unz: 16-bit samples, one routine per instrument (Platon42\'s UNZ player)', emitAkGenerateUnz);
    textExport('#dl-asm-arm', 'arcmusic.asm', 'aklang2asm -arm: ARM code for the Acorn Archimedes (vasm), 8-bit samples', (p) => emitArmGenerate(p));
    // C export: refused only for what it can't express (the vocoder); the reason is the tooltip.
    const cRefusal = cExportRefusal(patch);
    const cZipBtn = overlay.querySelector('#dl-c-zip') as HTMLButtonElement;
    const instBtn = overlay.querySelector('#dl-inst-h') as HTMLButtonElement;
    if (cRefusal) {
      for (const b of [cZipBtn, instBtn]) { b.disabled = true; b.title = cRefusal; }
    } else {
      cZipBtn.addEventListener('click', () => download('exemusic-c.zip', cExportZip(patch), 'application/zip'));
      instBtn.addEventListener('click', () => download('Inst.h', emitCInst(patch), 'text/plain'));
    }
    // .mod / .xm / .wav are built on demand (they render the patch) so the modal opens fast.
    (overlay.querySelector('#dl-mod') as HTMLButtonElement).addEventListener('click', () => download('exemusic.mod', emitMod(patch), 'application/octet-stream'));
    wireSampleExports(overlay, patch, activeIdx, { patchFileName, fetchImpl: mountOpts.fetchImpl });
    const isampBtn = overlay.querySelector('#dl-isamp') as HTMLButtonElement | null;
    if (isampBtn && block > IMPORT_BUDGET) { isampBtn.disabled = true; isampBtn.title = failure; }
    else isampBtn?.addEventListener('click', () =>
      download('Isamp.raw', buildImportedSamples(patch), 'application/octet-stream'));
    overlay.classList.remove('hidden');

    // Assemble async (loads vasm-WASM); fill in exact size + enable .bin download.
    const sizeEl = overlay.querySelector('#code-export-size') as HTMLElement;
    const binBtn = overlay.querySelector('#dl-bin') as HTMLButtonElement;
    if (failure) { sizeEl.textContent = block > IMPORT_BUDGET ? 'not available (sample block too big)' : 'not available (fix the red instruments)'; return; }
    void assembleBin(patch, { format: 'bin' }).then((r) => {
      if (!isOpen()) return;
      if (r.ok) {
        sizeEl.textContent = `${fmtBytes(r.size!)} (${r.size} bytes)`;
        binBtn.disabled = false;
        binBtn.addEventListener('click', () => download('exemusic.bin', r.bytes!, 'application/octet-stream'));
      } else {
        sizeEl.textContent = `assembly failed (${r.error ?? '?'})`;
      }
    });
  };

  return { open, close, isOpen };
}
