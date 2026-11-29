// @vitest-environment jsdom
//
// The wave viewer's trim mode (the SAMPLES popup): a [start, end) selection with
// two draggable handles (mouse, or one finger on a phone). The host clamps every
// proposed position; the handles stop where the host says.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeWaveViewer } from '../../src/ui/wave-viewer';
import { clampTrim } from '../../src/ui/sample-import';

function mount(max = 65534) {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  document.body.appendChild(root);
  const changes: Array<{ start: number; end: number }> = [];
  const onTrim = vi.fn((start: number, end: number, moving: 'start' | 'end' | 'move') => {
    const t = clampTrim(start, end, 1000, max, moving === 'move' ? 'both' : moving);
    if (t) changes.push(t);
    return t;
  });
  const viewer = makeWaveViewer(root, { trim: { onChange: onTrim } });
  const s = new Int16Array(1000);
  for (let i = 0; i < s.length; i++) s[i] = ((i * 23) & 0xff) * 128 - 16384;
  viewer.setSample(s);
  viewer.setTrim({ start: 200, end: 800 });
  const canvas = root.querySelector('canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 140, width: 1000, height: 140, x: 0, y: 0, toJSON: () => '' });
  const meta = root.querySelector('.wave-viewer-meta') as HTMLElement;
  return { root, canvas, viewer, onTrim, changes, meta };
}

const mouse = (el: EventTarget, type: string, x: number): void => {
  el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 70, bubbles: true }));
};

beforeEach(() => { document.body.innerHTML = ''; });

describe('wave viewer — trim handles', () => {
  it('shows the selection in the meta line', () => {
    const { meta } = mount();
    expect(meta.textContent).toContain('trim 200–800 (600)');
  });

  it('both handles advertise themselves with an ew-resize cursor', () => {
    const { canvas } = mount();
    mouse(canvas, 'mousemove', 205);
    expect(canvas.style.cursor).toBe('ew-resize');
    mouse(canvas, 'mousemove', 795);
    expect(canvas.style.cursor).toBe('ew-resize');
    mouse(canvas, 'mousemove', 500);
    expect(canvas.style.cursor).not.toBe('ew-resize');
  });

  it('dragging the start handle moves the start; the end stays', () => {
    const { canvas, onTrim, meta } = mount();
    mouse(canvas, 'mousedown', 200);
    mouse(document, 'mousemove', 300);
    mouse(document, 'mouseup', 300);
    expect(onTrim).toHaveBeenLastCalledWith(300, 800, 'start');
    expect(meta.textContent).toContain('trim 300–800 (500)');
  });

  it('dragging the end handle stops at the host\'s max length', () => {
    const { canvas, meta } = mount(400);
    mouse(canvas, 'mousedown', 800);
    mouse(document, 'mousemove', 990);
    mouse(document, 'mouseup', 990);
    expect(meta.textContent).toContain('trim 200–600 (400)');
  });

  it('the handles cannot cross: at least 2 samples stay selected', () => {
    const { canvas, meta } = mount();
    mouse(canvas, 'mousedown', 800);
    mouse(document, 'mousemove', 0);
    mouse(document, 'mouseup', 0);
    expect(meta.textContent).toContain('trim 200–202 (2)');
  });

  it('a drag outside the band pans instead of trimming', () => {
    const { canvas, onTrim } = mount();
    mouse(canvas, 'mousedown', 100);
    mouse(document, 'mousemove', 120);
    mouse(document, 'mouseup', 120);
    expect(onTrim).not.toHaveBeenCalled();
  });

  it('inside the band the cursor says it can be moved (grab)', () => {
    const { canvas } = mount();
    mouse(canvas, 'mousemove', 500);
    expect(canvas.style.cursor).toBe('grab');
    mouse(canvas, 'mousemove', 100);
    expect(canvas.style.cursor).toBe('');
  });

  it('dragging inside the band moves the whole selection (same length)', () => {
    const { canvas, onTrim, meta } = mount();
    mouse(canvas, 'mousedown', 500);
    mouse(document, 'mousemove', 600);
    expect(onTrim).toHaveBeenLastCalledWith(300, 900, 'move');
    mouse(document, 'mousemove', 300);
    mouse(document, 'mouseup', 300);
    expect(meta.textContent).toContain('trim 0–600 (600)'); // stops at the start, keeps its length
  });

  it('a moved band stops at the end of the sample, keeping its length', () => {
    const { canvas, meta } = mount();
    mouse(canvas, 'mousedown', 500);
    mouse(document, 'mousemove', 950);
    mouse(document, 'mouseup', 950);
    expect(meta.textContent).toContain('trim 400–1000 (600)');
  });

  it('one finger on a handle drags it (phones)', () => {
    const { canvas, meta } = mount();
    const touch = (type: string, x: number): void => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & { touches: unknown; changedTouches: unknown };
      const list = type === 'touchend' ? [] : [{ clientX: x, clientY: 70 }];
      Object.defineProperty(ev, 'touches', { value: list });
      Object.defineProperty(ev, 'changedTouches', { value: [{ clientX: x, clientY: 70 }] });
      canvas.dispatchEvent(ev);
    };
    touch('touchstart', 790);
    touch('touchmove', 700);
    touch('touchend', 700);
    expect(meta.textContent).toContain('trim 200–710 (510)'); // the handle moves by the finger's travel
  });

  it('one finger inside the band moves the whole selection (phones)', () => {
    const { canvas, meta } = mount();
    const touch = (type: string, x: number): void => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & { touches: unknown; changedTouches: unknown };
      const list = type === 'touchend' ? [] : [{ clientX: x, clientY: 70 }];
      Object.defineProperty(ev, 'touches', { value: list });
      Object.defineProperty(ev, 'changedTouches', { value: [{ clientX: x, clientY: 70 }] });
      canvas.dispatchEvent(ev);
    };
    touch('touchstart', 500);
    touch('touchmove', 450);
    touch('touchend', 450);
    expect(meta.textContent).toContain('trim 150–750 (600)');
  });
});

describe('wave viewer — trim commit (one undo step per drag)', () => {
  it('onCommit fires once when a trim drag ends, not per move and not for a pan', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    document.body.appendChild(root);
    const onCommit = vi.fn();
    const viewer = makeWaveViewer(root, { trim: { onChange: (s, e, m) => clampTrim(s, e, 1000, 65534, m === 'move' ? 'both' : m), onCommit } });
    viewer.setSample(new Int16Array(1000));
    viewer.setTrim({ start: 200, end: 800 });
    const canvas = root.querySelector('canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 140, width: 1000, height: 140, x: 0, y: 0, toJSON: () => '' });
    mouse(canvas, 'mousedown', 800);
    for (const x of [780, 760, 740]) mouse(document, 'mousemove', x);
    expect(onCommit).not.toHaveBeenCalled();
    mouse(document, 'mouseup', 740);
    expect(onCommit).toHaveBeenCalledTimes(1);
    mouse(canvas, 'mousedown', 100); // a pan
    mouse(document, 'mousemove', 120);
    mouse(document, 'mouseup', 120);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
