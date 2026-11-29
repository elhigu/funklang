// The C export's generated headers (src/codegen/c-export.ts): Inst.h in upstream's
// exe_creator shape (`if (instrument == k) { vN = op(args); }`) with AmigaKlang V1.5's
// semantics, Ilen.h / Iset.h, and the downloaded file set. That the compiled result is
// bit-exact is tests/codegen/c-export-native.test.ts.
import { describe, it, expect } from 'vitest';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';
import {
  emitCInst, emitCIlen, emitCIset, cExportFiles, cExportRefusal, cExportZip, CExportError, cString,
} from '../../src/codegen/c-export';

function instr(p: Patch, k: number, sampleLength: number, slots: Array<Partial<Slot>>, name = `i${k}`): void {
  const ins = p.instruments[k]!;
  ins.name = name;
  ins.sampleLength = sampleLength;
  ins.slots = slots.map((s) => ({ ...emptySlot(), ...s }));
}

const line = (out: string, re: RegExp): string => out.split('\n').find((l) => re.test(l)) ?? '';

describe('emitCInst', () => {
  it('wraps each rendered instrument in `if (instrument == k)` and emits V1.5 statements', () => {
    const p = emptyPatch();
    instr(p, 0, 5000, [{ fn: 2, outVar: 1, freqVal: 1000, gainVal: 64 }], 'lead');
    const out = emitCInst(p);
    expect(out).toContain('// lead\nif (instrument == 0) {\nv1 = osc_saw(0, 1000, 64);\n}\n');
  });

  it('renders instruments of 1–2 samples too (V1.5 renders every sampleLength > 0), skips empty ones', () => {
    const p = emptyPatch();
    instr(p, 0, 2, [{ fn: 6, outVar: 1, gainVal: 128 }]);
    instr(p, 1, 0, [{ fn: 6, outVar: 1, gainVal: 128 }]);
    const out = emitCInst(p);
    expect(out).toContain('if (instrument == 0) {');
    expect(out).not.toContain('if (instrument == 1) {');
  });

  it('runs a slot whose output variable is 0 (it writes the scratch v0) and reads v0 for input 0', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [
      { fn: 6, outVar: 0, gainVal: 128 },
      { fn: 1, outVar: 1, val1: 0, gainVal: 64 },
    ]);
    const out = emitCInst(p);
    expect(out).toContain('v0 = osc_noise(smp, 128);');
    expect(out).toContain('v1 = vol(v0, 64);');
  });

  it('skips the loop generator and empty slots, uses the slot index as instance', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [{}, { fn: 3, outVar: 2, freq: 1, freqVal: 9, gain: 3, gainVal: 1 }, { fn: 22, outVar: 1 }]);
    const out = emitCInst(p);
    expect(out).toContain('v2 = osc_tri(1, v1, v3);');
    expect(out).not.toMatch(/loop/);
  });

  it('enva / envd take literals (V1.5 ignores a variable there)', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [
      { fn: 7, outVar: 1, val1: 2, val1Value: 12, gainVal: 128 },
      { fn: 8, outVar: 2, val1: 3, val1Value: 40, val2: 1, val2Value: 20, gain: 4, gainVal: 1 },
    ]);
    const out = emitCInst(p);
    expect(out).toContain('v1 = enva(smp, 12, 0, 128);');
    expect(out).toContain('v2 = envd(smp, 40, 20, v4);');
  });

  it('filters and delays: instance, input, variable-or-literal args, raw mode', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [
      { fn: 11, outVar: 1, val1: 2, freqVal: 300, gainVal: 100 },
      { fn: 12, outVar: 1, val1: 2, freq: 3, val2Value: 90, gainVal: 100 },
      { fn: 13, outVar: 1, val1: 2, val2: 4, gainVal: 100 },
      { fn: 15, outVar: 1, val1: 2, freqVal: 40, val2Value: 20, gain: 2 },
      { fn: 21, outVar: 1, val1: 2, freqVal: 200, gain: 1 },
      { fn: 14, outVar: 3, val1: 1 },
      { fn: 16, outVar: 1, val1: 1, gainVal: 50 },
      { fn: 19, outVar: 1, val1: 2, gainVal: 7 },
      { fn: 9, outVar: 1, val1: 1, val2Value: -5 },
      { fn: 10, outVar: 1, val1: 1, val2: 2 },
    ]);
    const out = emitCInst(p);
    expect(out).toContain('v1 = dly_cyc(0, v2, 300, 100);');
    expect(out).toContain('v1 = cmb_flt_n(1, v2, v3, 90, 100);');
    expect(out).toContain('v1 = reverb(2, v2, v4, 100);');
    expect(out).toContain('v1 = sv_flt_n(3, v2, 40, 20, 2);');
    expect(out).toContain('v1 = onepole_flt(4, v2, 200, 1);');
    expect(out).toContain('v3 = ctrl(v1);');
    expect(out).toContain('v1 = distortion(v1, 50);');
    expect(out).toContain('v1 = sh(7, v2, 7);');
    expect(out).toContain('v1 = add(v1, -5);');
    expect(out).toContain('v1 = mul(v1, v2);');
  });

  it('clone: source address + length, offset, transpose, direction, the held value', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [{ fn: 2, outVar: 1, freqVal: 100, gainVal: 64 }]);
    instr(p, 1, 100, [
      { fn: 17, outVar: 1, gain: 0, gainVal: 0, val2Value: 10, freqVal: -300 },
      { fn: 17, outVar: 2, gain: 0, gainVal: 1, freq: 3 },
      { fn: 17, outVar: 3, gain: 40, gainVal: 2 },
    ]);
    const out = emitCInst(p);
    expect(out).toContain('v1 = clone(0, BaseAdr[0], SmpLength[0], 10, -300, 0, v1);');
    expect(out).toContain('v2 = clone(1, BaseAdr[0], SmpLength[0], 0, v3, 1, v2);');
    expect(out).toContain('v3 = clone(2, 0, 0, 0, 0, 2, v3);'); // no instrument 41
  });

  it('chordgen, imported sample and adsr', () => {
    const p = emptyPatch();
    instr(p, 0, 1000, [{ fn: 2, outVar: 1, freqVal: 100, gainVal: 64 }]);
    instr(p, 1, 1000, [
      { fn: 18, outVar: 1, gain: 0, freq: 4, width: 7, val1: 12, val2Value: 3 },
      { fn: 20, outVar: 2, gain: 9 },
      { fn: 23, outVar: 3, val2Value: 1, val1Value: 1, freqVal: 1, gainVal: 128, widthVal: 64 },
    ]);
    const out = emitCInst(p);
    expect(out).toContain('v1 = chordgen(smp, BaseAdr[0], SmpLength[0], 4, 7, 12, 3);');
    expect(out).toContain('v2 = imported_sample(smp, BaseImpAdr[9], ImpLength[9]);');
    expect(line(out, /^v3 = adsr\(/)).toMatch(/^v3 = adsr\(2, -?\d+, -?\d+, -?\d+, -?\d+, -?\d+, -?\d+\);$/);
  });

  it('bytebeat: the formula becomes a C expression over t; one that does not parse is silent', () => {
    const p = emptyPatch();
    instr(p, 0, 1000, [
      { fn: 26, outVar: 1, gainVal: 100, formula: 't*(t>>5|t>>8)' },
      { fn: 26, outVar: 2, gain: 1, formula: 't*' },
    ]);
    const out = emitCInst(p);
    expect(out).toContain('{ unsigned t = (unsigned)smp & 0xFFFFu; v1 = bytebeat(bb_mul(t, bb_or(bb_shr(t, 5), bb_shr(t, 8))), 100); }');
    expect(out).toContain('v2 = 0; // bytebeat: the formula does not parse (silent, like V1.5)');
  });

  it('bytebeat: a constant (folded) formula binds no t', () => {
    const p = emptyPatch();
    instr(p, 0, 1000, [{ fn: 26, outVar: 1, gainVal: 128, formula: '(3+4)*2' }]);
    expect(emitCInst(p)).toContain('\nv1 = bytebeat(14, 128);\n');
  });

  it('Sample Mixer: the pattern as a static event table (row, track, source, step, volume)', () => {
    const p = emptyPatch();
    instr(p, 0, 1000, [{ fn: 2, outVar: 1, freqVal: 100, gainVal: 64 }]);
    p.patterns[2]!.speed = 6;
    p.patterns[2]!.rows[0]![1] = { note: 25, instrument: 1, volume: 64 };
    instr(p, 1, 5000, [{ fn: 25, outVar: 1, gainVal: 18 }]);
    const out = emitCInst(p);
    expect(out).toContain('{ static const int ev[] = { 0, 1, 0, 65536, 64 }; v1 = samplemixer(0, smp, 1988, 1, ev, BaseAdr, SmpLength); }');
  });

  it('refuses the vocoder with the reason (CExportError)', () => {
    const p = emptyPatch();
    instr(p, 4, 100, [{ fn: 24, outVar: 1, val1: 1, val2: 2 }]);
    expect(() => emitCInst(p)).toThrow(CExportError);
    expect(cExportRefusal(p)).toBe('Instrument 05, slot 1: the vocoder is not supported by funklang, so it has no C.');
    expect(cExportRefusal(emptyPatch())).toBeNull();
  });

  it('keeps comments valid for any instrument name', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [{ fn: 6, outVar: 1, gainVal: 1 }], 'a\\\nb??/ ö');
    const out = emitCInst(p);
    expect(out).toContain('// a__b__/ ö\nif (instrument == 0) {');
  });
});

describe('emitCIlen / emitCIset', () => {
  it('lengths, raw loop, loop flag, the name as a C string, 12 imports with ADPCM flags', () => {
    const p = emptyPatch();
    instr(p, 0, 0x3000, [{ fn: 2, outVar: 1 }, { fn: 22, outVar: 1 }], 'lead "x"?');
    p.instruments[0]!.loopOffset = 4096; p.instruments[0]!.loopLength = 0x3000 - 4096;
    instr(p, 2, 50, [{ fn: 2, outVar: 1 }]);
    p.importedSamples[0]!.data = new Int8Array(16);
    p.importedSamples[10]!.data = new Int8Array(9);
    p.importedSamples[10]!.adpcm = true;
    const out = emitCIlen(p);
    expect(out).toContain('SmpLength[0] = 12288;\nrepeat_offset[0] = 4096;\nrepeat_length[0] = 8192;\nsamplename_flag[0] = \'l\';\nInstName[0] = "lead \\"x\\"\\?";\n');
    expect(out).toContain("SmpLength[1] = 0;\n");
    expect(out).toContain("samplename_flag[2] = ' ';");
    expect(out).toContain('ImpLength[0] = 16;\nImpAdpcm[0] = 0;\n');
    expect(out).toContain('ImpLength[10] = 9;\nImpAdpcm[10] = 1;\n');
    expect(out).toContain('ImpLength[11] = 0;');
    const iset = emitCIset(p);
    expect(iset).toContain('#define numinstruments 3\n');
    expect(iset).toContain(`#define gen_length ${0x3000 + 50}L\n`);
    expect(iset).toContain('#define imp_length 21L\n'); // 16 delta-coded + (9+1)/2 ADPCM
    expect(iset).toContain('#define imp_play_length 25L\n');
  });

  it('cString escapes quotes, backslashes, ? and non-ASCII (UTF-8, octal)', () => {
    expect(cString('a"b\\c?d')).toBe('"a\\"b\\\\c\\?d"');
    expect(cString('ö\n')).toBe('"\\303\\266\\012"');
  });
});

describe('cExportFiles / cExportZip', () => {
  it('the framework and the patch headers; Isamp.raw only when there are imports', () => {
    const p = emptyPatch();
    instr(p, 0, 100, [{ fn: 6, outVar: 1, gainVal: 1 }]);
    const names = cExportFiles(p).map((f) => f.name);
    expect(names).toEqual(['README.txt', 'Makefile', 'main.c', 'synth.c', 'synthnodes.h', 'Iset.h', 'Ilen.h', 'Inst.h']);
    p.importedSamples[3]!.data = new Int8Array([1, 2, 3]);
    const withImp = cExportFiles(p);
    expect(withImp.map((f) => f.name)).toContain('Isamp.raw');
    expect(Array.from(withImp.find((f) => f.name === 'Isamp.raw')!.bytes)).toEqual([1, 1, 1]); // delta-coded
    const zip = cExportZip(p);
    expect(zip[0]).toBe(0x50); expect(zip[1]).toBe(0x4b);
  });

  it('synthnodes.h credits Virgill and says what changed for V1.5', () => {
    const sn = new TextDecoder().decode(cExportFiles(emptyPatch()).find((f) => f.name === 'synthnodes.h')!.bytes);
    expect(sn).toContain('Virgill');
    expect(sn).toContain('AmigaKlang V1.5');
  });
});
