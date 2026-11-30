// Slot-row widgets for AmigaKlang V1.5's two new ops.
//
// - Bytebeat (26): the formula box (V1.5 TextBoxBytebeatFormula: Enter or leaving
//   the box applies it, trimmed and capped at 120 characters — SetBytebeatFormula;
//   funklang also applies, and so plays, every edit that compiles while typing),
//   the examples list (ComboBoxBytebeatExamples, Bytebeat.Examples) and the error
//   line (labelBytebeatError, "Error: …").
// - Sample Mixer (25): its pattern, read-only — funklang has no pattern editor —
//   with V1.5's info (labelMixerInfo: speed and length; labelMixerUses: the
//   instruments it plays).
import type { PatchModel } from '../patch/model';
import type { Slot } from '../patch/types';
import { BYTEBEAT_EXAMPLES, BYTEBEAT_MAX_LENGTH, bytebeatError, compactFormula } from '../dsp/bytebeat';
import { mixerPattern, patternLength } from '../dsp/sequencer';
import { slotError } from '../patch/validation';
import { attachWheelStep } from './wheel';

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

// V1.5 Help.cs tooltips.
const FORMULA_TIP = 'Formula over t (sample number 0, 1, 2 ...). Plays as you type once it compiles.\n'
  + 'Numbers: 0-65535 or hex 0x..; operators like in C: * / % + - << >> < <= > >= == != & ^ | && || ?: and unary - ~ !, parentheses.\n'
  + '16 bit without sign: overflow wraps, x/0 = 0, shifts by 16 or more give 0. The low byte of the result is the sample (8 bit, centered).';
const EXAMPLES_TIP = 'Classic bytebeat formulas to start from.';
const ERROR_TIP = 'What is wrong with the formula (the slot stays silent until it is fixed).';
const PATTERN_TIP = 'Pattern of the sequencer this node mixes. funklang plays the patterns of a loaded AmigaKlang V1.5 patch but cannot edit them.';

const stop = (el: HTMLElement): void => {
  for (const ev of ['click', 'mousedown', 'dblclick', 'keydown']) el.addEventListener(ev, (e) => e.stopPropagation());
};

/** The bytebeat formula editor for slot `slotIdx` of instrument `instrIdx`. */
export function renderBytebeatEditor(model: PatchModel, instrIdx: number, slotIdx: number, slot: Slot): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'param param-formula';

  const label = document.createElement('span');
  label.className = 'pname';
  label.textContent = 'formula';
  wrap.appendChild(label);

  const box = document.createElement('div');
  box.className = 'bytebeat-box';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'bytebeat-formula';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.maxLength = 1000; // the cap is applied on commit, like V1.5
  input.value = slot.formula ?? '';
  input.title = FORMULA_TIP;
  const err = bytebeatError(slot.formula);
  input.classList.toggle('bytebeat-bad', err !== null);

  const examples = document.createElement('select');
  examples.className = 'param-enum-select bytebeat-examples';
  examples.title = EXAMPLES_TIP;
  const prompt = document.createElement('option');
  prompt.value = '';
  prompt.textContent = 'examples…';
  prompt.disabled = true; // a label, never a choice: the wheel skips it
  examples.appendChild(prompt);
  BYTEBEAT_EXAMPLES.forEach((f, k) => {
    const o = document.createElement('option');
    o.value = String(k + 1);
    o.textContent = f;
    examples.appendChild(o);
  });
  // V1.5 ShowBytebeat: the example the (compacted) formula is, if any.
  examples.selectedIndex = BYTEBEAT_EXAMPLES.indexOf(compactFormula(slot.formula)) + 1;

  const error = document.createElement('div');
  error.className = 'bytebeat-error';
  error.title = ERROR_TIP;
  error.textContent = err === null ? '' : `Error: ${err}`;

  // V1.5 SetBytebeatFormula: trim, cap at 120.
  const clean = (text: string): string => {
    const f = text.trim();
    return f.length > BYTEBEAT_MAX_LENGTH ? f.substring(0, BYTEBEAT_MAX_LENGTH) : f;
  };
  const showError = (f: string): void => {
    const e = bytebeatError(f);
    input.classList.toggle('bytebeat-bad', e !== null);
    error.textContent = e === null ? '' : `Error: ${e}`;
    examples.selectedIndex = BYTEBEAT_EXAMPLES.indexOf(compactFormula(f)) + 1;
  };
  // Only an actual change is an edit: a param edit re-renders and plays the
  // instrument without rebuilding the row, so the field keeps the focus.
  const store = (f: string): void => {
    if (f !== (slot.formula ?? '')) model.setSlotParam(instrIdx, slotIdx, 'formula', f);
  };
  // The formula the row was built with: committing a different one rebuilds the
  // row, since the formula decides the slot's validity (red row).
  let built = slot.formula ?? '';
  const apply = (text: string): void => {
    const f = clean(text);
    input.value = f;
    store(f);
    if (f === built) return;
    built = f;
    model.events.emit({ instrIdx, kind: 'structure' });
  };
  // Live: every edit that compiles is applied (and so heard) while typing; one
  // that doesn't shows its error and leaves the last good formula playing.
  let beforeTyping = slot.formula ?? '';
  input.addEventListener('focus', () => { beforeTyping = slot.formula ?? ''; });
  input.addEventListener('input', () => {
    const f = clean(input.value);
    showError(f);
    if (bytebeatError(f) === null) store(f);
  });
  let reverting = false;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); apply(input.value); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      reverting = true;
      input.value = beforeTyping;
      store(beforeTyping);
      showError(beforeTyping);
      input.blur();
      reverting = false;
    }
  });
  input.addEventListener('blur', () => { if (!reverting) apply(input.value); });
  examples.addEventListener('change', () => {
    const k = parseInt(examples.value, 10);
    if (Number.isFinite(k) && k >= 1) apply(BYTEBEAT_EXAMPLES[k - 1]!);
  });
  stop(input);
  stop(examples);
  attachWheelStep(examples); // the wheel steps through the examples, like every select

  const line = document.createElement('div');
  line.className = 'bytebeat-line';
  line.append(input, examples);
  box.append(line, error);
  wrap.appendChild(box);
  return wrap;
}

/** The Sample Mixer's pattern, read-only, with V1.5's info texts. */
export function renderPatternInfo(model: PatchModel, slot: Slot): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'param param-pattern';
  const label = document.createElement('span');
  label.className = 'pname';
  label.textContent = 'pattern';
  wrap.appendChild(label);
  const num = mixerPattern(slot.gainVal);
  const pattern = model.patch.patterns?.[num];
  const info = document.createElement('span');
  info.className = 'mixer-pattern';
  info.title = PATTERN_TIP;
  const used = new Set<number>();
  for (const row of pattern?.rows ?? []) for (const c of row) if (c.instrument !== 0) used.add(c.instrument);
  const uses = used.size === 0
    ? 'The pattern is empty.'
    : `instruments ${[...used].sort((a, b) => a - b).map(hex2).join(' ')}`;
  const speed = pattern?.speed ?? 6;
  info.textContent = `${hex2(num)} · speed ${hex2(speed)}, 16 rows = ${patternLength(speed)} samples · ${uses}`;
  wrap.appendChild(info);
  return wrap;
}

/** V1.5's error for a slot of op 25 / 26 as a line under the params, or null. */
export function renderSlotError(model: PatchModel, instrIdx: number, slot: Slot): HTMLElement | null {
  if (slot.fn === 26) return null; // the formula editor has its own error line
  const msg = slotError(model.patch, instrIdx, slot);
  if (msg === null) return null;
  const el = document.createElement('div');
  el.className = 'slot-error';
  el.textContent = msg;
  return el;
}
