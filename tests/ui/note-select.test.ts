// @vitest-environment jsdom
//
// The note select shared by the top bar (audition NOTE) and the SAMPLES popup
// (the note its preview plays at): same options, same styling class, the wheel
// steps it.
import { describe, it, expect, vi } from 'vitest';
import { makeNoteSelect, noteOptionsHtml } from '../../src/ui/note-select';
import { NOTE_LIST, DEFAULT_NOTE } from '../../src/ui/note-table';

describe('note select', () => {
  it('noteOptionsHtml lists C-1..B-3 with the chosen one selected', () => {
    const sel = document.createElement('select');
    sel.innerHTML = noteOptionsHtml('A-2');
    expect([...sel.options].map((o) => o.value)).toEqual([...NOTE_LIST]);
    expect(sel.value).toBe('A-2');
  });

  it('makeNoteSelect: C-3 by default, the shared class, picking / the wheel call back with the note', () => {
    const onChange = vi.fn();
    const sel = makeNoteSelect({ id: 'x', onChange });
    expect(sel.id).toBe('x');
    expect(sel.value).toBe(DEFAULT_NOTE);
    expect(sel.classList.contains('note-select')).toBe(true);
    sel.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    expect(onChange).toHaveBeenLastCalledWith('C#3');
    sel.value = 'G-1';
    sel.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenLastCalledWith('G-1');
  });
});
