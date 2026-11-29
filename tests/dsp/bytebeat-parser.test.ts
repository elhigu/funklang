// The bytebeat formula language (AmigaKlang V1.5 `Bytebeat.cs`): parser (with V1.5's
// constant folding), evaluator, error messages and `Compact` — checked by hand for
// the rules, and against the REAL V1.5 `Bytebeat` (RefRenderV15 bytebeat) for a
// large hand-written + generated corpus: same tree, same error text, same value for
// every t in 0..65535.
import { describe, it, expect } from 'vitest';
import {
  tryParseBytebeat, evalBytebeat, compileBytebeat, bytebeatSample, compactFormula, bytebeatTree,
  BYTEBEAT_EXAMPLES, BYTEBEAT_MAX_LENGTH,
} from '../../src/dsp/bytebeat';
import { refBytebeatV15, hasRefrenderV15 } from '../_helpers/refrender-v15';

const parse = (s: string) => {
  const r = tryParseBytebeat(s);
  if (!r.ok) throw new Error(r.error);
  return r.node;
};
const err = (s: string): string => {
  const r = tryParseBytebeat(s);
  return r.ok ? 'ok' : r.error;
};
const at = (s: string, t: number): number => evalBytebeat(parse(s), t);

describe('bytebeat language (V1.5 Bytebeat.cs)', () => {
  it('the six V1.5 examples parse; the first is the default formula', () => {
    expect(BYTEBEAT_EXAMPLES).toEqual([
      't*(t>>5|t>>8)', 't*(42&t>>10)', 't*((t>>12|t>>8)&63&t>>4)', '(t*5&t>>7)|(t*3&t>>10)',
      't*(t>>11&t>>8&123&t>>3)', '(t>>7|t|t>>6)*10+4*(t&t>>13|t>>6)',
    ]);
    for (const f of BYTEBEAT_EXAMPLES) expect(err(f)).toBe('ok');
    expect(bytebeatTree(parse('t*(t>>5|t>>8)'))).toBe('(Mul t (Or (Shr t #5) (Shr t #8)))');
  });

  it('unsigned 16-bit maths: wraps, x/0 = 0, x%0 = 0, shifts of 16 or more give 0', () => {
    expect(at('t*t', 300)).toBe((300 * 300) & 0xffff);
    expect(at('t-1', 0)).toBe(65535);
    expect(at('-t', 1)).toBe(65535);
    expect(at('~t', 0)).toBe(65535);
    expect(at('t/0', 1234)).toBe(0);
    expect(at('t%0', 1234)).toBe(0);
    expect(at('t<<16', 1)).toBe(0);
    expect(at('t>>16', 65535)).toBe(0);
    expect(at('t<<15', 1)).toBe(32768);
    expect(at('t<<64', 3)).toBe(3); // the shift count is masked with 0x3F first
    expect(at('t<<(t>>8)', 0x1003)).toBe(0); // shift by 16
  });

  it('C precedence, ?: is right-associative, comparisons give 0/1', () => {
    expect(bytebeatTree(parse('t+1*2'))).toBe('(Add t #2)');
    expect(bytebeatTree(parse('t<<1+1'))).toBe('(Shl t #2)');
    expect(bytebeatTree(parse('t&1==1'))).toBe('(And t #1)');
    expect(bytebeatTree(parse('t?1:t?2:3'))).toBe('(Cond t #1 (Cond t #2 #3))');
    expect(at('t>5', 6)).toBe(1);
    expect(at('t<=5', 6)).toBe(0);
    expect(at('t&&0', 9)).toBe(0);
    expect(at('t||0', 9)).toBe(1);
  });

  it('folds constant subtrees like V1.5 Make', () => {
    expect(bytebeatTree(parse('(3+4)*t'))).toBe('(Mul #7 t)');
    expect(bytebeatTree(parse('t*(1?2:3)'))).toBe('(Mul t #2)');
    expect(bytebeatTree(parse('-1'))).toBe('#65535');
    expect(bytebeatTree(parse('1?t:2'))).toBe('(Cond #1 t #2)');
  });

  it('numbers: decimal and hex up to 65535', () => {
    expect(at('0x1F', 0)).toBe(31);
    expect(at('0XfF', 0)).toBe(255);
    expect(err('65536')).toBe("number '65536' too big (max. 65535) at 1");
    expect(err('t*0x10000')).toBe("number '0x10000' too big (max. 65535) at 3");
    expect(err('0x')).toBe("bad number '0x' at 1");
    expect(err('12ab')).toBe("bad number '12ab' at 1");
  });

  it("V1.5's error messages (1-based position)", () => {
    expect(err('')).toBe('empty formula');
    expect(err('  ')).toBe('empty formula');
    expect(err('t'.repeat(BYTEBEAT_MAX_LENGTH + 1))).toBe('longer than 120 characters');
    expect(err('t*')).toBe('formula incomplete at 3');
    expect(err('(t')).toBe("')' missing at 3");
    expect(err('(t t')).toBe("')' expected at 4");
    expect(err('t)')).toBe("unexpected ')' at 2");
    expect(err('x*t')).toBe("unknown name 'x' (only t) at 1");
    expect(err('t?1')).toBe("':' missing at 4");
    expect(err('t = 1')).toBe("unexpected '=' at 3");
  });

  it('Compact removes all whitespace (BuildScript writes it)', () => {
    expect(compactFormula('  t * ( t >> 5 | t >> 8 )\t')).toBe('t*(t>>5|t>>8)');
    expect(compactFormula('t +　1')).toBe('t+1');
  });

  it('sample = (short)((short)(((v & 0xFF) - 128) << 8) * gain >> 7)', () => {
    const n = parse('t');
    expect(bytebeatSample(n, 0, 128)).toBe(-32768);
    expect(bytebeatSample(n, 255, 128)).toBe(32512);
    expect(bytebeatSample(n, 0x1ff, 64)).toBe(16256);
    expect(bytebeatSample(n, 0, 255)).toBe(256); // -65280 wraps to a short
    expect(bytebeatSample(n, 128, 77)).toBe(0);
  });

  it('the compiled evaluator equals the tree walker', () => {
    for (const f of [...BYTEBEAT_EXAMPLES, 't/(t&7)', 't%(t>>8)', 't>2000?t*2:t/2', '!t*3', 't<<(t>>12)', 't&&t>>8|t||0']) {
      const n = parse(f);
      const c = compileBytebeat(n);
      for (let t = 0; t < 65536; t += 7) expect(c(t)).toBe(evalBytebeat(n, t));
    }
  });
});

// ── Against the real V1.5 parser ──

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BIN = ['*', '/', '%', '+', '-', '<<', '>>', '<', '<=', '>', '>=', '==', '!=', '&', '^', '|', '&&', '||'];
const UN = ['-', '~', '!', '+'];

function randomExpr(r: () => number, depth: number): string {
  const sp = (): string => (r() < 0.15 ? ' ' : '');
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const leaf = (): string => {
    const x = r();
    if (x < 0.45) return 't';
    if (x < 0.75) return String(Math.floor(r() * (r() < 0.5 ? 20 : 70000)));
    return '0x' + Math.floor(r() * 0x11000).toString(16)[r() < 0.5 ? 'toUpperCase' : 'toLowerCase']();
  };
  if (depth <= 0 || r() < 0.25) return leaf();
  const x = r();
  if (x < 0.6) return `${randomExpr(r, depth - 1)}${sp()}${pick(BIN)}${sp()}${randomExpr(r, depth - 1)}`;
  if (x < 0.75) return `(${randomExpr(r, depth - 1)})`;
  if (x < 0.85) return `${pick(UN)}${randomExpr(r, depth - 1)}`;
  return `${randomExpr(r, depth - 1)}${sp()}?${sp()}${randomExpr(r, depth - 1)}${sp()}:${sp()}${randomExpr(r, depth - 1)}`;
}

/** Token soup: mostly-invalid strings that still exercise the tokenizer and every error path. */
function randomSoup(r: () => number): string {
  const toks = ['t', 'tt', 'x', '1', '0x', '0xG', '12ab', '(', ')', '?', ':', ' ', '\t', '=', ';', '#', '$', ',',
    ...BIN, ...UN, '<<=', '!==', 'ä', ' ', '٣', '0x1F', '65535', '65536', '99999999999'];
  let s = '';
  const n = 1 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) s += toks[Math.floor(r() * toks.length)];
  return s;
}

const HAND = [
  ...BYTEBEAT_EXAMPLES,
  '', ' ', '\t', ' ', '﻿', 't', 'T', '(t)', '((t))', 't*', '*t', '(t', 't)', '()', 't t', 't < < 2', 't<<=2',
  't?1', 't?1:', '?', ':', 't?:1', 't ? 1 : 2', 't?t?1:2:3', '1?2?3:4:5', 'x', 'tx', 't1', '1t', 'ä', 'äöü*t', 't*ä',
  '0x', '0X', '0x0', '0x10000', '0xFFFF', '0xffff', '0xFFFFFFFF', '0x80000000', '0x7FFFFFFF', '0xFFFF0001',
  '0x000000001', '0x00000000001', '0x100000000', '0xG1', '0x1G', '00x1', '0', '00000000000000000001', '65535', '65536',
  '2147483647', '2147483648', '99999999999', '٣', '٣*t', 't=1', 't==1', 't!=1', 't!1', '!=t', '!t', '!!t', '--t',
  '- -t', '-+-t', '~~t', '+t', 't+', 't;1', 't,1', 't#1', 't$1', 't'.repeat(120), 't'.repeat(121),
  ' '.repeat(10) + 't' + ' '.repeat(10), '\tt\n', 't\r\n*2', 't　* 2', 't\u0085*2', '(t*5&t>>7)|(t*3&t>>10)',
  't/0', 't%0', '0/0', '5/0+t', 't<<16', 't>>16', 't<<17', 't>>40', 't<<63', 't<<64', 't<<65', 't>>(t&63)',
  '(3+4)*t', '-1', '1?t:2', '0?t:2', 't*(1?2:3)', '!0', '!5', '~0', '1&&2', '0||0', '1<2', '2<=1', '3==3', '3!=3',
];

const generated = (): string[] => {
  const r = rng(0x5eed);
  const out: string[] = [];
  for (let i = 0; i < 300; i++) out.push(randomExpr(r, 1 + Math.floor(r() * 5)));
  for (let i = 0; i < 300; i++) out.push(randomSoup(r));
  return out;
};

describe.skipIf(!hasRefrenderV15())('bytebeat language matches the real V1.5 Bytebeat', () => {
  const corpus = [...HAND, ...generated()];
  const ref = refBytebeatV15(corpus);

  it(`${corpus.length} formulas: same tree / error, same Compact, same Eval for every t`, () => {
    const problems: string[] = [];
    corpus.forEach((f, k) => {
      const want = ref[k]!;
      const r = tryParseBytebeat(f);
      const got = r.ok ? bytebeatTree(r.node) : r.error;
      if (r.ok !== want.ok || got !== want.text) {
        problems.push(`${JSON.stringify(f)}: got ${r.ok ? 'ok' : 'error'} ${JSON.stringify(got)}, V1.5 ${want.ok ? 'ok' : 'error'} ${JSON.stringify(want.text)}`);
        return;
      }
      if (compactFormula(f) !== want.compact) problems.push(`${JSON.stringify(f)}: compact ${JSON.stringify(compactFormula(f))} want ${JSON.stringify(want.compact)}`);
      if (r.ok) {
        const c = compileBytebeat(r.node);
        for (let t = 0; t < 65536; t++) {
          const a = evalBytebeat(r.node, t);
          if (a !== want.evals![t] || c(t) !== a) { problems.push(`${JSON.stringify(f)}: t=${t} got ${a}/${c(t)} want ${want.evals![t]}`); break; }
        }
      }
    });
    expect(problems.slice(0, 20)).toEqual([]);
  });
});
