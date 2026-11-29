// emitArmGenerate(patch) — TypeScript port of aklang2asm 1.23's `-arm` generator
// (ArmGenerator.cs: Dan/Lemon's port of kieran/Bitshifters' akp2arc.py, ArchieKlang).
// ARM code for the Acorn Archimedes, 8-bit samples (V1.5 "Export ASM Source
// (Archimedes)", arcmusic.asm). ArmGenerator parses the dan-script itself, so this
// module is independent of the 68000 framework. Text only: funklang has no ARM assembler.
//
// C# semantics kept: `int?` values print as "" when null (`fmt`), `null != 0` is true,
// int arithmetic wraps (Math.imul where a product could overflow), and a script it cannot
// read throws `-arm: <what>: '<text>'` (ArmGenerator.Bad → aklang2asm writes no file).

import type { Patch } from '../../patch/types';
import { emitDanScript } from '../../codegen/emit-inst';
import { tryParseBytebeat, type BytebeatNode } from '../../dsp/bytebeat';

type N = number | null;

interface Instrument {
  name: string;
  length: number;
  repeatOffset: number;
  repeatLength: number;
  loop: boolean;
  commands: string[];
}

const DECAY_TABLE: readonly number[] = [
  32767, 32767, 32767, 16384, 10922, 8192, 6553, 4681, 3640, 2978,
  2520, 2048, 1724, 1489, 1310, 1129, 992, 885, 799, 712,
  642, 585, 537, 489, 448, 414, 385, 356, 330, 309,
  289, 270, 254, 239, 225, 212, 201, 190, 181, 171,
  163, 155, 148, 141, 134, 129, 123, 118, 113, 108,
  104, 100, 96, 93, 89, 86, 83, 80, 77, 75,
  72, 70, 68, 65, 63, 61, 60, 58, 56, 54,
  53, 51, 50, 49, 47, 46, 45, 44, 43, 41,
  40, 39, 38, 38, 37, 36, 35, 34, 33, 33,
  32, 31, 30, 30, 29, 29, 28, 27, 27, 26,
  26, 25, 25, 24, 24, 23, 23, 22, 22, 22,
  21, 21, 20, 20, 20, 19, 19, 19, 18, 18,
  18, 17, 17, 17, 17, 16, 16, 16,
];

/** C# string interpolation of an `int?`: null prints nothing. */
const fmt = (v: N): string => (v === null ? '' : String(v));
/** `int? - int`: null stays null. */
const dec = (v: N): N => (v === null ? null : v - 1);
/** Lowercase hex of the value as a uint (C# `{(uint)v:x}`). */
const hex = (v: number): string => (v >>> 0).toString(16);

const bad = (what: string, text: string): Error => new Error(`-arm: ${what}: '${text}'`);

/** ArmGenerator.Int: int.Parse(s.Trim().TrimStart('+')). */
function int(s: string): number {
  const t = s.trim().replace(/^\++/, '');
  if (!/^\s*[-+]?\d+\s*$/.test(t)) throw new Error(`-arm: Input string was not in a correct format: '${s}'`);
  const v = Number.parseInt(t, 10);
  if (v > 2147483647 || v < -2147483648) throw new Error(`-arm: Value was either too large or too small for an Int32: '${s}'`);
  return v;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** ArmGenerator.Parse: a Python-format-like pattern (`{:d}`, `{:S}`, `{}`) matched against
 *  the whole text (ignore case, singleline); the groups, or null. */
function parse(format: string, text: string): string[] | null {
  let re = '^';
  for (const piece of format.split(/(\{[^}]*\})/)) {
    if (piece.length === 0) continue;
    if (piece[0] === '{') {
      const spec = piece.includes(':') ? piece.substring(piece.indexOf(':') + 1).replace(/\}+$/, '') : '';
      re += spec === 'd' ? '([-+ ]?\\d+)' : spec === 'S' ? '(\\S+)' : '(.+?)';
    } else {
      re += escapeRe(piece);
    }
  }
  re += '$';
  const m = new RegExp(re, 'is').exec(text);
  return m ? m.slice(1).map((g) => g ?? '') : null;
}

const V = (s: string): N => { const a = parse('v{:d}', s); return a ? int(a[0]!) : null; };
const C = (s: string): N => { const a = parse('{:d}', s); return a ? int(a[0]!) : null; };

/** ArmGenerator.Rotated: an ARM immediate (8 bits rotated by an even amount). */
function rotated(v: number): boolean {
  v >>>= 0;
  for (let i = 0; i < 32; i += 2) {
    if ((((v << i) | (v >>> (32 - i))) >>> 0) <= 255) return true;
  }
  return false;
}

/** ArmGenerator.ShiftOf: log2 of a power of two (-1 for 0). */
function shiftOf(value: number): number {
  if (value < 0) throw new Error('-arm: negative power of two'); // C# would loop forever
  let n = -1;
  while (value !== 0) { value >>= 1; n++; }
  return n;
}

const decay = (s: string): number => {
  const i = int(s);
  if (i < 0 || i >= DECAY_TABLE.length) throw new Error('-arm: Index was outside the bounds of the array.');
  return DECAY_TABLE[i]!;
};

class ArmGenerator {
  private out = '';
  private readonly instruments: Instrument[] = [];
  private extSampleLens: number[] = [];
  private extAdpcm: boolean[] = [];
  private extDeltaLen = 0;
  private totalSmpLen = 0;
  private totalExtSmpLen = 0;
  private usedAdpcm = false;
  private usedDivide = false;
  private labelNr = 0;
  private instNr = 0;
  private instance = 0;
  private dvalue = 0;
  private buffers = 0;
  private maxInstances = 0;
  private maxDvalues = 0;
  private maxBuffers = 0;
  private readonly adsrValues: number[][] = [];

  constructor(private readonly source: string) {}

  private get usedAdpcmSlots(): boolean { return this.extAdpcm.some((a) => a); }

  generate(script: string): string {
    this.parseScript(script);
    this.writeHeader();
    this.writeInstruments();
    this.writeVars();
    return this.out;
  }

  private W(line: string): void { this.out += line + '\n'; }

  private parseScript(script: string): void {
    const list = script.split('$');
    const text = list.shift()!.replace(/\r/g, '').replace(/\n/g, '');
    const lens = text.split(',').map((x) => x.trim());
    if (lens.length < 8 || lens.length > 12) throw bad('8 to 12 external sample lengths expected', text);
    this.extSampleLens = new Array<number>(lens.length).fill(0);
    this.extAdpcm = new Array<boolean>(lens.length).fill(false);
    for (let k = 0; k < lens.length; k++) {
      const flag = lens[k]!.endsWith('a');
      const s = flag ? lens[k]!.substring(0, lens[k]!.length - 1) : lens[k]!;
      if (C(s) === null) throw bad('external sample length', lens[k]!);
      this.extSampleLens[k] = int(s);
      this.extAdpcm[k] = flag && this.extSampleLens[k]! > 0;
      if (this.extAdpcm[k]) {
        this.totalExtSmpLen += Math.trunc((this.extSampleLens[k]! + 1) / 2);
        continue;
      }
      this.extDeltaLen += this.extSampleLens[k]!;
      this.totalExtSmpLen += this.extSampleLens[k]!;
    }
    for (const item of list) {
      if (this.instruments.length >= 32) break;
      const text2 = item.replace(/\r/g, '').replace(/\n/g, '');
      const hash = text2.indexOf('#');
      const text3 = hash < 0 ? text2 : text2.substring(0, hash);
      const comma = text3.indexOf(',');
      if (comma < 0) break;
      const h = parse('{:d}, {:d}, {:d}, {:S}', text3.substring(comma + 1).trim());
      if (h === null) break;
      const skip = Math.min(1, comma);
      const ins: Instrument = {
        name: text3.substring(skip, comma),
        length: int(h[0]!),
        repeatOffset: int(h[1]!),
        repeatLength: int(h[2]!),
        loop: h[3] === 'Y',
        commands: [],
      };
      if (hash >= 0) {
        for (const c of text2.substring(hash + 1).split(';')) if (c.trim().length > 0) ins.commands.push(c.trim());
      }
      this.instruments.push(ins);
      this.totalSmpLen += ins.length;
    }
  }

  private signExtend(reg: number): void {
    this.W(`\tmov r${reg}, r${reg}, asl #16`);
    this.W(`\tmov r${reg}, r${reg}, asr #16\t; Sign extend word to long.`);
  }

  private clamp(v: number): void {
    if (v > 4) this.W(`\t; r${v - 1} = clamp(r${v - 1})`);
    else this.W(`\t; v${v} = clamp(v${v})`);
    this.W(`\tcmp r${v - 1}, r11\t\t; #32767`);
    this.W(`\tmovgt r${v - 1}, r11\t; #32767`);
    this.W(`\tcmn r${v - 1}, r11\t\t; #-32768`);
    this.W(`\tmvnlt r${v - 1}, r11\t; #-32768`);
  }

  private const(reg: number, value: number, comment: string): void {
    const arg = '\t; ' + comment;
    if (rotated(value)) { this.W(`\tmov r${reg}, #0x${hex(value)}${arg}`); return; }
    if (rotated(~value)) { this.W(`\tmvn r${reg}, #0x${hex(~value)}${arg}`); return; }
    let first = true;
    for (let i = 0; i < 32; i += 8) {
      const part = (value & (255 << i)) >>> 0;
      if (part !== 0) {
        this.W(first ? `\tmov r${reg}, #0x${hex(part)}${arg}` : `\torr r${reg}, r${reg}, #0x${hex(part)}`);
        first = false;
      }
    }
  }

  private volVar(dst: number, src: number, gainV: N, gainC: N): void {
    if (gainV !== null) {
      // (C# also prints "Warning: Volume gain var using src var!" to the console here.)
      if (dst > 4) this.W(`\t; r${dst - 1} = vol(r${src - 1}, v${gainV})`);
      else this.W(`\t; v${dst} = vol(v${src}, v${gainV})`);
      this.W(`\tand r14, r${gainV - 1}, #0xff`);
      this.W(`\tmul r${dst - 1}, r14, r${src - 1}`);
      this.W(`\tmov r${dst - 1}, r${dst - 1}, asr #7`);
      this.signExtend(dst - 1);
      return;
    }
    if (dst > 4) this.W(`\t; r${dst - 1} = vol(r${src - 1}, ${fmt(gainC)})`);
    else this.W(`\t; v${dst} = vol(v${src}, ${fmt(gainC)})`);
    if (gainC === null) throw new Error('-arm: Nullable object must have a value.');
    const value = gainC;
    if ((value & (value - 1)) === 0) {
      const n = shiftOf(value) - 7;
      if (n === 0) {
        if (src === dst) this.W(`\t; NOOP -- val<<${n + 7}>>7`);
        else this.W(`\tmov r${dst - 1}, r${src - 1}\t; NOOP -- val<<${n + 7}>>7`);
      } else if (n < 0) {
        this.W(`\tmov r${dst - 1}, r${src - 1}, asr #${-n}\t; val<<${n + 7}>>7`);
      } else {
        this.W(`\tmov r${dst - 1}, r${src - 1}, asl #${n}\t; val<<${n + 7}>>7`);
      }
    } else {
      this.W(`\tmov r14, #${gainC}`);
      this.W(`\tmul r${dst - 1}, r14, r${src - 1}`);
      this.W(`\tmov r${dst - 1}, r${dst - 1}, asr #7`);
      this.signExtend(dst - 1);
    }
  }

  private vol(v: number, gainV: N, gainC: N): void { this.volVar(v, v, gainV, gainC); }

  private funcAdd(v: number, args: string): void {
    const a = parse('v{:d}, v{:d}', args);
    const b = parse('v{:d}, {:d}', args);
    if (a !== null) {
      this.signExtend(int(a[0]!) - 1);
      this.signExtend(int(a[1]!) - 1);
      this.W(`\tadd r${v - 1}, r${int(a[0]!) - 1}, r${int(a[1]!) - 1}`);
    } else {
      if (b === null) throw bad('add', args);
      this.signExtend(int(b[0]!) - 1);
      if (int(b[1]!) < 0) this.W(`\tmvn r14, #${-int(b[1]!) - 1}`);
      else this.W(`\tmov r14, #${int(b[1]!)}`);
      this.W(`\tadd r${v - 1}, r${int(b[0]!) - 1}, r14`);
    }
    this.clamp(v);
  }

  private funcVol(v: number, args: string): void {
    const a = parse('v{:d}, {:S}', args);
    if (a === null) throw bad('vol', args);
    this.volVar(v, int(a[0]!), V(a[1]!), C(a[1]!));
  }

  private funcMul(v: number, args: string): void {
    const a = parse('v{:d}, v{:d}', args);
    const b = parse('v{:d}, {:d}', args);
    if (a !== null) {
      const x = int(a[0]!), y = int(a[1]!);
      if (x === y) {
        this.W(`\tmov r14, r${y - 1}`);
        this.W(`\tmul r${v - 1}, r14, r${x - 1}`);
      } else if (v === x) {
        this.W(`\tmul r${v - 1}, r${y - 1}, r${x - 1}`);
      } else {
        this.W(`\tmul r${v - 1}, r${x - 1}, r${y - 1}`);
      }
      this.W(`\tmov r${v - 1}, r${v - 1}, asr #15`);
      this.signExtend(v - 1);
      return;
    }
    if (b === null) throw bad('mul', args);
    const src = int(b[0]!), k = int(b[1]!);
    if ((k & (k - 1)) === 0) {
      const n = shiftOf(k) - 15;
      if (n === 0) this.W(`\t; NOOP -- val<<${n + 15}>>15`);
      else if (n < 0) this.W(`\tmov r${v - 1}, r${src - 1}, asr #${-n}\t; val<<${n + 15}>>15`);
      else this.W(`\tmov r${v - 1}, r${src - 1}, asl #${n}\t; val<<${n + 15}>>15`);
    } else {
      if (k < 0) this.W(`\tmvn r14, #${-k - 1}`);
      else this.W(`\tmov r14, #${k}`);
      this.W(`\tmul r${v - 1}, r14, r${src - 1}`);
      this.W(`\tmov r${v - 1}, r${v - 1}, asr #15`);
      this.signExtend(v - 1);
    }
  }

  private funcOscSaw(v: number, args: string): void {
    const o = parse('{:d}, {}, {}', args);
    if (o === null) throw bad('osc_saw', args);
    const fv = V(o[1]!), fc = C(o[1]!), gainV = V(o[2]!), gainC = C(o[2]!);
    this.W(`\tldr r4, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    if (fv !== null) this.W(`\tadd r4, r4, r${fv - 1}`);
    else this.W(`\tadd r4, r4, #${fmt(fc)}`);
    this.signExtend(4);
    this.W(`\tstr r4, [r10, #AK_OPINSTANCE+4*${this.instance}]\t`);
    this.volVar(v, 5, gainV, gainC);
    this.instance++;
  }

  private funcSh(v: number, args: string): void {
    const o = parse('{:d}, {}, {}', args);
    if (o === null) throw bad('sh', args);
    const iv = V(o[1]!), ic = C(o[1]!), fv = V(o[2]!), fc = C(o[2]!);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W('\tsubs r6, r6, #1');
    if (iv !== null) {
      this.W(`\tstrlt r${iv - 1}, [r10, #AK_OPINSTANCE+4*${this.instance + 1}]`);
    } else {
      this.W(`\tmovlt r14, #${fmt(ic)}`);
      this.W(`\tstrlt r14, [r10, #AK_OPINSTANCE+4*${this.instance + 1}]`);
    }
    if (fv !== null) {
      this.W(`\tmovlt r14, r${fv - 1}, asl #24`);
      this.W('\tmovlt r14, r14, asr #24');
      this.W('\tmovlt r4, r14');
      this.W('\tmullt r14, r4, r14');
      this.W('\tmovlt r6, r14, asr #2');
    } else {
      this.W(`\tmovlt r6, #${fmt(fc === null ? null : Math.imul(fc, fc) >> 2)}`);
    }
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W(`\tldr r${v - 1}, [r10, #AK_OPINSTANCE+4*${this.instance + 1}]`);
    this.instance += 2;
  }

  private funcOscSine(v: number, args: string): void {
    const o = parse('{:d}, {}, {}', args);
    if (o === null) throw bad('osc_sine', args);
    const fv = V(o[1]!), fc = C(o[1]!), gainV = V(o[2]!), gainC = C(o[2]!);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    if (fv !== null) this.W(`\tadd r6, r6, r${fv - 1}`);
    else this.W(`\tadd r6, r6, #${fmt(fc)}`);
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W('\tsub r6, r6, #16384');
    this.signExtend(6);
    this.W('\tmovs r4, r6');
    this.W('\trsblt r4, r4, #0');
    this.W('\tsub r4, r11, r4\t; #32767');
    this.W('\tmul r4, r6, r4');
    this.W('\tmov r4, r4, asr #16');
    this.W('\tmov r4, r4, asl #3');
    this.volVar(v, 5, gainV, gainC);
    this.instance++;
  }

  private funcOscTri(v: number, args: string): void {
    const o = parse('{:d}, {}, {}', args);
    if (o === null) throw bad('osc_tri', args);
    const fv = V(o[1]!), fc = C(o[1]!), gainV = V(o[2]!), gainC = C(o[2]!);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    if (fv !== null) this.W(`\tadd r6, r6, r${fv - 1}`);
    else this.W(`\tadd r6, r6, #${fmt(fc)}`);
    this.signExtend(6);
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W('\tcmp r6, #0');
    this.W('\tmvnmi r6, r6');
    this.W('\tsub r6, r6, #16384');
    this.W(`\tmov r${v - 1}, r6, asl #1`);
    this.vol(v, gainV, gainC);
    this.instance++;
  }

  private funcOscPulse(v: number, args: string): void {
    const o = parse('{:d}, {}, {}, {}', args);
    if (o === null) throw bad('osc_pulse', args);
    const fv = V(o[1]!), fc = C(o[1]!), gainV = V(o[2]!), gainC = C(o[2]!), wv = V(o[3]!), wc = C(o[3]!);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    if (fv !== null) this.W(`\tadds r6, r6, r${fv - 1}`);
    else this.W(`\tadds r6, r6, #${fmt(fc)}`);
    this.signExtend(6);
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    if (wv !== null) {
      this.W(`\tsub r4, r${wv - 1}, #63`);
      this.W('\tmov r4, r4, asl #9');
    } else {
      if (wc === null) throw new Error('-arm: Nullable object must have a value.');
      const n = (wc - 63) << 9;
      if (n < 0) this.W(`\tmvn r4, #${-n - 1}\t; (${wc}-63)<<9`);
      else this.W(`\tmov r4, #${n}\t; (${wc}-63)<<9`);
    }
    this.W('\tcmp r6, r4');
    this.W(`\tmvnlt r${v - 1}, r11\t; #-32768`);
    this.W(`\tmovge r${v - 1}, r11\t; #32767`);
    this.vol(v, gainV, gainC);
    this.instance++;
  }

  private funcOscNoise(v: number, args: string): void {
    const gainV = V(args), gainC = C(args);
    this.W('\tldr r4, [r10, #AK_NOISESEEDS+0]');
    this.W('\tldr r6, [r10, #AK_NOISESEEDS+4]');
    this.W('\teor r4, r4, r6');
    this.W('\tstr r4, [r10, #AK_NOISESEEDS+0]');
    this.W('\tldr r12, [r10, #AK_NOISESEEDS+8]');
    this.W('\tadd r12, r12, r6');
    this.W('\tstr r12, [r10, #AK_NOISESEEDS+8]');
    this.W('\tadd r6, r6, r4');
    this.W('\tstr r6, [r10, #AK_NOISESEEDS+4]');
    this.signExtend(12);
    this.volVar(v, 13, gainV, gainC);
  }

  private funcEnva(v: number, args: string): void {
    const a = parse('{:d}, {:d}, {:d}, {}', args);
    if (a === null) throw bad('enva', args);
    const gainV = V(a[3]!), gainC = C(a[3]!);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W(`\tmov r${v - 1}, r6, asr #8`);
    this.W(`\tmov r4, #${decay(a[1]!)}`);
    this.W('\tadd r6, r6, r4');
    this.W('\tcmp r6, r11, asl #8');
    this.W('\tmovgt r6, r11, asl #8');
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.vol(v, gainV, gainC);
    this.instance++;
  }

  private funcEnvd(v: number, args: string): void {
    const a = parse('{:d}, {:d}, {:d}, {}', args);
    if (a === null) throw bad('envd', args);
    const gainV = V(a[3]!), gainC = C(a[3]!);
    const sustain = int(a[2]!);
    this.W(`\tmov r4, #${decay(a[1]!)}`);
    this.W('\tmul r6, r7, r4');
    this.W('\tsubs r6, r11, r6, asr #8');
    if (sustain !== 0) {
      this.W(`\tcmp r6, #${sustain << 8}`);
      this.W(`\tmovle r6, #${sustain << 8}`);
    } else {
      this.W('\tmovle r6, #0');
    }
    this.W(`\tmov r${v - 1}, r6`);
    this.vol(v, gainV, gainC);
  }

  private funcClone(v: number, args: string): void {
    const a = parse('{},{:d}, {:d}, {}', args) ?? parse('{},{:d}, {:d}', args);
    if (a === null) throw bad('clone', args);
    // (C# prints 'WARNING: Expected "smp"?' when a[0] is not smp.)
    const smp = int(a[1]!), off = int(a[2]!);
    if (a.length > 3 && a[3]!.trim() !== '0') {
      this.cloneTranspose(v, smp, off, a[3]!.trim(), false);
      return;
    }
    if (off !== 0) this.W(`\tadd r${v - 1}, r7, #${off}`);
    else this.W(`\tmov r${v - 1}, r7`);
    this.W(`\tldr r6, [r10, #AK_SMPADDR+4*${smp}]`);
    this.W(`\tldr r4, [r10, #AK_SMPLEN+4*${smp}]`);
    this.W(`\tcmp r${v - 1}, r4`);
    this.W(`\tmovge r${v - 1}, #0`);
    this.W(`\tldrltb r${v - 1}, [r6, r${v - 1}]`);
    this.W(`\tmov r${v - 1}, r${v - 1}, asl #24`);
    this.W(`\tmov r${v - 1}, r${v - 1}, asr #16`);
  }

  private cloneTranspose(v: number, sample: number, offset: number, transpose: string, reverse: boolean): void {
    const tv = V(transpose), tc = C(transpose);
    if (tv === null && tc === null) throw bad('clone: transpose', transpose);
    const r = v - 1;
    if (tv !== null) {
      this.W(`\tmov r5, r${tv - 1}, asl #16`);
      this.W('\tmovs r5, r5, asr #16');
      this.W('\taddpl r5, r5, r5\t; 2 * t for t >= 0');
      this.W('\tadd r5, r5, #65536\t; step');
    } else {
      this.const(5, (65536 + (tc! < 0 ? tc! : 2 * tc!)) | 0, 'step');
    }
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]\t; position 16.16`);
    this.W(`\tmov r${r}, r6, lsr #16`);
    if (offset !== 0) this.W(`\tadd r${r}, r${r}, #${offset}`);
    this.W(`\tldr r4, [r10, #AK_SMPLEN+4*${sample}]`);
    this.W(`\tldr r12, [r10, #AK_SMPADDR+4*${sample}]`);
    this.W(`\tcmp r${r}, r4`);
    this.W(`\tmovge r${r}, #0`);
    this.W('\taddlt r6, r6, r5');
    this.W(`\tstrlt r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    if (reverse) {
      this.W(`\tsublt r${r}, r4, r${r}`);
      this.W(`\tsublt r${r}, r${r}, #1`);
    }
    this.W(`\tldrltb r${r}, [r12, r${r}]`);
    this.W(`\tmov r${r}, r${r}, asl #24`);
    this.W(`\tmov r${r}, r${r}, asr #16`);
    this.instance++;
  }

  private funcImportedSample(v: number, args: string): void {
    const o = parse('{},{:d}', args);
    if (o === null) throw bad('imported_sample', args);
    const n = int(o[1]!);
    if (n < this.extAdpcm.length && this.extAdpcm[n]) {
      this.importedAdpcm(v, n);
      return;
    }
    this.W(`\tmov r${v - 1}, r7`);
    this.W(`\tldr r6, [r10, #AK_EXTSMPADDR+4*${n}]`);
    this.W(`\tldr r4, [r10, #AK_EXTSMPLEN+4*${n}]`);
    this.W(`\tcmp r${v - 1}, r4`);
    this.W(`\tmovge r${v - 1}, #0`);
    this.W(`\tldrltb r${v - 1}, [r6, r${v - 1}]`);
    this.W(`\tmov r${v - 1}, r${v - 1}, asl #24`);
    this.W(`\tmov r${v - 1}, r${v - 1}, asr #16`);
  }

  private importedAdpcm(v: number, sample: number): void {
    this.usedAdpcm = true;
    const label = `AdpcmEnd_${this.instNr}_${this.labelNr++}`;
    this.W(`\tmov r${v - 1}, #0`);
    this.W(`\tldr r4, [r10, #AK_EXTSMPLEN+4*${sample}]`);
    this.W('\tcmp r7, r4');
    this.W('\tbge ' + label);
    this.W(`\tldr r6, [r10, #AK_EXTSMPADDR+4*${sample}]`);
    this.W(`\tadd r12, r10, #AK_OPINSTANCE+4*${this.instance}`);
    this.W('\tbl AK_AdpcmNext');
    this.W(`\tbic r${v - 1}, r4, #0xff`);
    this.W(label + ':');
    this.instance += 2;
  }

  private funcCloneReverse(v: number, args: string): void {
    const a = parse('{},{:d}, {:d}, {}', args) ?? parse('{},{:d}, {:d}', args);
    if (a === null) throw bad('clone_reverse', args);
    const smp = int(a[1]!), off = int(a[2]!);
    if (a.length > 3 && a[3]!.trim() !== '0') {
      this.cloneTranspose(v, smp, off, a[3]!.trim(), true);
      return;
    }
    if (off !== 0) this.W(`\tadds r${v - 1}, r7, #${off}`);
    else this.W(`\tmovs r${v - 1}, r7`);
    this.W(`\tldr r6, [r10, #AK_SMPADDR+4*${smp}]`);
    this.W(`\tldr r4, [r10, #AK_SMPLEN+4*${smp}]`);
    this.W(`\tcmp r${v - 1}, r4`);
    this.W(`\tmovge r${v - 1}, #0`);
    this.W(`\tsublt r${v - 1}, r4, r${v - 1}`);
    this.W(`\tsublt r${v - 1}, r${v - 1}, #1\t; BUG FIX: -1 from length to avoid reading beyond end of sample`);
    this.W(`\tldrltb r${v - 1}, [r6, r${v - 1}]`);
    this.W(`\tmov r${v - 1}, r${v - 1}, asl #24`);
    this.W(`\tmov r${v - 1}, r${v - 1}, asr #16`);
  }

  private funcCtrl(v: number, args: string): void {
    const n = V(args);
    if (n === null) throw bad('ctrl', args);
    this.W(`\tmov r${v - 1}, r${n - 1}, asr #9`);
    this.signExtend(v - 1);
    this.W(`\tadd r${v - 1}, r${v - 1}, #64`);
  }

  private funcDlyCyc(v: number, args: string): void {
    const o = parse('{:d}, {}, {}, {}', args);
    if (o === null) throw bad('dly_cyc', args);
    const input = V(o[1]!);
    if (input === null) throw bad('dly_cyc: a variable expected', args);
    const lv = V(o[2]!), lc = C(o[2]!), gainV = V(o[3]!), gainC = C(o[3]!);
    this.W(`\tmov r4, r${input - 1}`);
    this.vol(5, gainV, gainC);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W('\tstr r4, [r9, r6, lsl #2]');
    this.W('\tadd r6, r6, #1');
    if (lv !== null) {
      this.W(`\tcmp r6, r${lv - 1}`);
    } else {
      this.W(`\tmov r14, #${fmt(lc)}`);
      this.W('\tcmp r6, r14');
    }
    this.W('\tmovge r6, #0');
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.instance++;
    this.W(`\tldr r${v - 1}, [r9, r6, lsl #2]`);
    this.W('\tadd r9, r9, #2048*4\t; next temp buffer.');
    this.buffers++;
  }

  private funcReverb(v: number, args: string): void {
    const a = parse('{}, {}, {}', args);
    if (a === null) throw bad('reverb', args);
    const delays = [557, 593, 641, 677, 709, 743, 787, 809];
    for (let i = 0; i < 8; i++) {
      this.funcCmbFltN(13, `${16 + i}, ${a[0]}, ${delays[i]}, ${a[1]}, ${a[2]}`);
      if (i === 0) this.W('\tmov r5, r12');
      else if (i < 7) this.W('\tadd r5, r5, r12');
      else this.W(`\tadd r${v - 1}, r5, r12`);
    }
    this.clamp(v);
  }

  private funcCmbFltN(v: number, args: string): void {
    const o = parse('{:d}, {}, {}, {}, {}', args);
    if (o === null) throw bad('cmb_flt_n', args);
    const input = V(o[1]!);
    if (input === null) throw bad('cmb_flt_n: a variable expected', args);
    const lv = V(o[2]!), lc = C(o[2]!), gainV = V(o[3]!), gainC = C(o[3]!), gainV2 = V(o[4]!), gainC2 = C(o[4]!);
    this.W(`\tldr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.W('\tldr r4, [r9, r6, lsl #2]');
    this.vol(5, gainV, gainC);
    this.signExtend(input - 1);
    this.W(`\tadd r${v - 1}, r${input - 1}, r4`);
    this.clamp(v);
    this.W(`\tstr r${v - 1}, [r9, r6, lsl #2]`);
    this.W('\tadd r6, r6, #1');
    if (lv !== null) {
      this.W(`\tcmp r6, r${lv - 1}`);
    } else {
      this.W(`\tmov r14, #${fmt(lc)}`);
      this.W('\tcmp r6, r14');
    }
    this.W('\tmovge r6, #0');
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${this.instance}]`);
    this.instance++;
    this.vol(v, gainV2, gainC2);
    this.W('\tadd r9, r9, #2048*4\t; next temp buffer.');
    this.buffers++;
  }

  private funcSvFltN(v: number, args: string): void {
    const o = parse('{:d}, {}, {}, {}, {}', args);
    if (o === null) throw bad('sv_flt_n', args);
    const input = V(o[1]!);
    if (input === null) throw bad('sv_flt_n: a variable expected', args);
    const cv = V(o[2]!), cc = C(o[2]!), rv = V(o[3]!), rc = C(o[3]!), mode = C(o[4]!);
    if (mode === null) throw bad('sv_flt_n: mode', args);
    const inst = this.instance;
    this.W(`\tadd r14, r10, #AK_OPINSTANCE+4*(${inst}+AK_LPF)`);
    this.W('\tldmia r14, {r4-r6}');
    this.W('\tmov r14, r6, asr #7');
    if (cv !== null) {
      this.W(`\tmla r4, r${cv - 1}, r14, r4`);
    } else {
      this.W(`\tmov r12, #${fmt(cc)}`);
      this.W('\tmla r4, r14, r12, r4');
    }
    this.clamp(5);
    this.W(`\tstr r4, [r10, #AK_OPINSTANCE+4*(${inst}+AK_LPF)]`);
    if (rv !== null) {
      this.W(`\tmul r14, r${rv - 1}, r14`);
    } else {
      this.W(`\tmov r12, #${fmt(rc)}`);
      this.W('\tmul r14, r12, r14');
    }
    this.W(`\tmov r12, r${input - 1}`);
    this.W('\tsub r12, r12, r4');
    this.W('\tsub r5, r12, r14');
    this.clamp(6);
    this.W(`\tstr r5, [r10, #AK_OPINSTANCE+4*(${inst}+AK_HPF)]`);
    this.W('\tmov r14, r5, asr #7');
    if (cv !== null) {
      this.W(`\tmla r6, r${cv - 1}, r14, r6`);
    } else {
      this.W(`\tmov r12, #${fmt(cc)}`);
      this.W('\tmla r6, r12, r14, r6');
    }
    this.clamp(7);
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*(${inst}+AK_BPF)]`);
    if (mode === 0) this.W(`\tmov r${v - 1}, r4`);
    else if (mode === 1) this.W(`\tmov r${v - 1}, r5`);
    else if (mode === 2) this.W(`\tmov r${v - 1}, r6`);
    else if (mode === 3) {
      this.W(`\tadd r${v - 1}, r5, r6`);
      this.clamp(v);
    }
    this.instance += 3;
  }

  private chordNote(n1: number, n2: number, n3: number, note: number, mult: number, shift: number): void {
    let arg: string;
    if (n1 === note) arg = 'AK_CHORD1';
    else if (n2 === note) arg = 'AK_CHORD2';
    else if (n3 === note) arg = 'AK_CHORD3';
    else return;
    this.W(`\tldr r5, [r10, #AK_OPINSTANCE+4*(${this.instance}+${arg})]`);
    this.W(`\tcmp r12, r5, lsr #${8 + shift}`);
    this.W(`\tldrgtb r14, [r4, r5, lsr #${8 + shift}]`);
    this.W('\tmovle r14, #0');
    this.W(`\tadd r5, r5, #${mult << 8}`);
    this.W(`\tstr r5, [r10, #AK_OPINSTANCE+4*(${this.instance}+${arg})]`);
    this.W('\tmov r14, r14, asl #24');
    this.W('\tadd r6, r6, r14, asr #17');
  }

  private funcChordgen(v: number, args: string): void {
    const o = parse('{:d}, {:d}, {:d}, {:d}, {:d}, {}', args);
    if (o === null) throw bad('chordgen', args);
    const src = int(o[1]!), n1 = int(o[2]!), n2 = int(o[3]!), n3 = int(o[4]!);
    const sv = V(o[5]!), sc = C(o[5]!);
    this.W(`\tldr r4, [r10, #AK_SMPADDR+4*${src}]`);
    this.W(`\tldr r12, [r10, #AK_SMPLEN+4*${src}]`);
    this.W('\tcmp r7, r12');
    this.W('\tldrltb r6, [r4, r7]');
    this.W('\tmovge r6, #0');
    this.W('\tmov r6, r6, asl #24');
    this.W('\tmov r6, r6, asr #17');
    if (sv !== null) {
      this.W(`\tand r14, r${sv - 1}, #0xff`);
      this.W('\tadd r4, r4, r14');
      this.W('\tsub r12, r12, r14');
    } else if (sc !== 0) { // C#: a null int? is != 0
      this.W(`\tadd r4, r4, #${fmt(sc)}`);
      this.W(`\tsub r12, r12, #${fmt(sc)}`);
    }
    const mults = [271, 287, 304, 322, 342, 362, 383, 203, 215, 228, 483, 2];
    const shifts = [8, 8, 8, 8, 8, 8, 8, 7, 7, 7, 8, 0];
    for (let i = 1; i <= 12; i++) this.chordNote(n1, n2, n3, i, mults[i - 1]!, shifts[i - 1]!);
    this.W(`\tmov r${v - 1}, r6`);
    this.clamp(v);
    this.instance += 3;
  }

  private funcDistortion(v: number, args: string): void {
    const o = parse('{}, {}', args);
    if (o === null) throw bad('distortion', args);
    const input = V(o[0]!);
    if (input === null) throw bad('distortion: a variable expected', args);
    const gv = V(o[1]!), gc = C(o[1]!);
    if (gv !== null) {
      this.W(`\tmul r14, r${input - 1}, r${gv - 1}`);
    } else {
      this.W(`\tmov r14, #${fmt(gc)}`);
      this.W(`\tmul r14, r${input - 1}, r14`);
    }
    this.W('\tmov r14, r14, asr #5');
    this.clamp(15);
    this.W('\tmov r14, r14, asr #1');
    this.W('\tmovs r4, r14');
    this.W('\trsbmi r4, r4, #0\t; abs(val)');
    this.W('\tsub r4, r11, r4');
    this.W('\tmul r4, r14, r4');
    this.W('\tmov r4, r4, asr #16');
    this.W(`\tmov r${v - 1}, r4, asl #3`);
  }

  private funcOnepoleFlt(v: number, args: string): void {
    const o = parse('{:d}, {}, {}, {}', args);
    if (o === null) throw bad('onepole_flt', args);
    const input = V(o[1]!);
    if (input === null) throw bad('onepole_flt: a variable expected', args);
    const cv = V(o[2]!), cc = C(o[2]!), mode = C(o[3]!);
    if (mode === null) throw bad('onepole_flt: mode', args);
    this.W(`\tldr r4, [r10, #AK_OPINSTANCE+4*${this.instance}]\t; pole`);
    this.W('\tmov r6, r4, asr #7');
    this.W(`\tmov r14, r${input - 1}, asr #7`);
    if (cv !== null) {
      this.W(`\tmul r5, r${cv - 1}, r14`);
      this.W(`\tmul r6, r${cv - 1}, r6`);
    } else {
      this.W(`\tmov r12, #${fmt(cc)}`);
      this.W('\tmul r5, r12, r14');
      this.W('\tmul r6, r12, r6');
    }
    this.W('\tsub r4, r4, r6');
    this.W('\tadd r4, r4, r5');
    this.clamp(5);
    this.W(`\tstr r4, [r10, #AK_OPINSTANCE+4*${this.instance}]\t; pole`);
    if (mode === 0) {
      this.W(`\tmov r${v - 1}, r4`);
    } else if (mode === 1) {
      this.W(`\tsub r${v - 1}, r${input - 1}, r4`);
      this.clamp(v);
    } else {
      this.W(`\tmov r${v - 1}, #0`);
    }
    this.instance++;
  }

  private funcAdsr(v: number, args: string): void {
    const a = parse('{:d}, {:d}, {:d}, {:d}, {:d}, {:d}, {:d}', args);
    if (a === null) throw bad('adsr', args);
    this.adsrValues.push(a.map(int));
    const num = this.adsrValues.length - 1;
    const i = this.instance;
    const t = `${this.instNr}_${i}`;
    this.W(`\tldr r4, [r10, #AK_OPINSTANCE+4*${i}]\t; val`);
    this.W(`\tldrb r14, [r10, #AK_OPINSTANCE+4*${i + 1}]\t; mode`);
    this.W('\tcmp r14, #ADSR_Decay');
    this.W('\tbeq ADSR_D_' + t);
    this.W('\tcmp r14, #ADSR_Sustain');
    this.W('\tbeq ADSR_S_' + t);
    this.W('\tcmp r14, #ADSR_Release');
    this.W('\tbeq ADSR_R_' + t + '\n');
    this.W('ADSR_A_' + t + ':\t; Attack');
    this.W(`\tldr r5, [r10, #AK_ADSRVALUES+24*${num}+4*0]\t; attackAmount`);
    this.W('\tadd r4, r4, r5');
    this.W(`\tldr r6, [r10, #AK_ADSRVALUES+24*${num}+4*5]\t; peak`);
    this.W('\tcmp r4, r6');
    this.W('\tmovge r4, r6');
    this.W('\tmovge r14, #ADSR_Decay');
    this.W('\tb ADSR_End_' + t + '\n');
    this.W('ADSR_D_' + t + ':\t; Decay');
    this.W(`\tldr r5, [r10, #AK_ADSRVALUES+24*${num}+4*1]\t; decayAmount`);
    this.W('\tsub r4, r4, r5');
    this.W(`\tldr r6, [r10, #AK_ADSRVALUES+24*${num}+4*2]\t; sustainLevel`);
    this.W('\tcmp r4, r6');
    this.W('\tmovle r4, r6');
    this.W('\tmovle r14, #ADSR_Sustain');
    this.W('\tb ADSR_End_' + t + '\n');
    this.W('ADSR_S_' + t + ':\t; Sustain');
    this.W(`\tldr r5, [r10, #AK_OPINSTANCE+4*${i + 2}]\t; SustainCounter`);
    this.W('\tadd r5, r5, #1');
    this.W(`\tstr r5, [r10, #AK_OPINSTANCE+4*${i + 2}]\t; SustainCounter`);
    this.W(`\tldr r6, [r10, #AK_ADSRVALUES+24*${num}+4*3]\t; sustainLength`);
    this.W('\tcmp r5, r6');
    this.W('\tmovgt r14, #ADSR_Release');
    this.W('\tb ADSR_End_' + t + '\n');
    this.W('ADSR_R_' + t + ':\t; Release');
    this.W(`\tldr r5, [r10, #AK_ADSRVALUES+24*${num}+4*4]\t; releaseAmount`);
    this.W('\tsubs r4, r4, r5');
    this.W('\tmovle r4, #0\n');
    this.W('ADSR_End_' + t + ':');
    this.W(`\tstr r4, [r10, #AK_OPINSTANCE+4*${i}]\t; val`);
    this.W(`\tstrb r14, [r10, #AK_OPINSTANCE+4*${i + 1}]\t; mode`);
    this.W(`\tmov r${v - 1}, r4, asr #8`);
    this.instance += 3;
  }

  private funcSampleMixer(v: number, args: string): void {
    let a: number[];
    try {
      a = args.split(',').map(int);
    } catch {
      throw bad('samplemixer', args);
    }
    if (a.length < 3 || a.length !== 3 + a[2]! * 5) throw bad('samplemixer', args);
    const rowLength = a[1]!;
    const count = a[2]!;
    const base = this.instance;
    const t = `${this.instNr}_${this.labelNr++}`;
    const rows = new Map<number, number[][]>();
    const used = [false, false, false, false];
    for (let i = 0; i < count; i++) {
      const ev = a.slice(3 + i * 5, 3 + i * 5 + 5);
      if (ev[1]! < 0 || ev[1]! > 3) throw bad('samplemixer: track', args);
      if (!rows.has(ev[0]!)) rows.set(ev[0]!, []);
      rows.get(ev[0]!)!.push(ev);
      used[ev[1]!] = true;
    }
    this.W(`\tldr r4, [r10, #AK_OPINSTANCE+4*${base}]\t; row counter`);
    this.W('\tcmp r4, #0');
    this.W('\tbne MixNoRow_' + t);
    this.W(`\tldr r5, [r10, #AK_OPINSTANCE+4*${base + 1}]\t; row`);
    this.W('\tcmp r5, #16');
    this.W('\tbhs MixNoRow_' + t);
    this.W('\tadd r6, r5, #1');
    this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${base + 1}]`);
    this.const(4, rowLength, 'row length');
    for (const key of [...rows.keys()].sort((x, y) => x - y)) {
      this.W(`\tcmp r5, #${key}`);
      this.W(`\tbne MixRow${key}_${t}`);
      for (const ev of rows.get(key)!) {
        const at = base + 2 + ev[1]! * 5;
        if (ev[2]! < 0) {
          this.W('\tmov r6, #0');
          this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${at + 1}]\t; track ${ev[1]! + 1} falls silent`);
          continue;
        }
        this.W(`\tldr r6, [r10, #AK_SMPADDR+4*${ev[2]}]`);
        this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${at}]\t; track ${ev[1]! + 1}: address`);
        this.W(`\tldr r6, [r10, #AK_SMPLEN+4*${ev[2]}]`);
        this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${at + 1}]\t; length`);
        this.W('\tmov r6, #0');
        this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${at + 2}]\t; position`);
        this.const(6, ev[3]!, 'step');
        this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${at + 3}]`);
        this.W(`\tmov r6, #${ev[4]}`);
        this.W(`\tstr r6, [r10, #AK_OPINSTANCE+4*${at + 4}]\t; volume`);
      }
      this.W(`MixRow${key}_${t}:`);
    }
    this.W('MixNoRow_' + t + ':');
    this.W('\tsub r4, r4, #1');
    this.W(`\tstr r4, [r10, #AK_OPINSTANCE+4*${base}]`);
    this.W('\tmov r5, #0\t; sum');
    for (let j = 0; j < 4; j++) {
      if (!used[j]) continue;
      this.W(`\tadd r14, r10, #AK_OPINSTANCE+4*${base + 2 + j * 5}\t; track ${j + 1}`);
      this.W('\tldmia r14, {r4, r6, r12}\t; address, length, position');
      this.W('\tcmp r6, r12, lsr #16');
      this.W('\tldrhib r6, [r4, r12, lsr #16]');
      this.W('\tmovls r6, #0\t; behind the end of the source');
      this.W('\tldrhi r4, [r14, #12]\t; step');
      this.W('\taddhi r12, r12, r4');
      this.W('\tstrhi r12, [r14, #8]');
      this.W('\tmov r6, r6, asl #24');
      this.W('\tmov r6, r6, asr #24');
      this.W('\tldr r4, [r14, #16]\t; volume');
      this.W('\tmla r5, r6, r4, r5');
    }
    this.W(`\tmov r${v - 1}, r5, asl #2`);
    this.clamp(v);
    this.instance += 22;
  }

  private funcBytebeat(v: number, args: string): void {
    const comma = args.indexOf(',');
    if (comma < 0) throw bad('bytebeat', args);
    const gain = args.substring(0, comma).trim();
    const formula = args.substring(comma + 1);
    const parsed = tryParseBytebeat(formula);
    if (!parsed.ok) throw bad('bytebeat formula (' + parsed.error + ')', formula);
    if (V(gain) === null && C(gain) === null) throw bad('bytebeat: gain', gain);
    this.bytebeatExpr(parsed.node);
    this.W('\tmov r4, r4, asl #24');
    this.W('\teor r4, r4, #0x80000000');
    this.W('\tmov r4, r4, asr #16\t; the low byte, centred');
    this.volVar(v, 5, V(gain), C(gain));
  }

  private mask16(): void {
    this.W('\tmov r4, r4, lsl #16');
    this.W('\tmov r4, r4, lsr #16');
  }

  private compare(yes: string, no: string): void {
    this.W('\tcmp r5, r4');
    this.W('\tmov' + yes + ' r4, #1');
    this.W('\tmov' + no + ' r4, #0');
  }

  private bytebeatExpr(n: BytebeatNode): void {
    switch (n.op) {
      case 'Const':
        if (n.value <= 255) { this.W(`\tmov r4, #${n.value}`); return; }
        this.W(`\tmov r4, #0x${hex(n.value & 0xff00)}`);
        if ((n.value & 0xff) !== 0) this.W(`\torr r4, r4, #0x${hex(n.value & 0xff)}`);
        return;
      case 'T':
        this.W('\tmov r4, r7, lsl #16');
        this.W('\tmov r4, r4, lsr #16\t; t');
        return;
      case 'Neg':
        this.bytebeatExpr(n.a!);
        this.W('\trsb r4, r4, #0');
        this.mask16();
        return;
      case 'Not':
        this.bytebeatExpr(n.a!);
        this.W('\tmvn r4, r4');
        this.mask16();
        return;
      case 'LogNot':
        this.bytebeatExpr(n.a!);
        this.W('\tcmp r4, #0');
        this.W('\tmoveq r4, #1');
        this.W('\tmovne r4, #0');
        return;
      case 'Cond': {
        const t = `${this.instNr}_${this.labelNr++}`;
        this.bytebeatExpr(n.a!);
        this.W('\tcmp r4, #0');
        this.W('\tbeq BBElse_' + t);
        this.bytebeatExpr(n.b!);
        this.W('\tb BBEnd_' + t);
        this.W('BBElse_' + t + ':');
        this.bytebeatExpr(n.c!);
        this.W('BBEnd_' + t + ':');
        return;
      }
      default:
        break;
    }
    this.bytebeatExpr(n.a!);
    if (n.b!.op === 'Const' || n.b!.op === 'T') {
      this.W('\tmov r5, r4');
      this.bytebeatExpr(n.b!);
    } else {
      this.W('\tstr r4, [sp, #-4]!');
      this.bytebeatExpr(n.b!);
      this.W('\tldr r5, [sp], #4');
    }
    switch (n.op) {
      case 'Mul': this.W('\tmul r4, r5, r4'); this.mask16(); break;
      case 'Div': this.usedDivide = true; this.W('\tbl AK_Divide'); break;
      case 'Mod': this.usedDivide = true; this.W('\tbl AK_Divide'); this.W('\tmov r4, r5'); break;
      case 'Add': this.W('\tadd r4, r5, r4'); this.mask16(); break;
      case 'Sub': this.W('\tsub r4, r5, r4'); this.mask16(); break;
      case 'Shl': case 'Shr':
        this.W('\tand r4, r4, #63');
        this.W('\tcmp r4, #16');
        this.W(n.op === 'Shl' ? '\tmovlo r4, r5, lsl r4' : '\tmovlo r4, r5, lsr r4');
        this.W('\tmovhs r4, #0');
        if (n.op === 'Shl') this.mask16();
        break;
      case 'Lt': this.compare('lo', 'hs'); break;
      case 'Le': this.compare('ls', 'hi'); break;
      case 'Gt': this.compare('hi', 'ls'); break;
      case 'Ge': this.compare('hs', 'lo'); break;
      case 'Eq': this.compare('eq', 'ne'); break;
      case 'Ne': this.compare('ne', 'eq'); break;
      case 'And': this.W('\tand r4, r5, r4'); break;
      case 'Xor': this.W('\teor r4, r5, r4'); break;
      case 'Or': this.W('\torr r4, r5, r4'); break;
      case 'LogAnd':
        this.W('\tcmp r5, #0');
        this.W('\tcmpne r4, #0');
        this.W('\tmovne r4, #1');
        this.W('\tmoveq r4, #0');
        break;
      default:
        this.W('\torrs r4, r5, r4');
        this.W('\tmovne r4, #1');
        break;
    }
  }

  private dispatch(v: number, name: string, args: string): void {
    switch (name) {
      case 'add': this.funcAdd(v, args); break;
      case 'mul': this.funcMul(v, args); break;
      case 'osc_saw': this.funcOscSaw(v, args); break;
      case 'sh': this.funcSh(v, args); break;
      case 'osc_tri': this.funcOscTri(v, args); break;
      case 'enva': this.funcEnva(v, args); break;
      case 'envd': this.funcEnvd(v, args); break;
      case 'osc_sine': this.funcOscSine(v, args); break;
      case 'osc_pulse': this.funcOscPulse(v, args); break;
      case 'osc_noise': this.funcOscNoise(v, args); break;
      case 'clone': this.funcClone(v, args); break;
      case 'clone_reverse': this.funcCloneReverse(v, args); break;
      case 'ctrl': this.funcCtrl(v, args); break;
      case 'dly_cyc': this.funcDlyCyc(v, args); break;
      case 'cmb_flt_n': this.funcCmbFltN(v, args); break;
      case 'sv_flt_n': this.funcSvFltN(v, args); break;
      case 'chordgen': this.funcChordgen(v, args); break;
      case 'reverb': this.funcReverb(v, args); break;
      case 'imported_sample': this.funcImportedSample(v, args); break;
      case 'vol': this.funcVol(v, args); break;
      case 'distortion': this.funcDistortion(v, args); break;
      case 'onepole_flt': this.funcOnepoleFlt(v, args); break;
      case 'adsr': this.funcAdsr(v, args); break;
      case 'samplemixer': this.funcSampleMixer(v, args); break;
      case 'bytebeat': this.funcBytebeat(v, args); break;
      default:
        this.W("; TODO: Implement node command '" + name + "'.");
        break;
    }
  }

  private writeInstruments(): void {
    this.instNr = 0;
    this.buffers = 0;
    for (const ins of this.instruments) {
      this.instNr++;
      this.W(';----------------------------------------------------------------------------');
      this.W(`; Instrument ${this.instNr} - '${ins.name}'`);
      this.W(';----------------------------------------------------------------------------\n');
      if (this.instNr === 1) this.W('\tmov r4, #AK_MaxTempBuffers\t; buffers to clear');
      else this.W(`\tmov r4, #${this.buffers}\t; buffers to clear`);
      this.W('\tbl AK_ResetVars');
      this.W('\tmov r7, #0\t; Sample byte count');
      this.W('\n\tAK_PROGRESS\n');
      this.W(`Inst${this.instNr}Loop:`);
      this.instance = 0;
      this.dvalue = 0;
      this.buffers = 0;
      for (const command of ins.commands) {
        const a = parse('v{:d} = {}({})', command);
        if (a === null) throw bad('node', command);
        const v = int(a[0]!);
        this.W('\t; ' + command + ';');
        this.dispatch(v, a[1]!, a[2]!);
        this.W('');
      }
      this.maxInstances = Math.max(this.maxInstances, this.instance);
      this.maxDvalues = Math.max(this.maxDvalues, this.dvalue);
      this.maxBuffers = Math.max(this.maxBuffers, this.buffers);
      if (this.buffers > 0) this.W(`\tsub r9, r9, #2048*4*${this.buffers}\t; reset temp buffer base.`);
      this.W('\tmov r4, r0, asr #8');
      this.W('\tstrb r4, [r8], #1');
      this.W('\n\tAK_FINE_PROGRESS\n');
      this.W('\tadd r7, r7, #1');
      this.W(`\tldr r4, [r10, #AK_SMPLEN+4*${this.instNr - 1}]`);
      this.W('\tcmp r7, r4');
      this.W(`\tblt Inst${this.instNr}Loop\n`);
      if (ins.loop) this.loopGenerator(ins);
    }
    this.W('; ============================================================================\n');
    this.W('.if AK_CLEAR_FIRST_2_BYTES');
    this.W('\t; Clear first 2 bytes of each sample');
    this.W('\tadr r4, AK_SmpAddr');
    this.W(`\tmov r7, #${this.instruments.length}\t; Num instruments.`);
    this.W('\tmov r0, #0');
    this.W('.0:');
    this.W('\tldr r6, [r4], #4');
    this.W('\tstrb r0, [r6]');
    this.W('\tstrb r0, [r6, #1]');
    this.W('\tsubs r7, r7, #1');
    this.W('\tbne .0');
    this.W('.endif\n');
    this.W('\tldr pc, [sp], #4\n');
  }

  private loopGenerator(ins: Instrument): void {
    this.W(';----------------------------------------------------------------------------');
    this.W(`; Instrument ${this.instNr} - Loop Generator (Offset: ${ins.repeatOffset} Length: ${ins.repeatLength})`);
    this.W(';----------------------------------------------------------------------------\n');
    const fd = Math.min(ins.repeatLength, ins.repeatOffset);
    if (fd <= 0) {
      this.W('\t; no crossfade: the loop starts at the beginning of the sample\n');
      return;
    }
    const start = ins.repeatOffset + ins.repeatLength - fd;
    const step = Math.trunc(8388352 / fd);
    this.const(7, fd, 'samples to crossfade');
    this.W(`\tldr r6, [r10, #AK_SMPADDR+4*${this.instNr - 1}]`);
    this.W(`\tadd r6, r6, #${start}\t; src1: the end of the loop`);
    this.W(`\tsub r4, r6, #${ins.repeatLength}\t; src2: the part in front of the loop`);
    this.const(5, step, `(32767<<8)/${fd}`);
    this.W('\tmov r14, #0\t; rampup');
    this.W('\tmov r12, r11, lsl #8\t; rampdown');
    this.W(`LoopGen_${this.instNr}:`);
    this.W('\tmov r3, r14, lsr #8');
    this.W('\tmov r2, r12, lsr #8');
    this.W('\tldrb r1, [r6]');
    this.W('\tmov r1, r1, asl #24');
    this.W('\tmov r1, r1, asr #24');
    this.W('\tldrb r0, [r4], #1');
    this.W('\tmov r0, r0, asl #24');
    this.W('\tmov r0, r0, asr #24');
    this.W('\tmul r0, r3, r0');
    this.W('\tmul r1, r2, r1');
    this.W('\tadd r0, r0, r1');
    this.W('\tmov r0, r0, asr #15');
    this.W('\tstrb r0, [r6], #1');
    this.W('\tadd r14, r14, r5');
    this.W('\tsub r12, r12, r5');
    this.W('\n\tAK_FINE_PROGRESS\n');
    this.W('\tsubs r7, r7, #1');
    this.W(`\tbne LoopGen_${this.instNr}\n`);
  }

  private writeVars(): void {
    const W = (l: string): void => this.W(l);
    W('; ============================================================================\n');
    W('AK_ResetVars:');
    W('\tmov r0, #0');
    W('\tmov r1, #0');
    W('\tmov r2, #0');
    W('\tmov r3, #0');
    W('\tmovs r4, r4, lsl #9\t; num_buffers * 2048 * 4 / 16 = num_buffers * 512');
    W('\tbeq .2');
    W('\tmov r6, r9\t; Clear temp buffers (delay loop).');
    W('.1:');
    W('\tstmia r6!, {r0-r3}');
    W('\tsubs r4, r4, #1');
    W('\tbne .1');
    W('.2:');
    W('\tadd r6, r10, #AK_OPINSTANCE');
    W(`\t.rept ${this.maxInstances}\t; Max OpInstance values.`);
    W('\tstr r0, [r6], #4');
    W('\t.endr');
    if (this.maxDvalues > 0) {
      W('\tmov r4, r11, lsl #16\t; 32767<<16');
      W(`\t.rept ${this.maxDvalues}\t; Max envd values.`);
      W('\tstr r4, [r6], #4');
      W('\t.endr');
    } else {
      W('\t; No envd values to reset.');
    }
    W('\tmov pc, lr\n');
    if (this.usedAdpcm) {
      W('; ============================================================================');
      W('; r6 = data, r7 = sample number, r12 = state (value, step - 127) -> r4 = 16 bit value; uses r4-r6');
      W('AK_AdpcmNext:');
      W('\tstr lr, [sp, #-4]!');
      W('\tldrb r4, [r6, r7, lsr #1]');
      W('\ttst r7, #1');
      W('\tmoveq r4, r4, lsr #4');
      W('\tand r4, r4, #15\t; nibble');
      W('\tldr r5, [r12, #4]');
      W('\tadd r5, r5, #127\t; step');
      W('\tand r6, r4, #7\t; m');
      W('\tadd r14, r6, r6');
      W('\tadd r14, r14, #1');
      W('\tmul r14, r5, r14');
      W('\tmov r14, r14, lsr #3\t; diff = ((2m + 1) * step) >> 3');
      W('\ttst r4, #8');
      W('\trsbne r14, r14, #0');
      W('\tldr r4, [r12]');
      W('\tadd r4, r4, r14');
      W('\tcmp r4, r11\t\t; #32767');
      W('\tmovgt r4, r11');
      W('\tcmn r4, r11\t\t; #-32768');
      W('\tmvnlt r4, r11');
      W('\tstr r4, [r12]');
      W('\tadr r14, AK_AdpcmSteps');
      W('\tldrb r14, [r14, r6]');
      W('\tmul r5, r14, r5');
      W('\tmov r5, r5, lsr #6\t; step = step * steps[m] >> 6, 127..24576');
      W('\tcmp r5, #24576');
      W('\tmovhi r5, #24576');
      W('\tcmp r5, #127');
      W('\tmovlo r5, #127');
      W('\tsub r5, r5, #127');
      W('\tstr r5, [r12, #4]');
      W('\tldr pc, [sp], #4');
      W('AK_AdpcmSteps:');
      W('\t.byte 57,57,57,57,77,102,128,153\n');
    }
    if (this.usedDivide) {
      W('; ============================================================================');
      W('; r5 = a, r4 = b (0..65535) -> r4 = a / b, r5 = a % b, both 0 for b = 0; uses r6, r12');
      W('AK_Divide:');
      W('\tmovs r6, r4, lsl #15');
      W('\tmov r4, #0');
      W('\tmoveq r5, #0');
      W('\tmoveq pc, lr');
      W('\tmov r12, #16');
      W('AK_DivideLoop:');
      W('\tcmp r5, r6');
      W('\tsubhs r5, r5, r6');
      W('\tadc r4, r4, r4');
      W('\tmov r6, r6, lsr #1');
      W('\tsubs r12, r12, #1');
      W('\tbne AK_DivideLoop');
      W('\tmov pc, lr\n');
    }
    W('; ============================================================================\n');
    W('AK_Vars:');
    W('AK_SmpLen:');
    this.instruments.forEach((ins, i) => W(`\t.long 0x${hex(ins.length).padStart(8, '0')}\t; Instrument ${i + 1} Length`));
    for (let j = this.instruments.length + 1; j < 32; j++) W(`\t.long 0x00000000\t; Instrument ${j} Length`);
    W('AK_ExtSmpLen:');
    for (let k = 1; k <= this.extSampleLens.length; k++) {
      W(`\t.long 0x${hex(this.extSampleLens[k - 1]!).padStart(8, '0')}\t; External Sample ${k} Length` + (this.extAdpcm[k - 1] ? ' (4 bit ADPCM)' : ''));
    }
    if (this.usedAdpcmSlots) {
      W('AK_ExtSmpOffset:');
      let deltaOff = 0;
      let adpcmOff = this.extDeltaLen;
      for (let l = 0; l < this.extSampleLens.length; l++) {
        W(`\t.long ${this.extAdpcm[l] ? adpcmOff : deltaOff}\t; External Sample ${l + 1}`);
        if (this.extAdpcm[l]) adpcmOff += Math.trunc((this.extSampleLens[l]! + 1) / 2);
        else deltaOff += this.extSampleLens[l]!;
      }
    }
    W('AK_NoiseSeeds:');
    W('\t.long 0x67452301\n\t.long 0xefcdab89\n\t.long 0x00000000');
    W('AK_SmpAddr:');
    W('\t.skip AK_MaxInstruments*4');
    W('AK_ExtSmpAddr:');
    W('\t.skip AK_MaxExtSamples*4');
    W('AK_OpInstance:');
    W(`\t.skip ${this.maxInstances}*4`);
    W('AK_EnvDValue:\n\t; NB. Must follow AK_OpInstance!');
    if (this.maxDvalues > 0) W(`\t.skip ${this.maxDvalues}*4`);
    W('AK_ADSRValues:');
    for (const v of this.adsrValues) {
      W(`\t.long ${v[1]}\t; attackAmount`);
      W(`\t.long ${v[2]}\t; decayAmount`);
      W(`\t.long ${v[3]}\t; sustainLevel`);
      W(`\t.long ${v[4]}\t; sustainLength`);
      W(`\t.long ${v[5]}\t; releaseAmount`);
      W(`\t.long ${v[6]}\t; peak`);
    }
    W('\n; ============================================================================\n');
    W(`.equ AK_MaxTempBuffers, ${this.maxBuffers}`);
    W(`.equ AK_TempBufferSize, ${this.maxBuffers * 2048 * 4}`);
    W('\n; ============================================================================');
  }

  private writeHeader(): void {
    const W = (l: string): void => this.W(l);
    W('; ============================================================================');
    W('; Generated with Aklang2Asm V1.22 (-arm), by Dan/Lemon.');
    W('; ARM code generator: Aklang2Acorn.py v1.0, by kieran/Bitshifters 2024 (https://github.com/kieranhj/archieklang).');
    W("; Based on Alcatraz Amigaklang rendering core. (c) Jochen 'Virgill' Feldkötter 2020-2024.");
    W("; Input Aklang script = '" + this.source + "'");
    W(';');
    W("; Define macro 'AK_PROGRESS' for whatever per-instrument progress callback you require (if any).");
    W("; Define macro 'AK_FINE_PROGRESS' for whatever per-byte progress callback you require (if any).");
    W("; Define symbol 'AK_CLEAR_FIRST_2_BYTES' to true to zero out the first two bytes of each sample, Amiga style.");
    W("; Call 'AK_Generate' with the registers listed below.");
    W('; ============================================================================\n');
    W('.equ AK_MaxInstruments,\t\t31');
    W(`.equ AK_MaxExtSamples,\t\t${this.extSampleLens.length}\n`);
    W('.equ AK_LPF,\t\t\t\t0');
    W('.equ AK_HPF,\t\t\t\t1');
    W('.equ AK_BPF,\t\t\t\t2\n');
    W('.equ AK_CHORD1,\t\t\t\t0');
    W('.equ AK_CHORD2,\t\t\t\t1');
    W('.equ AK_CHORD3,\t\t\t\t2\n');
    W('.equ ADSR_Attack,\t\t\t0');
    W('.equ ADSR_Decay,\t\t\t1');
    W('.equ ADSR_Sustain,\t\t\t2');
    W('.equ ADSR_Release,\t\t\t3\n');
    W('.equ AK_SMPLEN,\t\t\t\t(AK_SmpLen-AK_Vars)');
    W('.equ AK_EXTSMPLEN,\t\t\t(AK_ExtSmpLen-AK_Vars)');
    W('.equ AK_NOISESEEDS,\t\t\t(AK_NoiseSeeds-AK_Vars)');
    W('.equ AK_SMPADDR,\t\t\t(AK_SmpAddr-AK_Vars)');
    W('.equ AK_EXTSMPADDR,\t\t\t(AK_ExtSmpAddr-AK_Vars)');
    W('.equ AK_OPINSTANCE,\t\t\t(AK_OpInstance-AK_Vars)');
    W('.equ AK_ENVDVALUE,\t\t\t(AK_EnvDValue-AK_Vars)');
    W('.equ AK_ADSRVALUES,\t\t\t(AK_ADSRValues-AK_Vars)\n');
    W(`.equ AK_SMP_LEN,\t\t\t${this.totalSmpLen}`);
    W(`.equ AK_EXT_SMP_LEN,\t\t${this.totalExtSmpLen}`);
    W(`.equ AK_EXT_DELTA_LEN,\t\t${this.extDeltaLen}\t; delta coded part of the external samples (the rest is 4 bit ADPCM)`);
    W('.equ AK_VERSION,\t\t\t123\n');
    W('; ============================================================================');
    W('; R8 = Sample Buffer Start Address (AK_SMP_LEN bytes)');
    W('; R9 = Temporary Work Buffer Address (AK_MaxTempBuffers * 2048 * 4 = AK_TempBufferSize bytes) (can be freed after sample rendering complete)');
    W('; R10 = External Samples Address (can be freed after sample rendering complete)');
    W('; ============================================================================\n');
    W('AK_Generate:');
    W('\tstr lr, [sp, #-4]!\n');
    W('\t; Create sample & external sample base addresses');
    W('\tadr r4, AK_SmpAddr');
    W('\tadr r5, AK_SmpLen');
    W('\tmov r7, #AK_MaxInstruments');
    W('\tmov r0, r8');
    W('SmpAdrLoop:');
    W('\tstr r0, [r4], #4');
    W('\tldr r1, [r5], #4');
    W('\tadd r0, r0, r1');
    W('\tsubs r7, r7, #1');
    W('\tbne SmpAdrLoop');
    W('\tmov r7, #AK_MaxExtSamples');
    W('\tadr r4, AK_ExtSmpAddr');
    if (this.usedAdpcmSlots) {
      W('\tadr r5, AK_ExtSmpOffset');
      W('ExSmpAdrLoop:');
      W('\tldr r1, [r5], #4');
      W('\tadd r0, r10, r1');
      W('\tstr r0, [r4], #4');
    } else {
      W('\tadr r5, AK_ExtSmpLen');
      W('\tmov r0, r10');
      W('ExSmpAdrLoop:');
      W('\tstr r0, [r4], #4');
      W('\tldr r1, [r5], #4');
      W('\tadd r0, r0, r1');
    }
    W('\tsubs r7, r7, #1');
    W('\tbne ExSmpAdrLoop\n');
    W('.if AK_EXT_DELTA_LEN > 0');
    W('\t; Convert external samples from stored deltas');
    W('\tmov r7, #AK_EXT_DELTA_LEN');
    W('\tmov r6, r10');
    W('\tmov r0, #0');
    W('DeltaLoop:');
    W('\tldrb r1, [r6]');
    W('\tmov r1, r1, asl #24');
    W('\tmov r1, r1, asr #24');
    W('\tadd r0, r0, r1');
    W('\tmov r0, r0, asl #24');
    W('\tmov r0, r0, asr #24');
    W('\tstrb r0, [r6], #1');
    W('\tsubs r7, r7, #1');
    W('\tbne DeltaLoop');
    W('.endif\n');
    W('; ============================================================================');
    W('; r0 = v1 (final sample value)');
    W('; r1 = v2');
    W('; r2 = v3');
    W('; r3 = v4');
    W('; r4 = temp');
    W('; r5 = temp');
    W('; r6 = temp');
    W('; r7 = Sample byte count');
    W('; r8 = Sample Buffer Start Address');
    W('; r9 = AK_MaxTempBuffers*2048 word (>=65536 byte) Temporary Work Buffer Address (can be freed after sample rendering complete)');
    W('; r10 = Base of AK_Vars');
    W('; r11 = 36767 (0x7fff)');
    W('; r12 = temp');
    W('; r14 = temp');
    W('; ============================================================================\n');
    W('\tadr r10, AK_Vars');
    W('\tmov r11, #32767\t; const\n');
  }
}

/** aklang2asm 1.23 `-arm` (V1.5 "Export ASM Source (Archimedes)", arcmusic.asm): ARM code for
 *  the Acorn Archimedes, 8-bit samples. `source` is the script name its header prints (V1.5
 *  runs `aklang2asm script.txt arcmusic.asm -arm`). Throws where 1.23 refuses the script. */
export function emitArmGenerate(patch: Patch, source = 'script.txt'): string {
  return new ArmGenerator(source).generate(emitDanScript(patch));
}
