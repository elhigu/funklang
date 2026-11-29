// @vitest-environment jsdom
//
// The tracker keyboard handler (AmigaKlang V1.5 OnKeyDown / OnKeyUp → NoteOn /
// NoteOff): a note key plays at the chosen octave; key repeat, Ctrl / Alt / Meta,
// Shift (keeps "?" for help) and typing in a field do nothing; releasing the key
// that started the note releases it.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { attachNoteKeyboard } from '../../src/ui/note-keyboard';

const key = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
  const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe('note keyboard', () => {
  let onNote: ReturnType<typeof vi.fn>;
  let onRelease: ReturnType<typeof vi.fn>;
  let octave: 1 | 2 | 3;
  let blocked: boolean;
  let detach: () => void;
  beforeEach(() => {
    document.body.innerHTML = '<input id="name" type="text"><select id="sel"><option>a</option></select>';
    onNote = vi.fn(); onRelease = vi.fn(); octave = 2; blocked = false;
    detach?.();
    detach = attachNoteKeyboard(document, { octave: () => octave, blocked: () => blocked, onNote, onRelease });
  });

  it('"," plays C-3 at octave 2; the key is consumed', () => {
    const e = key('keydown', 'Comma');
    expect(onNote).toHaveBeenCalledWith('C-3');
    expect(e.defaultPrevented).toBe(true);
  });

  it('follows the octave', () => {
    octave = 1; key('keydown', 'KeyQ');
    octave = 3; key('keydown', 'KeyZ');
    expect(onNote.mock.calls.map((c) => c[0])).toEqual(['C-2', 'C-3']);
  });

  it('releasing the key that started the note releases it; another key up does not', () => {
    key('keydown', 'KeyZ');
    key('keyup', 'KeyX');
    expect(onRelease).not.toHaveBeenCalled();
    key('keyup', 'KeyZ');
    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it('a new note takes over: releasing the old key no longer releases', () => {
    key('keydown', 'KeyZ');
    key('keydown', 'KeyX');
    key('keyup', 'KeyZ');
    expect(onRelease).not.toHaveBeenCalled();
    key('keyup', 'KeyX');
    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it('ignores key repeat, modifiers, Shift ("?" is help) and C-4 and up', () => {
    key('keydown', 'KeyZ', { repeat: true });
    key('keydown', 'KeyZ', { ctrlKey: true });
    key('keydown', 'KeyZ', { altKey: true });
    key('keydown', 'KeyZ', { metaKey: true });
    key('keydown', 'Slash', { shiftKey: true });
    octave = 3; key('keydown', 'KeyQ');
    expect(onNote).not.toHaveBeenCalled();
  });

  it('typing in a text field or a select does not play', () => {
    key('keydown', 'KeyZ', {}, document.getElementById('name')!);
    key('keydown', 'KeyZ', {}, document.getElementById('sel')!);
    expect(onNote).not.toHaveBeenCalled();
  });

  it('does nothing while the host says it is blocked (a popup is open)', () => {
    blocked = true;
    key('keydown', 'KeyZ');
    expect(onNote).not.toHaveBeenCalled();
  });

  it('detach removes the listeners', () => {
    detach();
    key('keydown', 'KeyZ');
    expect(onNote).not.toHaveBeenCalled();
  });
});
