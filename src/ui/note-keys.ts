// The tracker keyboard, as AmigaKlang V1.5 (MainForm.noteKeys / NoteOn): the
// lower row Z S X D C V G B H N J M , L . ; / and the upper row Q 2 W 3 E R 5
// T 6 Y 7 U I 9 O 0 P, by physical key (KeyboardEvent.code) so it works on any
// layout. note = (octave − 1) · 12 + key; V1.5 plays only notes below 36 (C-4).
import { NOTE_LIST } from './note-table';

export const NOTE_KEY_CODES: Readonly<Record<string, number>> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
  Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21,
  Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28,
};

export type Octave = 1 | 2 | 3;
export const DEFAULT_OCTAVE: Octave = 2;

/** The note a key plays at `octave` ('C-3' …), or null (not a note key, or C-4 and up). */
export function noteForKey(code: string, octave: Octave): string | null {
  const k = NOTE_KEY_CODES[code];
  if (k === undefined) return null;
  const n = (octave - 1) * 12 + k;
  return n < NOTE_LIST.length ? NOTE_LIST[n]! : null;
}
