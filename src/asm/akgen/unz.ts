// aklang2asm 1.23 `-unz` helpers (Program.cs UnzHeaderCode 2717, UnzLength 2777,
// UnzMap 2787, UnzVarsCode 2836, UnzGeneratorsCode 2873): 16-bit samples, one routine
// per instrument, variables and sample addresses in Platon42's UNZ player structure.

import type { AkGenState } from './state';
import { dividerCode, toHex8 } from './helpers';

/** Program.cs UnzHeaderCode: the interface comment, the equs, `ak_delta_decode_extsamples`. */
export function unzHeaderCode(st: AkGenState): string {
  let e = '';
  e += '; Option -unz: 16 bit samples (signed words), one routine per instrument.\n';
  e += "; Call 'ak_generate_instrument_N' with the following registers set:\n";
  e += '; a0 = Address of the sample of this instrument (2 bytes per sample, see AK_SamLengths)\n';
  e += '; a1 = %LARGEBUFFSIZE% Bytes Temporary Work Buffer Address (need not be cleared)\n';
  e += '; a6 = Player data: pd_VirtInstTable (addresses of the 31 samples), pd_ExtSampleTable\n';
  e += ';      (addresses of the ' + st.externalSlots + ' external samples) and the variables at the end of this file\n';
  e += '; d0-d7/a0/a1/a3/a4 are changed, a2/a5/a6 are not used. A routine reads the samples\n';
  e += '; it depends on (see AK_SampleGenerators): they have to be rendered before it.\n';
  e += "; Call 'ak_delta_decode_extsamples' once with a0 = External Samples Address.\n";
  e += ';\n';
  if (st.externalSampleTotalLength > 0) {
    e += '; External samples (offset in the block of AK_EXT_SMP_LEN bytes):\n';
    let deltaOff = 0;
    let adpcmOff = st.externalDeltaLength;
    for (let i = 0; i < st.externalSampleLengthInt.length; i++) {
      const n = st.externalSampleLengthInt[i]!;
      if (n === 0) continue;
      const adpcm = st.externalSampleAdpcm[i]!;
      const bytes = adpcm ? Math.trunc((n + 1) / 2) : n;
      e += '; ' + (i + 1) + ': offset ' + (adpcm ? adpcmOff : deltaOff) + ', ' + bytes + ' bytes'
        + (adpcm ? ' (4 bit ADPCM, ' + n + ' samples)' : '') + '\n';
      if (adpcm) adpcmOff += bytes;
      else deltaOff += bytes;
    }
    e += ';\n';
  }
  e += dividerCode();
  e += '\n';
  e += 'AK_TMP_MEMORY_SIZE\t\tequ %LARGEBUFFSIZE%\n';
  e += '\n';
  e += 'AK_EXT_SMP_LEN\t\t\tequ ' + st.externalSampleTotalLength + '\n';
  e += 'AK_VERSION\t\t\t\tequ 123\n';
  e += 'AK_16BIT\t\t\t\tequ 1\t\t; 16 bit samples (signed words)\n';
  e += '\n';
  e += 'ak_delta_decode_extsamples:\n';
  if (st.externalDeltaLength > 0) {
    e += '\t\t\t\t; Convert external samples from stored deltas\n';
    e += st.externalAdpcm
      ? '\t\t\t\tmove.w\t#' + st.externalDeltaLength + '-1,d7\n'
      : '\t\t\t\tmove.w\t#AK_EXT_SMP_LEN-1,d7\n';
    e += '\t\t\t\tmoveq\t#0,d0\n';
    e += '.DeltaLoop\t\tadd.b\t(a0),d0\n';
    e += '\t\t\t\tmove.b\td0,(a0)+\n';
    e += '\t\t\t\tdbra\td7,.DeltaLoop\n';
  }
  e += '\t\t\t\trts\n';
  return e + '\n';
}

/** Program.cs UnzLength: the length at byte offset `offset` (4 per entry), 0 past the end. */
function unzLength(lengths: number[], offset: string): number {
  const i = Math.trunc(Number.parseInt(offset, 10) / 4);
  return i >= lengths.length ? 0 : lengths[i]!;
}

// .NET `\w` (letters, marks, digits, connectors) — the lookarounds of UnzMap use it.
const W = '[\\p{L}\\p{Mn}\\p{Nd}\\p{Pc}]';
const RE_A23 = new RegExp(`(?<![${W.slice(1, -1)}$.])a[23](?!${W})`, 'u');
const RE_A6 = new RegExp(`(?<![${W.slice(1, -1)}$.])a6(?!${W})`, 'gu');
const RE_A5 = new RegExp(`(?<![${W.slice(1, -1)}$.])a5(?!${W})`, 'gu');

/**
 * Program.cs UnzMap: drop the AK_USE_PROGRESS blocks, move a6 → a3 and a5 → a6 (the player
 * data), and map the variables onto the player structure (sample addresses → pd_VirtInstTable /
 * pd_ExtSampleTable, lengths → immediates). Throws where 1.23 throws (InvalidOperationException).
 */
export function unzMap(st: AkGenState, code: string): string {
  const out: string[] = [];
  let depth = 0;
  for (const line of code.split('\n')) {
    let text = line;
    const t = text.trim();
    if (depth > 0) {
      if (t.startsWith('ifne') || t.startsWith('ifeq')) depth++;
      else if (t === 'endif') depth--;
      continue;
    }
    if (t.startsWith('ifne') && t.endsWith('AK_USE_PROGRESS')) {
      depth = 1;
      continue;
    }
    if (!t.startsWith(';')) {
      if (RE_A23.test(text)) throw new Error('-unz: a2/a3 is used by the generated code: ' + t);
      text = text.replace(RE_A6, 'a3');
      text = text.replace(RE_A5, 'a6');
      text = text.replace(/^(\s*)move\.l\tAK_SmpAddr\+(\d+)\+4\(a6\),(a\d)$/u, (_m, ws: string, off: string, reg: string) =>
        ws + 'move.l\tAK_SmpAddr+' + off + '(a6),' + reg + '\n' + ws + 'add.l\t#' + unzLength(st.instrumentLengthInt, off) * 2 + ',' + reg);
      text = text.replace(/AK_SmpAddr\+(\d+)\(a6\)/gu, (_m, off: string) => 'pd_VirtInstTable+' + Math.trunc(Number.parseInt(off, 10) / 4) + '*4(a6)');
      text = text.replace(/AK_ExtSmpAddr\+(\d+)\(a6\)/gu, (_m, off: string) => 'pd_ExtSampleTable+' + Math.trunc(Number.parseInt(off, 10) / 4) + '*4(a6)');
      text = text.replace(/AK_SmpLen\+(\d+)\(a6\)/gu, (_m, off: string) => '#' + unzLength(st.instrumentLengthInt, off));
      text = text.replace(/AK_ExtSmpLen\+(\d+)\(a6\)/gu, (_m, off: string) => '#' + unzLength(st.externalSampleLengthInt, off));
      if (text.includes('AK_SmpAddr') || text.includes('AK_SmpLen') || text.includes('AK_ExtSmp')) {
        throw new Error('-unz: not mapped: ' + t);
      }
    }
    out.push(text);
  }
  return out.join('\n');
}

/** Program.cs UnzVarsCode: the rs offsets, the `IF 0` player-structure block, `AK_SamLengths`. */
export function unzVarsCode(st: AkGenState): string {
  let e = '';
  e += '\t\t\t\trsreset\n';
  e += 'AK_LPF\t\t\trs.w\t1\n';
  e += 'AK_HPF\t\t\trs.w\t1\n';
  e += 'AK_BPF\t\t\trs.w\t1\n';
  e += '\t\t\t\trsreset\n';
  e += 'AK_CHORD1\t\trs.l\t1\n';
  e += 'AK_CHORD2\t\trs.l\t1\n';
  e += 'AK_CHORD3\t\trs.l\t1\n';
  e += '\n';
  e += '; The player data (a6) holds pd_VirtInstTable (rs.l 31), pd_ExtSampleTable (rs.l ' + st.externalSlots + ') and\n';
  e += '; these variables.' + (st.usedNoise ? ' AK_NoiseSeeds start with $67452301, $efcdab89, $00000000.' : '') + '\n';
  e += '\t\t\t\tIF\t0\t; move to pd structure!\n';
  if (st.usedNoise) e += 'AK_NoiseSeeds\trs.l\t3\n';
  e += 'AK_OpInstance\trs.w    %MAXWORDINSTANCES%\n';
  e += 'AK_EnvDValue\trs.l\t%MAXENVDINSTANCES%\n';
  e += '\t\t\t\tENDC\n';
  e += '\n';
  e += 'AK_SamLengths:\n';
  for (let i = 0; i < 31; i++) {
    const n = i < st.instrumentLengthInt.length ? st.instrumentLengthInt[i]! : 0;
    e += '\t\t\t\tdc.l\t$' + toHex8(n) + '*2\t\t; Instrument ' + (i + 1) + ' Length \n';
  }
  for (let j = 0; j < st.externalSlots; j++) {
    const n = j < st.externalSampleLengthInt.length ? st.externalSampleLengthInt[j]! : 0;
    e += '\t\t\t\tdc.l\t$' + toHex8(n) + '*2\t\t; External Sample ' + (j + 1) + ' Length \n';
  }
  return e;
}

/** Program.cs UnzGeneratorsCode: the `AK_SampleGenerators` template (`IF 0 … ENDC`). */
export function unzGeneratorsCode(st: AkGenState): string {
  let e = '';
  e += '\t\t\t\tIF\t0\t; copy to where you want to have it!\n';
  e += 'AK_SampleGenerators:\n';
  for (const n of st.unzInstruments) {
    e += '\t\t\t\tdc.w\t' + n + ',ak_generate_instrument_' + n + '-AK_SampleGenerators';
    const deps = st.unzDepends.get(n)!;
    if (deps.length > 0) e += '\t; Depending on ' + deps.join(', ');
    e += '\n';
  }
  for (let i = 0; i < st.unzInstruments.length; i += 8) {
    e += '\t\t\t\tdc.w\t' + st.unzInstruments.slice(i, i + 8).map((n) => String(-n)).join(',') + '\n';
  }
  e += '\t\t\t\tdc.w\t0\n';
  return e + '\t\t\t\tENDC\n';
}
