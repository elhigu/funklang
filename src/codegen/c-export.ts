// The C export: the patch as C that, compiled with any C99 compiler, renders every
// instrument exactly like the AmigaKlang V1.5 renderer (verified natively by
// tests/codegen/c-export-native.test.ts).
//
// The file structure is upstream's V1.00 `exe_creator` one: `Inst.h` holds, per
// instrument, `if (instrument == k) { vN = op(args); }` and is included per sample
// inside the instrument loop of `synth()`; `Ilen.h` sets the lengths; `Iset.h` the
// sizes; `synthnodes.h` implements the ops. What changed for V1.5:
//   - semantics follow the V1.5 renderer (`Renderer.generate`), which is what
//     src/dsp reproduces: every slot with a function runs, also with output variable
//     0 (the scratch `v0`); an input selector 0 reads v0; enva / envd take literals;
//     reverb has an instance (its own comb bank); clone takes a transpose and a
//     direction; chordgen / clone / the Sample Mixer read sources through
//     `BaseAdr[src]` + `SmpLength[src]` (bounds as V1.5);
//   - bytebeat (op 26) becomes a C expression over t; the Sample Mixer (op 25) a
//     static event table;
//   - 12 import slots, ADPCM decoded in C from V1.5's `Isamp.raw`.
// The framework sources (synthnodes.h, synth.c, main.c, …) live in ./c/.
import type { Patch, Slot, Instrument } from '../patch/types';
import { N_IMPORTS } from '../patch/types';
import { adsrArgs } from './emit-inst';
import { tryParseBytebeat } from '../dsp/bytebeat';
import type { BytebeatNode } from '../dsp/bytebeat';
import { mixerPattern, patternEvents, rowLength } from '../dsp/sequencer';
import { usesAdpcm, totalStoredImportLength } from '../patch/queries';
import { buildImportedSamples } from '../asm/isamp';
import { zipStore } from './zip';
import synthnodesH from './c/synthnodes.h?raw';
import synthC from './c/synth.c?raw';
import mainC from './c/main.c?raw';
import makefile from './c/Makefile?raw';
import readme from './c/README.txt?raw';

/** The patch has something the C export can't express (the message says what). */
export class CExportError extends Error {}

const N_INSTR = 31;
const N_RUN_SLOTS = 16;
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** The slots V1.5 runs, as funklang's engine runs them: index < 16, function set, no loop generator. */
function runSlots(ins: Instrument): { slot: Slot; j: number }[] {
  const out: { slot: Slot; j: number }[] = [];
  for (let j = 0; j < Math.min(N_RUN_SLOTS, ins.slots.length); j++) {
    const slot = ins.slots[j]!;
    if (slot.fn === 0 || slot.fn === 22) continue;
    out.push({ slot, j });
  }
  return out;
}

/** Why the patch has no C export, or null. Only the vocoder (op 24) is refused. */
export function cExportRefusal(patch: Patch): string | null {
  for (let i = 0; i < N_INSTR; i++) {
    const ins = patch.instruments[i];
    if (!ins || ins.sampleLength <= 0) continue;
    for (const { slot, j } of runSlots(ins)) {
      if (slot.fn === 24) return `Instrument ${hex2(i + 1)}, slot ${j + 1}: the vocoder is not supported by funklang, so it has no C.`;
    }
  }
  return null;
}

/** Instruments the C renders: 1 + the last one with samples (0 when none). */
export function cInstrumentCount(patch: Patch): number {
  let n = 0;
  for (let i = 0; i < N_INSTR; i++) if ((patch.instruments[i]?.sampleLength ?? 0) > 0) n = i + 1;
  return n;
}

/** A C string literal: printable ASCII as is (`"`, `\`, `?` escaped), every other UTF-8 byte in octal. */
export function cString(text: string): string {
  let s = '"';
  for (const b of new TextEncoder().encode(text)) {
    const c = String.fromCharCode(b);
    if (c === '"' || c === '\\' || c === '?') s += `\\${c}`;
    else if (b >= 0x20 && b < 0x7f) s += c;
    else s += `\\${b.toString(8).padStart(3, '0')}`;
  }
  return `${s}"`;
}

/** A name for a `//` comment: no line splice (`\`), no trigraph (`?`), no control characters. */
// eslint-disable-next-line no-control-regex
const commentText = (name: string): string => (name ?? '').replace(/[\\?\u0000-\u001f\u007f]/g, '_');

// ── argument helpers (the TS engine's picking, src/dsp/ops/_helpers.ts) ──
const outName = (outVar: number): string => `v${outVar >= 0 && outVar <= 4 ? outVar : 0}`;
/** `inVar`: an input variable v0..v4 (0 is the scratch variable), else 0. */
const inVar = (ref: number): string => (ref >= 0 && ref <= 4 ? `v${ref}` : '0');
/** `pickShort` / `pickByte`: v1..v4 when selected, else the literal. */
const pick = (ref: number, lit: number): string => (ref > 0 && ref <= 4 ? `v${ref}` : String(lit));

/** `BaseAdr[src], SmpLength[src]` of a source instrument, or a null source past instrument 31. */
const source = (src: number): string => (src >= 0 && src < N_INSTR ? `BaseAdr[${src}], SmpLength[${src}]` : '0, 0');

const BB_BINARY: Partial<Record<BytebeatNode['op'], string>> = {
  Mul: 'bb_mul', Div: 'bb_div', Mod: 'bb_mod', Add: 'bb_add', Sub: 'bb_sub', Shl: 'bb_shl', Shr: 'bb_shr',
  Lt: 'bb_lt', Le: 'bb_le', Gt: 'bb_gt', Ge: 'bb_ge', Eq: 'bb_eq', Ne: 'bb_ne',
  And: 'bb_and', Xor: 'bb_xor', Or: 'bb_or', LogAnd: 'bb_land', LogOr: 'bb_lor',
};

/** A parsed (constant-folded) bytebeat tree as a C expression over `t` (synthnodes.h `bb_*`). */
function bytebeatC(n: BytebeatNode): string {
  switch (n.op) {
    case 'Const': return String(n.value);
    case 'T': return 't';
    case 'Neg': return `bb_neg(${bytebeatC(n.a!)})`;
    case 'Not': return `bb_not(${bytebeatC(n.a!)})`;
    case 'LogNot': return `bb_lnot(${bytebeatC(n.a!)})`;
    case 'Cond': return `(${bytebeatC(n.a!)} ? ${bytebeatC(n.b!)} : ${bytebeatC(n.c!)})`;
    default: return `${BB_BINARY[n.op]!}(${bytebeatC(n.a!)}, ${bytebeatC(n.b!)})`;
  }
}

/** One slot's C statement (instrument `i`, slot index `j`). */
function statement(patch: Patch, i: number, ins: Instrument, s: Slot, j: number): string {
  const o = outName(s.outVar);
  const g = pick(s.gain, s.gainVal);
  const call = (args: string): string => `${o} = ${args};`;
  switch (s.fn) {
    case 1: return call(`vol(${inVar(s.val1)}, ${g})`);
    case 2: return call(`osc_saw(${j}, ${pick(s.freq, s.freqVal)}, ${g})`);
    case 3: return call(`osc_tri(${j}, ${pick(s.freq, s.freqVal)}, ${g})`);
    case 4: return call(`osc_sine(${j}, ${pick(s.freq, s.freqVal)}, ${g})`);
    case 5: return call(`osc_pulse(${j}, ${pick(s.freq, s.freqVal)}, ${g}, ${pick(s.width, s.widthVal)})`);
    case 6: return call(`osc_noise(smp, ${g})`);
    case 7: return call(`enva(smp, ${s.val1Value}, 0, ${g})`);
    case 8: return call(`envd(smp, ${s.val1Value}, ${s.val2Value}, ${g})`);
    case 9: return call(`add(${inVar(s.val1)}, ${pick(s.val2, s.val2Value)})`);
    case 10: return call(`mul(${inVar(s.val1)}, ${pick(s.val2, s.val2Value)})`);
    case 11: return call(`dly_cyc(${j}, ${inVar(s.val1)}, ${pick(s.freq, s.freqVal)}, ${g})`);
    case 12: return call(`cmb_flt_n(${j}, ${inVar(s.val1)}, ${pick(s.freq, s.freqVal)}, ${pick(s.val2, s.val2Value)}, ${g})`);
    case 13: return call(`reverb(${j}, ${inVar(s.val1)}, ${pick(s.val2, s.val2Value)}, ${g})`);
    case 14: return call(`ctrl(${inVar(s.val1)})`);
    case 15: return call(`sv_flt_n(${j}, ${inVar(s.val1)}, ${pick(s.freq, s.freqVal)}, ${pick(s.val2, s.val2Value)}, ${s.gain})`);
    case 16: return call(`distortion(${inVar(s.val1)}, ${g})`);
    case 17: return call(`clone(${j}, ${source(s.gain)}, ${s.val2Value}, ${pick(s.freq, s.freqVal)}, ${s.gainVal}, ${o})`);
    case 18: return call(`chordgen(smp, ${source(s.gain)}, ${s.freq}, ${s.width}, ${s.val1}, ${pick(s.val2, s.val2Value)})`);
    case 19: return call(`sh(${j}, ${inVar(s.val1)}, ${g})`);
    case 20: return call(s.gain >= 0 && s.gain < N_IMPORTS
      ? `imported_sample(smp, BaseImpAdr[${s.gain}], ImpLength[${s.gain}])` : 'imported_sample(smp, 0, 0)');
    case 21: return call(`onepole_flt(${j}, ${inVar(s.val1)}, ${pick(s.freq, s.freqVal)}, ${s.gain})`);
    case 23: return call(`adsr(${adsrArgs(s, j, ins.sampleLength)})`);
    case 24: throw new CExportError(`Instrument ${hex2(i + 1)}, slot ${j + 1}: the vocoder is not supported by funklang, so it has no C.`);
    case 25: {
      const pattern = patch.patterns[mixerPattern(s.gainVal)];
      if (!pattern) return `${o} = 0; // samplemixer: no pattern`;
      const events = patternEvents(pattern, i);
      const ev = events.length === 0 ? '0' : events.map((e) => `${e.row}, ${e.track}, ${e.source}, ${e.step}, ${e.volume}`).join(', ');
      return `{ static const int ev[] = { ${ev} }; ${o} = samplemixer(${j}, smp, ${rowLength(pattern.speed)}, ${events.length}, ev, BaseAdr, SmpLength); }`;
    }
    case 26: {
      const r = tryParseBytebeat(s.formula);
      if (!r.ok) return `${o} = 0; // bytebeat: the formula does not parse (silent, like V1.5)`;
      const gain = s.gain > 0 ? (s.gain <= 4 ? `v${s.gain}` : '0') : String(s.gainVal);
      const expr = bytebeatC(r.node);
      // a formula folded to a constant has no t (and an unused one would warn)
      if (!/\bt\b/.test(expr)) return `${o} = bytebeat(${expr}, ${gain});`;
      return `{ unsigned t = (unsigned)smp & 0xFFFFu; ${o} = bytebeat(${expr}, ${gain}); }`;
    }
    default: return ''; // an unknown function: V1.5 / the engine leave its variable alone
  }
}

/** Inst.h: per rendered instrument `// name`, `if (instrument == k) {`, its statements, `}`. */
export function emitCInst(patch: Patch): string {
  let s = '// Inst.h (funklang C export, AmigaKlang V1.5): included per sample in synth()\n';
  for (let i = 0; i < N_INSTR; i++) {
    const ins = patch.instruments[i];
    if (!ins || ins.sampleLength <= 0) continue;
    s += `// ${commentText(ins.name)}\nif (instrument == ${i}) {\n`;
    for (const { slot, j } of runSlots(ins)) {
      const line = statement(patch, i, ins, slot, j);
      if (line) s += `${line}\n`;
    }
    s += '}\n';
  }
  return s;
}

/** Ilen.h: per instrument length, loop (as the engine uses it), loop flag and name; 12 imports. */
export function emitCIlen(patch: Patch): string {
  let s = '// Ilen.h (funklang C export, AmigaKlang V1.5): included at the start of synth()\n';
  const n = cInstrumentCount(patch);
  for (let i = 0; i < n; i++) {
    const ins = patch.instruments[i]!;
    const loop = ins.slots.some((x) => x.fn === 22) ? 'l' : ' ';
    s += `// ${commentText(ins.name)}\n`;
    s += `SmpLength[${i}] = ${Math.max(0, ins.sampleLength)};\n`;
    s += `repeat_offset[${i}] = ${ins.loopOffset | 0};\n`;
    s += `repeat_length[${i}] = ${ins.loopLength | 0};\n`;
    s += `samplename_flag[${i}] = '${loop}';\n`;
    s += `InstName[${i}] = ${cString(ins.name ?? '')};\n\n`;
  }
  for (let k = 0; k < N_IMPORTS; k++) {
    s += `ImpLength[${k}] = ${patch.importedSamples[k]?.data.length ?? 0};\n`;
    s += `ImpAdpcm[${k}] = ${usesAdpcm(patch, k) ? 1 : 0};\n`;
  }
  return s;
}

/** Iset.h: instrument count and the memory sizes. */
export function emitCIset(patch: Patch): string {
  let gen = 0;
  for (let i = 0; i < N_INSTR; i++) gen += Math.max(0, patch.instruments[i]?.sampleLength ?? 0);
  let play = 0;
  for (let k = 0; k < N_IMPORTS; k++) play += patch.importedSamples[k]?.data.length ?? 0;
  return '// Iset.h (funklang C export, AmigaKlang V1.5)\n' +
    `#define numinstruments ${cInstrumentCount(patch)}\n` +
    '/* bytes of sample memory synth() fills (all instruments, one after the other) */\n' +
    `#define gen_length ${gen}L\n` +
    '/* bytes of Isamp.raw (delta-coded imports, then ADPCM data; V1.5\'s file) */\n' +
    `#define imp_length ${totalStoredImportLength(patch)}L\n` +
    '/* bytes of the decoded imports */\n' +
    `#define imp_play_length ${play}L\n`;
}

const text = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Every file of the C export (throws CExportError when the patch has no C). */
export function cExportFiles(patch: Patch): { name: string; bytes: Uint8Array }[] {
  const inst = emitCInst(patch);
  const files = [
    { name: 'README.txt', bytes: text(readme) },
    { name: 'Makefile', bytes: text(makefile) },
    { name: 'main.c', bytes: text(mainC) },
    { name: 'synth.c', bytes: text(synthC) },
    { name: 'synthnodes.h', bytes: text(synthnodesH) },
    { name: 'Iset.h', bytes: text(emitCIset(patch)) },
    { name: 'Ilen.h', bytes: text(emitCIlen(patch)) },
    { name: 'Inst.h', bytes: text(inst) },
  ];
  if (totalStoredImportLength(patch) > 0) files.push({ name: 'Isamp.raw', bytes: buildImportedSamples(patch) });
  return files;
}

/** The C export as one stored .zip. */
export function cExportZip(patch: Patch): Uint8Array {
  return zipStore(cExportFiles(patch));
}
