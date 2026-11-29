// The dan-script (`script.txt`) that aklang2asm consumes — a direct port of
// AmigaKlang V1.5 `ExeCreator.BuildScript` (AmigaKlang.Core/ExeCreator.cs).
// Verified line-for-line against the real V1.5 by tests/codegen/dan-script-v15.test.ts.
import type { Patch, Slot } from '../patch/types';
import { diskSlots } from '../fileio/disk-slots';
import { usesAdpcm, usesImportExtensions } from '../patch/queries';
import { compactFormula } from '../dsp/bytebeat';
import { mixerPattern, patternEvents, rowLength } from '../dsp/sequencer';

/** V1.5 `Functions.FunctionText` (27 entries; 17/20/22 emit their own form). */
export const OPNAME: readonly string[] = [
  '', 'vol', 'osc_saw', 'osc_tri', 'osc_sine', 'osc_pulse', 'osc_noise', 'enva', 'envd', 'add',
  'mul', 'dly_cyc', 'cmb_flt_n', 'reverb', 'ctrl', 'sv_flt_n', 'distortion', '', 'chordgen', 'sh',
  '', 'onepole_flt', '', 'adsr', 'vocoder', 'samplemixer', 'bytebeat',
];

const VARTEXT = ['', 'v1', 'v2', 'v3', 'v4'] as const;
const v = (n: number): string => VARTEXT[n] ?? '';
/** V1.5 `VarOr(select, value)`: the literal when select <= 0, else the variable name. */
const varOr = (select: number, value: number): string => (select <= 0 ? String(value) : v(select));

/** (max index with sampleLength>2) + 1 — V1.5 `Patch.HighestInstrument`. */
export function highestInstrument(patch: Patch): number {
  let hi = 0;
  for (let i = 0; i < 31; i++) {
    if ((patch.instruments[i]?.sampleLength ?? 0) > 2) hi = i;
  }
  return hi + 1;
}

/** V1.5 `Renderer.AdsrParams` → the 7 numbers written for `adsr(...)`. */
export function adsrArgs(slot: Slot, k: number, sampleLength: number): string {
  const num = (slot.val2Value << 8) + 1;
  const num2 = (slot.val1Value << 8) + 1;
  const num3 = (slot.freqVal << 8) + 1;
  const sustainLength = sampleLength - num - num2 - num3;
  const b = slot.gainVal & 0xff;
  const num4 = ((slot.widthVal << 8) << 16) >> 16; // (short)(widthVal << 8)
  const peak = (32767 * b) << 1;
  const sustainLevel = (num4 * b) << 1;
  const attack = Math.trunc(peak / num);
  const decay = Math.trunc((peak - sustainLevel) / num2);
  const release = Math.trunc(sustainLevel / num3);
  return `${k}, ${attack}, ${decay}, ${sustainLevel}, ${sustainLength}, ${release}, ${peak}`;
}

/** V1.5 BuildScript case 25: `slot, rowLength, n` then `row, track, source, step, volume` per note. */
function mixerArgs(patch: Patch, j: number, s: Slot, k: number): string {
  const pattern = patch.patterns[mixerPattern(s.gainVal)]!;
  const events = patternEvents(pattern, j);
  let out = `${k}, ${rowLength(pattern.speed)}, ${events.length}`;
  for (const e of events) out += `, ${e.row}, ${e.track}, ${e.source}, ${e.step}, ${e.volume}`;
  return out;
}

/** Arguments of one slot statement, or null when V1.5 writes no statement. */
function slotArgs(s: Slot, k: number, sampleLength: number): string | null {
  const gain = varOr(s.gain, s.gainVal);
  const freq = varOr(s.freq, s.freqVal);
  const val2 = varOr(s.val2, s.val2Value);
  switch (s.fn) {
    case 1: case 16: return `${v(s.val1)}, ${gain}`;
    case 2: case 3: case 4: return `${k}, ${freq}, ${gain}`;
    case 5: return `${k}, ${freq}, ${gain}, ${varOr(s.width, s.widthVal)}`;
    case 6: return gain;
    case 7: return `${k}, ${s.val1Value}, 0, ${gain}`;
    case 8: return `${k}, ${s.val1Value}, ${s.val2Value}, ${gain}`;
    case 9: case 10: return `${v(s.val1)}, ${val2}`;
    case 11: return `${k}, ${v(s.val1)}, ${freq}, ${gain}`;
    case 12: return `${k}, ${v(s.val1)}, ${freq}, ${val2}, ${gain}`;
    case 13: return `${v(s.val1)}, ${val2}, ${gain}`;
    case 14: return v(s.val1);
    case 15: return `${k}, ${v(s.val1)}, ${freq}, ${val2}, ${s.gain}`;
    case 18: return `${k}, ${s.gain}, ${s.freq}, ${s.width}, ${s.val1}, ${val2}`;
    case 19: return `${k}, ${v(s.val1)}, ${gain}`;
    case 21: return `${k}, ${v(s.val1)}, ${freq}, ${s.gain}`;
    case 23: return adsrArgs(s, k, sampleLength);
    case 26: return `${gain}, ${compactFormula(s.formula)}`;
    default: return null;
  }
}

/** V1.5 `CloneTransposed`: a transpose variable, or a non-zero literal. */
const cloneTransposed = (s: Slot): boolean => (s.freq <= 0 ? s.freqVal !== 0 : true);

/**
 * Dan-script (`script.txt`): an imports line (8 lengths, or 12 when V1.5's
 * import extensions are in use; an ADPCM slot's length carries an `a`), then per instrument up to the
 * highest one a `$ name, sampleLen, loopOffset, loopLength, Y|N` header (Y iff
 * a loop generator sits in slot 16), `#`, one `vN = op(args);` per slot, and a
 * blank line.
 */
export function emitDanScript(patch: Patch): string {
  const n = usesImportExtensions(patch) ? 12 : 8;
  const imports = Array.from({ length: n },
    (_, j) => `${patch.importedSamples[j]?.data.length ?? 0}${usesAdpcm(patch, j) ? 'a' : ''}`);
  let s = imports.join(', ') + '\r\n';
  const highest = highestInstrument(patch);
  for (let j = 0; j < highest; j++) {
    const ins = patch.instruments[j]!;
    const slots = diskSlots(ins); // loop generator in slot 16, like the saved file
    const loopGen = slots[15]?.fn === 22 ? 'Y' : 'N';
    s += `$ ${ins.name}, ${ins.sampleLength}, ${ins.loopOffset}, ${ins.loopLength}, ${loopGen}\r\n#\r\n`;
    for (let k = 0; k < 16; k++) {
      const slot = slots[k];
      if (!slot || slot.outVar === 0 || slot.fn === 22) continue;
      const out = `${v(slot.outVar)} = ${OPNAME[slot.fn] ?? ''}`;
      if (slot.fn === 17) {
        const kind = slot.gainVal === 0 ? 'clone' : 'clone_reverse';
        s += `${out}${kind}(smp,${slot.gain}, ${slot.val2Value}`;
        if (cloneTransposed(slot)) s += `, ${varOr(slot.freq, slot.freqVal)}`;
        s += ');\r\n';
        continue;
      }
      if (slot.fn === 20) {
        s += `${out}imported_sample(smp,${slot.gain});\r\n`;
        continue;
      }
      const args = slot.fn === 25 ? mixerArgs(patch, j, slot, k) : slotArgs(slot, k, ins.sampleLength);
      if (args === null) {
        throw new Error(`unsupported op fn=${slot.fn} (instrument ${j + 1}, slot ${k + 1})`);
      }
      s += `${out}(${args});\r\n`;
    }
    s += '\r\n';
  }
  return s;
}
