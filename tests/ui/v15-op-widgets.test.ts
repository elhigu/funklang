// @vitest-environment jsdom
// The slot-row widgets of the AmigaKlang V1.5 ops: the bytebeat formula editor
// (V1.5 TextBoxBytebeatFormula / ComboBoxBytebeatExamples / labelBytebeatError) and
// the Sample Mixer's read-only pattern (V1.5 labelMixerInfo / labelMixerUses).
import { describe, it, expect, beforeEach } from 'vitest';
import { PatchModel } from '../../src/patch/model';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';
import { renderSlotGrid } from '../../src/ui/slot-grid';
import { patternLength } from '../../src/dsp/sequencer';

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});

function one(slot: Slot, idx = 0, patch: Patch = emptyPatch()): { p: Patch; m: PatchModel } {
  const ins = patch.instruments[idx]!;
  ins.name = 'x'; ins.sampleLength = 1000; ins.loopLength = 1000;
  ins.slots = [slot];
  const m = new PatchModel(patch);
  renderSlotGrid(root, m, idx);
  return { p: patch, m };
}

const bb = (formula: string): Slot => ({ ...emptySlot(), fn: 26, outVar: 1, gainVal: 128, formula });
const input = (): HTMLInputElement => root.querySelector('input.bytebeat-formula') as HTMLInputElement;
const error = (): string => (root.querySelector('.bytebeat-error') as HTMLElement).textContent ?? '';
const examples = (): HTMLSelectElement => root.querySelector('select.bytebeat-examples') as HTMLSelectElement;

describe('bytebeat formula editor', () => {
  it('shows the formula, no error, and the matching example', () => {
    one(bb('t*(42&t>>10)'));
    expect(input().value).toBe('t*(42&t>>10)');
    expect(error()).toBe('');
    expect(examples().selectedIndex).toBe(2); // [0] is the "examples…" prompt
    expect(Array.from(examples().options).slice(1).map((o) => o.textContent)).toContain('t*(t>>5|t>>8)');
  });

  it('Enter applies the trimmed formula; the error line shows what is wrong', () => {
    const { p } = one(bb('t'));
    input().value = '  t*  ';
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*');
    renderSlotGrid(root, new PatchModel(p), 0);
    expect(error()).toBe('Error: formula incomplete at 3');
    expect(input().classList.contains('bytebeat-bad')).toBe(true);
  });

  it('caps the formula at 120 characters (V1.5 SetBytebeatFormula)', () => {
    const { p } = one(bb('t'));
    input().value = 't'.repeat(130);
    input().dispatchEvent(new Event('blur'));
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t'.repeat(120));
  });

  it('picking an example applies it', () => {
    const { p } = one(bb('t'));
    examples().value = '4';
    examples().dispatchEvent(new Event('change'));
    expect(p.instruments[0]!.slots[0]!.formula).toBe('(t*5&t>>7)|(t*3&t>>10)');
  });
});

describe('bytebeat formula editor · live while typing', () => {
  const type = (text: string): void => {
    input().focus();
    input().value = text;
    input().dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('a formula that compiles is applied as you type, without leaving the field', () => {
    const { p, m } = one(bb('t'));
    const kinds: string[] = [];
    m.events.on((e) => kinds.push(e.kind));
    type('t*3 ');
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*3');
    expect(kinds).toEqual(['param']); // a param edit: re-renders + plays, the row (and the focus) stays
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('t*3 '); // what you typed is left alone
    expect(error()).toBe('');
  });

  it('a formula that does not compile keeps the last one playing and shows the error', () => {
    const { p } = one(bb('t'));
    type('t*3');
    type('t*3&');
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*3');
    expect(error()).toBe('Error: formula incomplete at 5');
    expect(input().classList.contains('bytebeat-bad')).toBe(true);
    type('t*3&t>>4');
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*3&t>>4');
    expect(error()).toBe('');
    expect(input().classList.contains('bytebeat-bad')).toBe(false);
  });

  it('the examples list follows a typed example', () => {
    one(bb('t'));
    type('t*(42&t>>10)');
    expect(examples().selectedIndex).toBe(2);
    type('t*(42&t>>1)');
    expect(examples().selectedIndex).toBe(0);
  });

  it('Escape puts back the formula from before the typing', () => {
    const { p } = one(bb('t>>2'));
    type('t*3');
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t>>2');
  });

  it('leaving the field still applies a broken formula (V1.5: the slot goes silent)', () => {
    const { p } = one(bb('t'));
    type('t*');
    input().dispatchEvent(new Event('blur'));
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*');
  });
});

describe('bytebeat formula editor · mouse wheel', () => {
  const wheel = (dy: number): boolean =>
    examples().dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));

  it('the wheel over the examples steps to the next / previous example and applies it', () => {
    const { p } = one(bb('t*(t>>5|t>>8)')); // example 1
    expect(wheel(100)).toBe(false); // consumed: the page doesn't scroll
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*(42&t>>10)'); // example 2
  });

  it('from a custom formula the wheel goes to example 1; it never lands on the "examples…" prompt', () => {
    const { p } = one(bb('t>>2'));
    wheel(100);
    expect(p.instruments[0]!.slots[0]!.formula).toBe('t*(t>>5|t>>8)');
    const { p: q } = one(bb('t*(t>>5|t>>8)'));
    wheel(-100); // up from example 1: nothing above but the prompt
    expect(q.instruments[0]!.slots[0]!.formula).toBe('t*(t>>5|t>>8)');
  });
});

describe('Sample Mixer row (read-only pattern)', () => {
  it('shows the pattern number, its length and the instruments it plays; no editable control', () => {
    const p = emptyPatch();
    p.patterns[3]!.speed = 2;
    p.patterns[3]!.rows[0]![0] = { note: 25, instrument: 1, volume: 64 };
    p.patterns[3]!.rows[4]![2] = { note: 13, instrument: 12, volume: 64 };
    one({ ...emptySlot(), fn: 25, outVar: 1, gainVal: 19 }, 12, p);
    const info = root.querySelector('.mixer-pattern') as HTMLElement;
    expect(info.textContent).toContain('03');
    expect(info.textContent).toContain(`${patternLength(2)} samples`);
    expect(info.textContent).toContain('01 0C');
    expect(root.querySelector('.col-params input, .col-params select')).toBeNull();
  });

  it('a mixer naming a later instrument shows V1.5\'s error under the slot', () => {
    const p = emptyPatch();
    p.patterns[0]!.rows[0]![0] = { note: 25, instrument: 5, volume: 64 };
    one({ ...emptySlot(), fn: 25, outVar: 1, gainVal: 0 }, 2, p);
    expect((root.querySelector('.slot-error') as HTMLElement).textContent)
      .toBe('Pattern 00 uses instrument 05, which is rendered after this one. Use instruments 01-02.');
  });

  it('an empty pattern says so', () => {
    one({ ...emptySlot(), fn: 25, outVar: 1, gainVal: 7 }, 3);
    expect((root.querySelector('.mixer-pattern') as HTMLElement).textContent).toContain('The pattern is empty.');
  });
});
