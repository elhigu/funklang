// The tracker keyboard handler (AmigaKlang V1.5 OnKeyDown / OnKeyUp → NoteOn /
// NoteOff). A note key (note-keys.ts) plays at the chosen octave. Key repeat,
// Ctrl / Alt / Meta, Shift (so "?" stays the help key) and typing in a text
// field / select do nothing, nor does anything while the host is `blocked`
// (a popup is open). Releasing the key that started the current note calls
// `onRelease` (a looped instrument stops there, as in V1.5).
import { noteForKey, type Octave } from './note-keys';

export interface NoteKeyboardOptions {
  octave: () => Octave;
  blocked: () => boolean;
  onNote: (note: string) => void;
  onRelease: () => void;
}

const isField = (el: EventTarget | null): boolean => {
  const h = el as HTMLElement | null;
  return !!h && (h.isContentEditable || h.tagName === 'INPUT' || h.tagName === 'TEXTAREA' || h.tagName === 'SELECT');
};

/** Listen on `target`; returns a function that removes the listeners. */
export function attachNoteKeyboard(target: Document, opts: NoteKeyboardOptions): () => void {
  let held: string | null = null;
  const down = (ev: KeyboardEvent): void => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
    if (isField(ev.target) || isField(target.activeElement) || opts.blocked()) return;
    const note = noteForKey(ev.code, opts.octave());
    if (!note) return;
    ev.preventDefault();
    if (ev.repeat) return;
    held = ev.code;
    opts.onNote(note);
  };
  const up = (ev: KeyboardEvent): void => {
    if (held !== null && ev.code === held) {
      held = null;
      opts.onRelease();
    }
  };
  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  return () => {
    target.removeEventListener('keydown', down);
    target.removeEventListener('keyup', up);
  };
}
