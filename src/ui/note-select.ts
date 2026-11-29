// The note <select> shared by the top bar's audition NOTE and the SAMPLES
// popup's preview note: the same NOTE_LIST options (C-1 … B-3, Klang's Paula
// rates), the same `.note-select` styling, and the wheel steps it.
import { NOTE_LIST, DEFAULT_NOTE } from './note-table';
import { attachWheelStep } from './wheel';

/** The `<option>`s for a note select, `selected` pre-selected. */
export function noteOptionsHtml(selected: string): string {
  return NOTE_LIST.map((n) => `<option value="${n}"${n === selected ? ' selected' : ''}>${n}</option>`).join('');
}

export interface NoteSelectOptions {
  id?: string | undefined;
  /** Initial note (default C-3). */
  value?: string | undefined;
  title?: string | undefined;
  onChange: (note: string) => void;
}

/** A ready note select (wheel-steppable). */
export function makeNoteSelect(opts: NoteSelectOptions): HTMLSelectElement {
  const sel = document.createElement('select');
  sel.className = 'note-select';
  if (opts.id) sel.id = opts.id;
  if (opts.title) sel.title = opts.title;
  sel.innerHTML = noteOptionsHtml(opts.value && NOTE_LIST.includes(opts.value) ? opts.value : DEFAULT_NOTE);
  sel.addEventListener('change', () => opts.onChange(sel.value));
  attachWheelStep(sel);
  return sel;
}
