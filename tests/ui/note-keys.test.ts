// The tracker keyboard (AmigaKlang V1.5 MainForm.noteKeys / NoteOn): the lower
// row Z S X D C V G B H N J M , L . ; / and the upper row Q 2 W 3 E R 5 T 6 Y 7
// U I 9 O 0 P; note = (octave − 1) · 12 + key, played only below 36 (C-4).
import { describe, it, expect } from 'vitest';
import { noteForKey, NOTE_KEY_CODES } from '../../src/ui/note-keys';

describe('note keys (V1.5 tracker keyboard)', () => {
  it('maps the lower row from C of the octave, the upper row one octave higher', () => {
    expect(noteForKey('KeyZ', 1)).toBe('C-1');
    expect(noteForKey('KeyS', 1)).toBe('C#1');
    expect(noteForKey('KeyM', 1)).toBe('B-1');
    expect(noteForKey('KeyQ', 1)).toBe('C-2');
    expect(noteForKey('Digit2', 1)).toBe('C#2');
    expect(noteForKey('KeyP', 1)).toBe('E-3');
  });

  it('"," is the C above the lower row: C-3 at octave 2 (as in V1.5)', () => {
    expect(noteForKey('Comma', 2)).toBe('C-3');
    expect(noteForKey('KeyZ', 2)).toBe('C-2');
    expect(noteForKey('Slash', 2)).toBe('E-3');
  });

  it('nothing plays from C-4 up (V1.5 has 3 octaves)', () => {
    expect(noteForKey('KeyM', 3)).toBe('B-3');
    expect(noteForKey('Comma', 3)).toBeNull();
    expect(noteForKey('KeyQ', 3)).toBeNull();
  });

  it('other keys are not notes', () => {
    expect(noteForKey('KeyA', 2)).toBeNull();
    expect(noteForKey('Space', 2)).toBeNull();
    expect(noteForKey('Digit1', 2)).toBeNull();
  });

  it("has exactly V1.5's 34 keys", () => {
    expect(Object.keys(NOTE_KEY_CODES).length).toBe(34);
  });
});
