// AmigaKlang V1.5 takes enva attack and envd decay / sustain as plain numbers
// (Renderer cases 7/8, BuildScript) — the editor must not offer V1–V4 for them.
import { describe, it, expect } from 'vitest';
import { opByCode } from '../../src/schema/op-metadata';

describe('enva / envd parameters (V1.5)', () => {
  it.each([[7, 'val1Value'], [8, 'val1Value'], [8, 'val2Value']])('op %i %s is a constant without a variable selector', (code, field) => {
    const p = opByCode(code)!.params.find((x) => x.field === field)!;
    expect(p.type.kind).toBe('const-int');
    expect(p.selector).toBeUndefined();
  });
});
