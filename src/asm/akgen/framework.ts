// Framework — ports Aklang2Asm's Main scaffolding (Program.cs 76-465) EXCEPT
// the per-op dispatch (which lives in ops.ts), plus ClearVarsCode (1784) and
// VarsCode (1742). The per-instrument loop calls back into a dispatch hook.

import type { AkGenState } from './state';
import { dividerCode, toHex8 } from './helpers';
import { loopGenerator } from './ops';
import { unzHeaderCode, unzMap, unzVarsCode, unzGeneratorsCode } from './unz';

/** A parsed instrument from the dan-script. */
export interface ParsedInstrument {
  /** [name, length, repeatOffset, repeatLength, loop] */
  header: string[];
  /** op statements (the `vN = op(args)` text), empties removed. */
  statements: string[];
}

/** Hook that emits the body of one op statement. */
export type DispatchHook = (st: AkGenState, stmt: string) => string;

/** aklang2asm 1.23 AdpcmCode: `AK_AdpcmNext`, the decoder step for an ADPCM
 *  imported sample (state at a6: value, step - 127), appended after
 *  `AK_ResetVars` when an ADPCM import is read. */
function adpcmCode(): string {
  return 'AK_AdpcmNext:\n' +
    '\t\t\t\tmove.l\td7,d4\n' +
    '\t\t\t\tlsr.l\t#1,d4\n' +
    '\t\t\t\tmove.b\t(a4,d4.l),d4\n' +
    '\t\t\t\tbtst\t#0,d7\n' +
    '\t\t\t\tbne.s\t.AdpcmLo\n' +
    '\t\t\t\tlsr.b\t#4,d4\n' +
    '.AdpcmLo\t\tmoveq\t#7,d6\n' +
    '\t\t\t\tand.w\td4,d6\n' +
    '\t\t\t\tmove.w\t2(a6),d5\n' +
    '\t\t\t\tadd.w\t#127,d5\n' +
    '\t\t\t\tadd.w\td6,d6\n' +
    '\t\t\t\taddq.w\t#1,d6\n' +
    '\t\t\t\tmulu\td5,d6\n' +
    '\t\t\t\tlsr.l\t#3,d6\n' +
    '\t\t\t\tbtst\t#3,d4\n' +
    '\t\t\t\tbeq.s\t.AdpcmPos\n' +
    '\t\t\t\tneg.l\td6\n' +
    '.AdpcmPos\t\tmove.w\t(a6),a4\n' +
    '\t\t\t\tadd.l\ta4,d6\n' +
    '\t\t\t\tcmp.l\t#32767,d6\n' +
    '\t\t\t\tble.s\t.AdpcmNoMax\n' +
    '\t\t\t\tmove.w\t#32767,d6\n' +
    '\t\t\t\tbra.s\t.AdpcmValue\n' +
    '.AdpcmNoMax\t\tcmp.l\t#-32768,d6\n' +
    '\t\t\t\tbge.s\t.AdpcmValue\n' +
    '\t\t\t\tmove.w\t#-32768,d6\n' +
    '.AdpcmValue\t\tmove.w\td6,(a6)\n' +
    '\t\t\t\tand.w\t#7,d4\n' +
    '\t\t\t\tmove.b\t.AdpcmSteps(pc,d4.w),d4\n' +
    '\t\t\t\tmulu\td4,d5\n' +
    '\t\t\t\tlsr.l\t#6,d5\n' +
    '\t\t\t\tcmp.l\t#24576,d5\n' +
    '\t\t\t\tbls.s\t.AdpcmNoStepMax\n' +
    '\t\t\t\tmove.w\t#24576,d5\n' +
    '.AdpcmNoStepMax\tcmp.w\t#127,d5\n' +
    '\t\t\t\tbhs.s\t.AdpcmStepOk\n' +
    '\t\t\t\tmoveq\t#127,d5\n' +
    '.AdpcmStepOk\tsub.w\t#127,d5\n' +
    '\t\t\t\tmove.w\td5,2(a6)\n' +
    '\t\t\t\trts\n' +
    '.AdpcmSteps\t\tdc.b\t57,57,57,57,77,102,128,153\n' +
    '\n';
}

/** Program.cs ClearVarsCode 1784 (label `AK_ResetVars`). */
function clearVarsCode(st: AkGenState): string {
  let empty = '';
  empty += 'AK_ResetVars:\n';
  empty += '\t\t\t\tmoveq   #0,d1\n';
  empty += '\t\t\t\tmoveq   #0,d2\n';
  empty += '\t\t\t\tmoveq   #0,d3\n';
  if (st.maxLargeBufferInstance > 0) {
    empty += '\t\t\t\tmove.w  d0,d7\n';
    empty += '\t\t\t\tbeq.s\t.NoClearDelay\n';
    empty += '\t\t\t\tlsl.w\t#8,d7\n';
    empty += '\t\t\t\tsubq.w\t#1,d7\n';
    empty += '\t\t\t\tmove.l  a1,a6\n';
    empty += '.ClearDelayLoop\n';
    empty += '\t\t\t\tmove.l  d1,(a6)+\n';
    empty += '\t\t\t\tmove.l  d1,(a6)+\n';
    empty += '\t\t\t\tmove.l  d1,(a6)+\n';
    empty += '\t\t\t\tmove.l  d1,(a6)+\n';
    empty += '\t\t\t\tdbra\td7,.ClearDelayLoop\n';
    empty += '.NoClearDelay\n';
  }
  empty += '\t\t\t\tmoveq   #0,d0\n';
  if (st.maxWordInstance > 0 || st.maxEnvdInstance > 0) {
    empty += '\t\t\t\tlea\t\tAK_OpInstance(a5),a6\n';
  }
  if (st.maxWordInstance > 0) {
    for (let i = 0; i < Math.floor(st.maxWordInstance / 2); i++) {
      empty += '\t\t\t\tmove.l\td0,(a6)+\n';
    }
  }
  if (st.maxEnvdInstance > 0) {
    if (st.maxEnvdInstance === 1) {
      empty += '\t\t\t\tmove.l  #32767<<16,(a6)+\n';
    } else {
      empty += '\t\t\t\tmove.l  #32767<<16,d6\n';
      for (let j = 0; j < st.maxEnvdInstance; j++) {
        empty += '\t\t\t\tmove.l\td6,(a6)+\n';
      }
    }
  }
  return empty + '\t\t\t\trts\n';
}

/** Program.cs VarsCode 1742 (label `AK_Vars`). */
function varsCode(st: AkGenState): string {
  let empty = '';
  empty += '\t\t\t\trsreset\n';
  empty += 'AK_LPF\t\t\trs.w\t1\n';
  empty += 'AK_HPF\t\t\trs.w\t1\n';
  empty += 'AK_BPF\t\t\trs.w\t1\n';
  empty += '\t\t\t\trsreset\n';
  empty += 'AK_CHORD1\t\trs.l\t1\n';
  empty += 'AK_CHORD2\t\trs.l\t1\n';
  empty += 'AK_CHORD3\t\trs.l\t1\n';
  empty += '\t\t\t\trsreset\n';
  empty += 'AK_SmpLen\t\trs.l\t31\n';
  empty += 'AK_ExtSmpLen\trs.l\t' + st.externalSlots + '\n';
  if (st.usedNoise) {
    empty += 'AK_NoiseSeeds\trs.l\t3\n';
  }
  empty += 'AK_SmpAddr\t\trs.l\t31\n';
  empty += 'AK_ExtSmpAddr\trs.l\t' + st.externalSlots + '\n';
  empty += 'AK_OpInstance\trs.w    %MAXWORDINSTANCES%\n';
  empty += 'AK_EnvDValue\trs.l\t%MAXENVDINSTANCES%\n';
  empty += 'AK_VarSize\t\trs.w\t0\n';
  empty += '\n';
  empty += 'AK_Vars:\n';
  for (let i = 0; i < 31; i++) {
    if (i >= st.instrumentLength.length) {
      empty += '\t\t\t\tdc.l\t$00000000\t\t; Instrument ' + (i + 1) + ' Length \n';
    } else {
      empty += '\t\t\t\tdc.l\t$' + toHex8(st.instrumentLengthInt[i]!) + '\t\t; Instrument ' + (i + 1) + ' Length \n';
    }
  }
  for (let j = 0; j < st.externalSlots; j++) {
    if (j >= st.externalSampleLength.length) {
      empty += '\t\t\t\tdc.l\t$00000000\t\t; External Sample ' + (j + 1) + ' Length \n';
    } else {
      empty += '\t\t\t\tdc.l\t$' + toHex8(st.externalSampleLengthInt[j]!) + '\t\t; External Sample ' + (j + 1) + ' Length \n';
    }
  }
  if (st.usedNoise) {
    empty += '\t\t\t\tdc.l\t$67452301\t\t; AK_NoiseSeed1\n';
    empty += '\t\t\t\tdc.l\t$efcdab89\t\t; AK_NoiseSeed2\n';
    empty += '\t\t\t\tdc.l\t$00000000\t\t; AK_NoiseSeed3\n';
  }
  return empty + '\t\t\t\tds.b\tAK_VarSize-AK_SmpAddr\n';
}

/**
 * Emit the whole assembly. `parsed` are the parsed instruments (in order);
 * `dispatch` emits each op body and is responsible for instance bookkeeping.
 */
export function emitFramework(
  st: AkGenState,
  parsed: ParsedInstrument[],
  dispatch: DispatchHook,
): string {
  let empty = '';
  empty += dividerCode();
  empty += ';\n';
  empty += "; Generated with Aklang2Asm V1.23, by Dan/Lemon. 2021-2024.\n";
  empty += ";\n";
  empty += "; Based on Alcatraz Amigaklang rendering core. (c) Jochen 'Virgill' Feldkötter 2020.\n";
  empty += ";\n";
  empty += "; What's new in V1.1?\n";
  empty += "; - Instance offsets fixed in ADSR operator\n";
  empty += "; - Incorrect shift direction fixed in OnePoleFilter operator\n";
  empty += "; - Loop Generator now correctly interleaved with instrument generation\n";
  empty += "; - Fine progress includes loop generation, and new AK_FINE_PROGRESS_LEN added\n";
  empty += "; - Reverb large buffer instance offsets were wrong, causing potential buffer overrun\n";
  empty += ";\n";
  empty += "; What's new in V1.11?\n";
  empty += "; - Added value clamping to mode 1 of one-pole filter\n";
  empty += ";\n";
  empty += "; What's new in V1.12?\n";
  empty += "; - Clone sample: optional transpose (-32768..32767 = -1..+1 octave, immediate or V1-V4)\n";
  empty += ";\n";
  empty += "; What's new in V1.13?\n";
  empty += "; - Sample mixer: plays a 4 track pattern of other instruments into a sample\n";
  empty += ";\n";
  empty += "; What's new in V1.14?\n";
  empty += "; - Loop generator: the loop may be longer than the part in front of it (crossfade =\n";
  empty += ";   min(repeat length, repeat offset)), constant step instead of divs (no overflow below 257)\n";
  empty += ";\n";
  empty += "; What's new in V1.15?\n";
  empty += "; - Up to 12 external samples; \"<length>a\" in the script = 4 bit ADPCM (Yamaha style),\n";
  empty += ";   stored after the delta samples and decoded while imported_sample plays it\n";
  empty += ";\n";
  empty += "; What's new in V1.16?\n";
  empty += "; - AK_TMP_LEN: size of the temporary work buffer (a1)\n";
  empty += "; - Option -e (early play): the first word of each sample is cleared right after it is\n";
  empty += ";   rendered, so a player can start before all samples are rendered\n";
  empty += ";\n";
  empty += "; What's new in V1.17?\n";
  empty += "; - bytebeat(gain, formula): an unsigned 16 bit formula over t (the sample number) makes\n";
  empty += ";   the sample, the low byte of the result is played (experimental)\n";
  empty += "; - AK_VERSION (117) for players that need a minimum version; unknown operators give a warning\n";
  empty += ";\n";
  empty += "; What's new in V1.18?\n";
  empty += "; - Option -16: AK_Generate renders 16 bit samples (signed words, AK_16BIT equ 1). The\n";
  empty += ";   sample buffer is twice as large (AK_SMP_LEN), clone, chord generator, sample mixer and\n";
  empty += ";   loop generator work on the 16 bit samples, the first word of a sample is not cleared.\n";
  empty += ";   External samples stay 8 bit. Lengths (AK_SmpLen, progress) count samples in both modes.\n";
  empty += ";\n";
  empty += "; What's new in V1.19?\n";
  empty += "; - Option -unz: 16 bit samples for the UNZ player of Platon42: one routine per instrument\n";
  empty += ";   (ak_generate_instrument_N), variables and sample addresses in the structure of the player\n";
  empty += ";\n";
  empty += "; What's new in V1.20?\n";
  empty += "; - 16 bit samples (-16, -unz): an ADPCM imported sample is the 16 bit value of the decoder\n";
  empty += ";   (the 8 bit code takes its high byte as before)\n";
  empty += ";\n";
  empty += "; What's new in V1.22?\n";
  empty += "; - Option -arm: ARM code for the Acorn Archimedes (a port of akp2arc.py by kieran/Bitshifters)\n";
  empty += ";\n";
  empty += "; What's new in V1.21?\n";
  empty += "; - Chord generator: a voice that has passed the end of the source sample is silent (it read\n";
  empty += ";   the memory behind the sample, i.e. the next instrument). -unz did that already.\n";
  empty += ";\n";
  empty += "; What's new in V1.23?\n";
  empty += "; - Delay with a gain of 1, 2, 4 ... 64: the shift wrote 'asr.w #n,@d4' (thanks Platon42)\n";
  empty += "; - Chord generator: the end check of V1.21 only for the voices that can reach the end of\n";
  empty += ";   their source (known from the lengths); 16 bit: shorter limit to a word\n";
  empty += ";\n";
  if (st.unz) {
    empty += unzHeaderCode(st);
  } else {
    empty += "; Call 'AK_Generate' with the following registers set:\n";
    empty += '; a0 = Sample Buffer Start Address (AK_SMP_LEN bytes)\n';
    empty += '; a1 = %LARGEBUFFSIZE% Bytes Temporary Work Buffer Address (can be freed after sample rendering complete)\n';
    empty += '; a2 = External Samples Address (need not be in chip memory, and can be freed after sample rendering complete)\n';
    empty += '; a3 = Rendering Progress Address (2 modes available... see below)\n';
    empty += ';\n';
    empty += '; AK_FINE_PROGRESS equ 0 = rendering progress as a byte (current instrument number)\n';
    empty += '; AK_FINE_PROGRESS equ 1 = rendering progress as a long (current sample byte)\n';
    empty += ';\n';
    empty += dividerCode();
    empty += '\n';
    empty += 'AK_USE_PROGRESS\t\t\tequ ' + (st.useProgress ? '1' : '0') + '\n';
    empty += 'AK_FINE_PROGRESS\t\tequ ' + (st.useFineProgress ? '1' : '0') + '\n';
    empty += 'AK_FINE_PROGRESS_LEN\tequ %FINEPROGRESSLEN%\n';
    empty += 'AK_SMP_LEN\t\t\t\tequ %SAMPLESIZE%\n';
    empty += 'AK_EXT_SMP_LEN\t\t\tequ ' + st.externalSampleTotalLength + '\n';
    empty += 'AK_TMP_LEN\t\t\t\tequ %LARGEBUFFSIZE%\n';
    empty += 'AK_VERSION\t\t\t\tequ 123\n';
    empty += 'AK_16BIT\t\t\t\tequ ' + (st.wide ? '1' : '0') + '\t\t; 1 = 16 bit samples (signed words)\n';
    empty += '\n';
    empty += 'AK_Generate:\n';
    empty += '\n';
    empty += '\t\t\t\tlea\t\tAK_Vars(pc),a5\n';
    empty += '\n';
    empty += '\t\t\t\tifne\tAK_USE_PROGRESS\n';
    empty += '\t\t\t\t\tifeq\tAK_FINE_PROGRESS\n';
    empty += '\t\t\t\t\t\tmove.b\t#-1,(a3)\n';
    empty += '\t\t\t\t\telse\n';
    empty += '\t\t\t\t\t\tmove.l\t#0,(a3)\n';
    empty += '\t\t\t\t\tendif\n';
    empty += '\t\t\t\tendif\n';
    empty += '\n';
    empty += '\t\t\t\t; Create sample & external sample base addresses\n';
    empty += '\t\t\t\tlea\t\tAK_SmpLen(a5),a6\n';
    empty += '\t\t\t\tlea\t\tAK_SmpAddr(a5),a4\n';
    empty += '\t\t\t\tmove.l\ta0,d0\n';
    empty += '\t\t\t\tmoveq\t#31-1,d7\n';
    empty += '.SmpAdrLoop\t\tmove.l\td0,(a4)+\n';
    if (st.wide) empty += '\t\t\t\tadd.l\t(a6),d0\t\t\t; 16 bit: two bytes per sample\n';
    empty += '\t\t\t\tadd.l\t(a6)+,d0\n';
    empty += '\t\t\t\tdbra\td7,.SmpAdrLoop\n';
    if (!st.externalAdpcm) {
      empty += '\t\t\t\tmove.l\ta2,d0\n';
      empty += '\t\t\t\tmoveq\t#' + st.externalSlots + '-1,d7\n';
      empty += '.ExtSmpAdrLoop\tmove.l\td0,(a4)+\n';
      empty += '\t\t\t\tadd.l\t(a6)+,d0\n';
      empty += '\t\t\t\tdbra\td7,.ExtSmpAdrLoop\n';
    } else {
      // Main 355-383: the external data is the delta-coded slots first, then the
      // ADPCM blobs, so each used slot gets its own address.
      let deltaOff = 0;
      let adpcmOff = st.externalDeltaLength;
      for (let k = 0; k < st.externalSampleLengthInt.length; k++) {
        const n = st.externalSampleLengthInt[k]!;
        if (n === 0) continue;
        const off = st.externalSampleAdpcm[k] ? adpcmOff : deltaOff;
        if (st.externalSampleAdpcm[k]) adpcmOff += Math.trunc((n + 1) / 2);
        else deltaOff += n;
        if (off < 32768) {
          empty += '\t\t\t\tlea\t\t' + off + '(a2),a6\n';
        } else {
          empty += '\t\t\t\tmove.l\ta2,a6\n';
          empty += '\t\t\t\tadd.l\t#' + off + ',a6\n';
        }
        empty += '\t\t\t\tmove.l\ta6,AK_ExtSmpAddr+' + k * 4 + '(a5)\n';
      }
    }
    empty += '\n';
    if (st.externalDeltaLength > 0) {
      empty += '\t\t\t\t; Convert external samples from stored deltas\n';
      empty += '\t\t\t\tmove.l\ta2,a6\n';
      empty += st.externalAdpcm
        ? '\t\t\t\tmove.w\t#' + st.externalDeltaLength + '-1,d7\n'
        : '\t\t\t\tmove.w\t#AK_EXT_SMP_LEN-1,d7\n';
      empty += '\t\t\t\tmoveq\t#0,d0\n';
      empty += '.DeltaLoop\t\tadd.b\t(a6),d0\n';
      empty += '\t\t\t\tmove.b\td0,(a6)+\n';
      empty += '\t\t\t\tdbra\td7,.DeltaLoop\n';
      empty += '\n';
    }
  }

  for (let j = 0; j < parsed.length; j++) {
    const { header, statements } = parsed[j]!;
    st.instrumentName.push(header[0]!);
    st.instrumentLength.push(header[1]!);
    st.instrumentLengthInt.push(parseInt(header[1]!, 10));
    st.sampleTotalLength += parseInt(header[1]!, 10);
    st.fineProgressLength += parseInt(header[1]!, 10);
    st.instrumentRepeatOffset.push(header[2]!);
    st.instrumentRepeatLength.push(header[3]!);
    st.instrumentLoop.push(header[4]!);

    // Main: under -unz an instrument without operators gets no routine and length 0.
    if (statements.length === 0 && st.unz) {
      st.instrumentLengthInt[j] = 0;
      continue;
    }
    if (statements.length === 0) {
      empty += dividerCode();
      empty += '; Empty Instrument\n';
      empty += dividerCode();
      empty += '\n';
      const num3 = parseInt(st.instrumentLength[j]!, 10);
      if (num3 !== 0) {
        const bytes = st.wide ? num3 * 2 : num3;
        if (bytes <= 8) {
          empty += '\t\t\t\taddq.w\t#' + bytes + ',a0\n';
        } else if (bytes > 32767) {
          empty += '\t\t\t\tadd.l\t#' + bytes + ',a0\n';
        } else {
          empty += '\t\t\t\tlea\t\t' + bytes + '(a0),a0\n';
        }
        if (num3 <= 8) {
          empty += '\t\t\t\tifne\tAK_USE_PROGRESS\n';
          empty += '\t\t\t\t\tifeq\tAK_FINE_PROGRESS\n';
          empty += '\t\t\t\t\t\taddq.b\t#1,(a3)\n';
          empty += '\t\t\t\t\telse\n';
          empty += '\t\t\t\t\t\taddq.l\t#' + st.instrumentLength[j] + ',(a3)\n';
          empty += '\t\t\t\t\tendif\n';
          empty += '\t\t\t\tendif\n';
        } else {
          empty += '\t\t\t\tifne\tAK_USE_PROGRESS\n';
          empty += '\t\t\t\t\tifeq\tAK_FINE_PROGRESS\n';
          empty += '\t\t\t\t\t\taddq.b\t#1,(a3)\n';
          empty += '\t\t\t\t\telse\n';
          empty += '\t\t\t\t\t\tadd.l\t#' + st.instrumentLength[j] + ',(a3)\n';
          empty += '\t\t\t\t\tendif\n';
          empty += '\t\t\t\tendif\n';
        }
        empty += '\n';
      }
      continue;
    }

    const routineStart = empty.length;
    if (st.unz) empty += 'ak_generate_instrument_' + (j + 1) + ':\n';
    empty += dividerCode();
    empty += '; Instrument ' + (j + 1) + ' - ' + st.instrumentName[j] + '\n';
    empty += dividerCode();
    empty += '\n';
    empty += st.unz
      ? '\t\t\t\tmoveq\t#%UNZBUFFERS%,d0\n'
      : j !== 0
        ? '\t\t\t\tmoveq\t#' + st.currentLargeBufferInstance + ',d0\n'
        : '\t\t\t\tmoveq\t#%MAXLARGEBUFFERINSTANCES%,d0\n';
    empty += '\t\t\t\tbsr\t\tAK_ResetVars\n';
    empty += '\t\t\t\tmoveq\t#0,d7\n';
    empty += '\t\t\t\tifne\tAK_USE_PROGRESS\n';
    empty += '\t\t\t\t\tifeq\tAK_FINE_PROGRESS\n';
    empty += '\t\t\t\t\t\taddq.b\t#1,(a3)\n';
    empty += '\t\t\t\t\tendif\n';
    empty += '\t\t\t\tendif\n';
    empty += '.Inst' + (j + 1) + 'Loop\n';
    st.currentLargeBufferInstance = 0;
    st.currentWordInstance = 0;
    st.currentEnvDInstance = 0;

    for (let k = 0; k < statements.length; k++) {
      const stmt = statements[k]!;
      st.localLabel = (j + 1) + '_' + (k + 1);
      empty += '\t\t\t\t; ' + stmt + '\n';
      empty += dispatch(st, stmt);
      empty += '\n';
    }

    if (st.wide) {
      empty += '\t\t\t\tmove.w\td0,(a0)+\n';
    } else {
      empty += '\t\t\t\tasr.w\t#8,d0\n';
      empty += '\t\t\t\tmove.b\td0,(a0)+\n';
    }
    empty += '\t\t\t\tifne\tAK_USE_PROGRESS\n';
    empty += '\t\t\t\t\tifne\tAK_FINE_PROGRESS\n';
    empty += '\t\t\t\t\t\taddq.l\t#1,(a3)\n';
    empty += '\t\t\t\t\tendif\n';
    empty += '\t\t\t\tendif\n';
    empty += '\t\t\t\taddq.l\t#1,d7\n';
    empty += '\t\t\t\tcmp.l\tAK_SmpLen+' + (j << 2) + '(a5),d7\n';
    empty += '\t\t\t\tblt\t\t.Inst' + (j + 1) + 'Loop\n';
    empty += '\n';
    if (st.unz) {
      empty = empty.substring(0, routineStart)
        + empty.substring(routineStart).replaceAll('%UNZBUFFERS%', String(st.currentLargeBufferInstance));
    }

    if (st.instrumentLoop[j] === 'Y' && !st.unz) {
      empty += '\t\t\t\tmovem.l a0-a1,-(sp)\t;Stash sample base address & large buffer address for loop generator\n';
    }
    if (st.currentLargeBufferInstance > st.maxLargeBufferInstance) {
      st.maxLargeBufferInstance = st.currentLargeBufferInstance;
    }
    if (st.currentWordInstance > st.maxWordInstance) {
      st.maxWordInstance = st.currentWordInstance;
    }
    if (st.currentEnvDInstance > st.maxEnvdInstance) {
      st.maxEnvdInstance = st.currentEnvDInstance;
    }
    if (st.instrumentLoop[j] === 'Y') {
      empty += '\n';
      empty += dividerCode();
      empty +=
        '; Instrument ' + (j + 1) + ' - Loop Generator (Offset: ' +
        st.instrumentRepeatOffset[j] + ' Length: ' + st.instrumentRepeatLength[j] + '\n';
      empty += dividerCode();
      empty += '\n';
      empty += loopGenerator(st, st.instrumentRepeatLength[j]!, st.instrumentRepeatOffset[j]!, String(j));
      empty += '\n';
      if (!st.unz) {
        empty += '\t\t\t\tmovem.l (sp)+,a0-a1\t;Restore sample base address & large buffer address after loop generator\n';
        empty += '\n';
      }
    }
    // (1.23 -e early play is not offered by funklang.)
    if (!st.unz) continue;
    if (st.instrumentLoop[j] !== 'Y' && empty.endsWith('\n\n')) empty = empty.substring(0, empty.length - 1);
    const deps = new Set<number>();
    for (const m of empty.substring(routineStart).matchAll(/AK_SmpAddr\+(\d+)/g)) {
      const n = Math.trunc(Number.parseInt(m[1]!, 10) / 4) + 1;
      if (n !== j + 1) deps.add(n);
    }
    st.unzInstruments.push(j + 1);
    st.unzDepends.set(j + 1, [...deps].sort((a, b) => a - b));
    empty += '\t\t\t\trts\n';
    empty += '\n';
  }

  if ((st.maxWordInstance & 1) === 1) {
    st.maxWordInstance++;
  }
  empty += '\n';
  empty += dividerCode();
  empty += '\n';
  if (!st.wide && !st.unz) {
    empty += '\t\t\t\t; Clear first 2 bytes of each sample\n';
    empty += '\t\t\t\tlea\t\tAK_SmpAddr(a5),a6\n';
    empty += '\t\t\t\tmoveq\t#0,d0\n';
    empty += '\t\t\t\tmoveq\t#31-1,d7\n';
    empty += '.SmpClrLoop\t\tmove.l\t(a6)+,a4\n';
    empty += '\t\t\t\tmove.b\td0,(a4)+\n';
    empty += '\t\t\t\tmove.b\td0,(a4)+\n';
    empty += '\t\t\t\tdbra\td7,.SmpClrLoop\n';
  }
  if (!st.unz) {
    empty += '\n';
    empty += '\t\t\t\trts\n';
    empty += '\n';
    empty += dividerCode();
    empty += '\n';
  }
  empty += clearVarsCode(st);
  if (st.usedAdpcm) {
    empty += '\n';
    empty += adpcmCode();
  }
  empty += '\n';
  empty += dividerCode();
  empty += '\n';
  if (st.unz) {
    empty = unzMap(st, empty);
    empty += unzVarsCode(st);
    empty += '\n';
    empty += dividerCode();
    empty += unzGeneratorsCode(st);
  } else {
    empty += varsCode(st);
    empty += '\n';
    empty += dividerCode();
  }

  empty = empty.replaceAll('%SAMPLESIZE%', String(st.wide ? st.sampleTotalLength * 2 : st.sampleTotalLength));
  empty = empty.replaceAll('%FINEPROGRESSLEN%', String(st.fineProgressLength));
  empty = empty.replaceAll('%LARGEBUFFSIZE%', String(st.maxLargeBufferInstance * 4096));
  empty = empty.replaceAll('%MAXLARGEBUFFERINSTANCES%', String(st.maxLargeBufferInstance));
  empty = empty.replaceAll('%MAXWORDINSTANCES%', String(st.maxWordInstance));
  empty = empty.replaceAll('%MAXENVDINSTANCES%', String(st.maxEnvdInstance));
  return empty;
}
