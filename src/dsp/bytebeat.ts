// The bytebeat formula language — a port of AmigaKlang V1.5 `Bytebeat.cs`
// (AmigaKlang.Core; aklang2asm 1.23 carries the same file).
//
// An expression over t (the sample number as an unsigned 16-bit value) with C
// operators and C precedence:  ?:  ||  &&  |  ^  &  == !=  < <= > >=  << >>  + -
// * / %  and unary - ~ ! +.  Numbers are decimal or 0x hex, 0..65535. All maths is
// unsigned 16 bit (overflow wraps), x/0 = x%0 = 0, a shift by 16 or more (after
// masking the count with 0x3F) gives 0. A subtree whose operands are all constant
// is folded into a constant while parsing (V1.5 `Make`) — this matters for the
// generated asm, which walks the tree.
//
// Tokenizing mirrors .NET: `char.IsWhiteSpace`, `char.IsLetterOrDigit` (a run of
// letters/digits is one token), and `int.TryParse` for numbers (including its hex
// quirk: 8 hex digits wrap into a negative int whose low 16 bits are used).

export const BYTEBEAT_MAX_LENGTH = 120;

/** V1.5 `Bytebeat.Examples` (the first one is the default formula of a new bytebeat). */
export const BYTEBEAT_EXAMPLES: readonly string[] = [
  't*(t>>5|t>>8)',
  't*(42&t>>10)',
  't*((t>>12|t>>8)&63&t>>4)',
  '(t*5&t>>7)|(t*3&t>>10)',
  't*(t>>11&t>>8&123&t>>3)',
  '(t>>7|t|t>>6)*10+4*(t&t>>13|t>>6)',
];

export type BytebeatOp =
  | 'Const' | 'T' | 'Neg' | 'Not' | 'LogNot'
  | 'Mul' | 'Div' | 'Mod' | 'Add' | 'Sub' | 'Shl' | 'Shr'
  | 'Lt' | 'Le' | 'Gt' | 'Ge' | 'Eq' | 'Ne'
  | 'And' | 'Xor' | 'Or' | 'LogAnd' | 'LogOr' | 'Cond';

export interface BytebeatNode {
  op: BytebeatOp;
  /** Const only: 0..65535. */
  value: number;
  a?: BytebeatNode;
  b?: BytebeatNode;
  c?: BytebeatNode;
}

export type BytebeatParse = { ok: true; node: BytebeatNode } | { ok: false; error: string };

// ── .NET char classes (per UTF-16 code unit, like `char`) ──
const WS = new RegExp('[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]');
const isWhiteSpace = (c: string): boolean => WS.test(c);
const isLetterOrDigit = (c: string): boolean => /[\p{L}\p{Nd}]/u.test(c);
const isLetter = (c: string): boolean => /\p{L}/u.test(c);
const isDigit = (c: string): boolean => /\p{Nd}/u.test(c);

const TWO_CHAR = new Set(['<<', '>>', '<=', '>=', '==', '!=', '&&', '||']);

const LEVELS: readonly (readonly string[])[] = [
  ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%'],
];

const BINARY_OP: Record<string, BytebeatOp> = {
  '||': 'LogOr', '&&': 'LogAnd', '|': 'Or', '^': 'Xor', '&': 'And', '==': 'Eq', '!=': 'Ne',
  '<': 'Lt', '<=': 'Le', '>': 'Gt', '>=': 'Ge', '<<': 'Shl', '>>': 'Shr', '+': 'Add', '-': 'Sub',
  '*': 'Mul', '/': 'Div', '%': 'Mod',
};

class ParseError extends Error {}

/** .NET `int.TryParse(s, NumberStyles.None)`: ASCII digits only, no sign, int32 range. */
function parseDecimal(s: string): number | null {
  if (!/^[0-9]+$/.test(s)) return null;
  const v = Number(s.replace(/^0+(?=.)/, ''));
  return v <= 2147483647 ? v : null;
}

/** .NET `int.TryParse(s, NumberStyles.AllowHexSpecifier)`: up to 8 significant hex
 *  digits (leading zeros free), reinterpreted as a signed int32. */
function parseHex(s: string): number | null {
  if (!/^[0-9a-fA-F]+$/.test(s)) return null;
  const sig = s.replace(/^0+/, '');
  if (sig.length > 8) return null;
  return sig.length === 0 ? 0 : parseInt(sig, 16) | 0;
}

class Parser {
  private pos = 0;
  constructor(private readonly s: string) {}

  fail(message: string): ParseError {
    return new ParseError(`${message} at ${this.start() + 1}`);
  }

  private start(): number {
    let i = this.pos;
    while (i < this.s.length && isWhiteSpace(this.s[i]!)) i++;
    return i;
  }

  peek(): string {
    const num = this.start();
    if (num >= this.s.length) return '';
    const c = this.s[num]!;
    if (isLetterOrDigit(c)) {
      let i = num;
      while (i < this.s.length && isLetterOrDigit(this.s[i]!)) i++;
      return this.s.substring(num, i);
    }
    if (num + 1 < this.s.length) {
      const two = this.s.substring(num, num + 2);
      if (TWO_CHAR.has(two)) return two;
    }
    return c;
  }

  private accept(token: string): boolean {
    if (this.peek() !== token) return false;
    this.pos = this.start() + token.length;
    return true;
  }

  private expect(token: string): void {
    if (!this.accept(token)) throw this.fail(this.peek() === '' ? `'${token}' missing` : `'${token}' expected`);
  }

  conditional(): BytebeatNode {
    const node = this.binary(0);
    if (!this.accept('?')) return node;
    const b = this.conditional();
    this.expect(':');
    return make('Cond', node, b, this.conditional());
  }

  private binary(level: number): BytebeatNode {
    if (level === LEVELS.length) return this.unary();
    let node = this.binary(level + 1);
    for (;;) {
      const text = this.peek();
      if (!LEVELS[level]!.includes(text)) break;
      this.accept(text);
      node = make(BINARY_OP[text]!, node, this.binary(level + 1));
    }
    return node;
  }

  private unary(): BytebeatNode {
    if (this.accept('-')) return make('Neg', this.unary());
    if (this.accept('~')) return make('Not', this.unary());
    if (this.accept('!')) return make('LogNot', this.unary());
    if (this.accept('+')) return this.unary();
    return this.primary();
  }

  private primary(): BytebeatNode {
    const text = this.peek();
    if (text === '') throw this.fail('formula incomplete');
    if (this.accept('(')) {
      const result = this.conditional();
      this.expect(')');
      return result;
    }
    if (text === 't') {
      this.accept(text);
      return { op: 'T', value: 0 };
    }
    if (isDigit(text[0]!)) {
      let value: number | null;
      if (text.substring(0, 2).toLowerCase() !== '0x') value = parseDecimal(text);
      else value = text.length > 2 ? parseHex(text.substring(2)) : null;
      if (value === null) throw this.fail(`bad number '${text}'`);
      if (value > 65535) throw this.fail(`number '${text}' too big (max. 65535)`);
      this.accept(text);
      return { op: 'Const', value: value & 0xffff };
    }
    throw this.fail(isLetter(text[0]!) ? `unknown name '${text}' (only t)` : `unexpected '${text}'`);
  }
}

/** V1.5 `Make`: build a node, folding it into a constant when every operand is one. */
function make(op: BytebeatOp, a: BytebeatNode, b?: BytebeatNode, c?: BytebeatNode): BytebeatNode {
  const node: BytebeatNode = { op, value: 0, a, ...(b ? { b } : {}), ...(c ? { c } : {}) };
  if (a.op === 'Const' && (!b || b.op === 'Const') && (!c || c.op === 'Const')) {
    return { op: 'Const', value: evalBytebeat(node, 0) };
  }
  return node;
}

/** V1.5 `Bytebeat.TryParse`. */
export function tryParseBytebeat(text: string | undefined | null): BytebeatParse {
  const s = text ?? '';
  if ([...s].every((ch) => ch.length === 1 && isWhiteSpace(ch))) return { ok: false, error: 'empty formula' };
  if (s.length > BYTEBEAT_MAX_LENGTH) return { ok: false, error: `longer than ${BYTEBEAT_MAX_LENGTH} characters` };
  const parser = new Parser(s);
  try {
    const node = parser.conditional();
    if (parser.peek() !== '') throw parser.fail(`unexpected '${parser.peek()}'`);
    return { ok: true, node };
  } catch (e) {
    if (e instanceof ParseError) return { ok: false, error: e.message };
    throw e;
  }
}

/** The parse error of a formula, or null when it parses. */
export function bytebeatError(text: string | undefined | null): string | null {
  const r = tryParseBytebeat(text);
  return r.ok ? null : r.error;
}

/** V1.5 `Bytebeat.Unary`. */
export function bytebeatUnary(op: BytebeatOp, a: number): number {
  switch (op) {
    case 'Neg': return -a & 0xffff;
    case 'Not': return ~a & 0xffff;
    default: return a === 0 ? 1 : 0;
  }
}

/** V1.5 `Bytebeat.Binary` (operands and result are 0..65535). */
export function bytebeatBinary(op: BytebeatOp, a: number, b: number): number {
  switch (op) {
    case 'Mul': return (a * b) & 0xffff;
    case 'Div': return b !== 0 ? Math.floor(a / b) : 0;
    case 'Mod': return b !== 0 ? a % b : 0;
    case 'Add': return (a + b) & 0xffff;
    case 'Sub': return (a - b) & 0xffff;
    case 'Shl': return (b & 0x3f) < 16 ? (a << (b & 0x3f)) & 0xffff : 0;
    case 'Shr': return (b & 0x3f) < 16 ? a >> (b & 0x3f) : 0;
    case 'Lt': return a < b ? 1 : 0;
    case 'Le': return a <= b ? 1 : 0;
    case 'Gt': return a > b ? 1 : 0;
    case 'Ge': return a >= b ? 1 : 0;
    case 'Eq': return a === b ? 1 : 0;
    case 'Ne': return a !== b ? 1 : 0;
    case 'And': return a & b;
    case 'Xor': return a ^ b;
    case 'Or': return a | b;
    case 'LogAnd': return a !== 0 && b !== 0 ? 1 : 0;
    default: return a !== 0 || b !== 0 ? 1 : 0;
  }
}

/** V1.5 `Bytebeat.Eval` (t is taken as an unsigned 16-bit value). */
export function evalBytebeat(n: BytebeatNode, t: number): number {
  switch (n.op) {
    case 'Const': return n.value;
    case 'T': return t & 0xffff;
    case 'Neg': case 'Not': case 'LogNot': return bytebeatUnary(n.op, evalBytebeat(n.a!, t));
    case 'Cond': return evalBytebeat(n.a!, t) === 0 ? evalBytebeat(n.c!, t) : evalBytebeat(n.b!, t);
    default: return bytebeatBinary(n.op, evalBytebeat(n.a!, t), evalBytebeat(n.b!, t));
  }
}

/** The tree as a closure (same results as `evalBytebeat`, faster per sample). */
export function compileBytebeat(n: BytebeatNode): (t: number) => number {
  switch (n.op) {
    case 'Const': { const v = n.value; return () => v; }
    case 'T': return (t) => t & 0xffff;
    case 'Neg': case 'Not': case 'LogNot': {
      const op = n.op; const a = compileBytebeat(n.a!);
      return (t) => bytebeatUnary(op, a(t));
    }
    case 'Cond': {
      const a = compileBytebeat(n.a!), b = compileBytebeat(n.b!), c = compileBytebeat(n.c!);
      return (t) => (a(t) === 0 ? c(t) : b(t));
    }
    default: {
      const op = n.op; const a = compileBytebeat(n.a!), b = compileBytebeat(n.b!);
      return (t) => bytebeatBinary(op, a(t), b(t));
    }
  }
}

/** V1.5 `Bytebeat.Sample`: `(short)((short)(((v & 0xFF) - 128) << 8) * gain >> 7)`, gain a byte. */
export function bytebeatSampleOf(v: number, gain: number): number {
  const s = (((v & 0xff) - 128) << 8) << 16 >> 16;
  return ((s * (gain & 0xff)) >> 7) << 16 >> 16;
}

export function bytebeatSample(n: BytebeatNode, t: number, gain: number): number {
  return bytebeatSampleOf(evalBytebeat(n, t), gain);
}

/** V1.5 `Bytebeat.Compact`: the formula without whitespace (what BuildScript writes). */
export function compactFormula(text: string | undefined | null): string {
  let out = '';
  for (const ch of text ?? '') if (!(ch.length === 1 && isWhiteSpace(ch))) out += ch;
  return out;
}

/** The tree in prefix form, e.g. `(Mul t (Or (Shr t #5) (Shr t #8)))` (for tests / the oracle). */
export function bytebeatTree(n: BytebeatNode): string {
  if (n.op === 'Const') return `#${n.value}`;
  if (n.op === 'T') return 't';
  return `(${[n.op, ...[n.a, n.b, n.c].filter((x): x is BytebeatNode => !!x).map(bytebeatTree)].join(' ')})`;
}
