// Op dispatch table fn-substring → generator. Ports the per-op methods of
// Aklang2Asm (Program.cs). Only osc_saw is implemented so far; the rest are
// stubs that throw until ported.

import type { AkGenState } from './state';
import { tryParseBytebeat, type BytebeatNode } from '../../dsp/bytebeat';
import {
  remapVarToRegisterOrImmediate,
  getDecayValue,
  getInstanceOffset,
  getChordValue,
} from './helpers';

/** `stmt` is the whole statement (bytebeat parses its formula from it). */
export type OpGen = (st: AkGenState, output: string, inputs: string[], stmt: string) => string;

/** Program.cs Volume 465-498. */
export function volume(st: AkGenState, output: string, inputs: string[]): string {
  const orVal = remapVarToRegisterOrImmediate(output);
  const valText = remapVarToRegisterOrImmediate(inputs[0]!);
  const gnText = remapVarToRegisterOrImmediate(inputs[1]!);
  const gsVal = Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)
    ? st.mulRightShifts[gnText]!
    : '';
  let empty = '';
  if (orVal !== valText) {
    empty += '\t\t\t\tmove.w\t@VAL,@OR\n';
  }
  if (gnText !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)) {
      empty += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      if (!gnText.includes('#')) {
        empty += '\t\t\t\tmove.w\t@GN,@TR1\n';
        empty += '\t\t\t\tand.w\t#255,@TR1\n';
      }
      empty += '\t\t\t\tmuls\t@TR1,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  empty = gnText.includes('#')
    ? empty.replaceAll('@TR1', gnText)
    : empty.replaceAll('@TR1', 'd4');
  empty = empty.replaceAll('@VAL', valText);
  empty = empty.replaceAll('@GN', gnText);
  empty = empty.replaceAll('@GS', gsVal);
  return empty.replaceAll('@OR', orVal);
}

/** Program.cs Osc_Saw 500-538. */
export function oscSaw(st: AkGenState, output: string, inputs: string[]): string {
  const orVal = remapVarToRegisterOrImmediate(output);
  const inVal = String(st.currentWordInstance * 2);
  const frVal = remapVarToRegisterOrImmediate(inputs[1]!);
  const gnText = remapVarToRegisterOrImmediate(inputs[2]!);
  const gsVal = Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)
    ? st.mulRightShifts[gnText]!
    : '';
  let empty = '';
  empty += '\t\t\t\tadd.w\t@FR,AK_OpInstance+@IN(a5)\n';
  if (gnText === '#128') {
    empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN(a5),@OR\n';
  } else if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)) {
    empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN(a5),@OR\n';
    empty += '\t\t\t\tasr.w\t@GS,@OR\n';
  } else {
    if (!gnText.includes('#')) {
      empty += '\t\t\t\tmove.w\t@GN,@TR1\n';
      empty += '\t\t\t\tand.w\t#255,@TR1\n';
    }
    empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN(a5),@OR\n';
    empty += '\t\t\t\tmuls\t@TR1,@OR\n';
    empty += '\t\t\t\tasr.l\t#7,@OR\n';
  }
  empty = gnText.includes('#')
    ? empty.replaceAll('@TR1', gnText)
    : empty.replaceAll('@TR1', 'd4');
  empty = empty.replaceAll('@IN', inVal);
  empty = empty.replaceAll('@FR', frVal);
  empty = empty.replaceAll('@GN', gnText);
  empty = empty.replaceAll('@GS', gsVal);
  empty = empty.replaceAll('@OR', orVal);
  st.currentWordInstance++;
  return empty;
}

/** Program.cs Osc_Tri 539-580. */
export function oscTri(st: AkGenState, output: string, inputs: string[]): string {
  const orVal = remapVarToRegisterOrImmediate(output);
  const inVal = String(st.currentWordInstance * 2);
  const frVal = remapVarToRegisterOrImmediate(inputs[1]!);
  const gnText = remapVarToRegisterOrImmediate(inputs[2]!);
  const gsVal = Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)
    ? st.mulRightShifts[gnText]!
    : '';
  let empty = '';
  empty += '\t\t\t\tadd.w\t@FR,AK_OpInstance+@IN(a5)\n';
  if (!gnText.includes('#')) {
    empty += '\t\t\t\tmove.w\t@GN,@TR1\n';
    empty += '\t\t\t\tand.w\t#255,@TR1\n';
  }
  empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN(a5),@OR\n';
  empty += '\t\t\t\tbge.s\t.TriNoInvert_' + st.localLabel + '\n';
  empty += '\t\t\t\tnot.w\t@OR\n';
  empty += '.TriNoInvert_' + st.localLabel + '\n';
  empty += '\t\t\t\tsub.w\t#16384,@OR\n';
  empty += '\t\t\t\tadd.w\t@OR,@OR\n';
  if (gnText !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)) {
      empty += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      empty += '\t\t\t\tmuls\t@TR1,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  empty = gnText.includes('#')
    ? empty.replaceAll('@TR1', gnText)
    : empty.replaceAll('@TR1', 'd4');
  empty = empty.replaceAll('@IN', inVal);
  empty = empty.replaceAll('@FR', frVal);
  empty = empty.replaceAll('@GN', gnText);
  empty = empty.replaceAll('@GS', gsVal);
  empty = empty.replaceAll('@OR', orVal);
  st.currentWordInstance++;
  return empty;
}

/** Program.cs Osc_Sine 647-693. */
export function oscSine(st: AkGenState, output: string, inputs: string[]): string {
  const orVal = remapVarToRegisterOrImmediate(output);
  const inVal = String(st.currentWordInstance * 2);
  const frVal = remapVarToRegisterOrImmediate(inputs[1]!);
  const gnText = remapVarToRegisterOrImmediate(inputs[2]!);
  const gsVal = Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)
    ? st.mulRightShifts[gnText]!
    : '';
  let empty = '';
  empty += '\t\t\t\tadd.w\t@FR,AK_OpInstance+@IN(a5)\n';
  if (!gnText.includes('#')) {
    empty += '\t\t\t\tmove.w\t@GN,@TR1\n';
    empty += '\t\t\t\tand.w\t#255,@TR1\n';
  }
  empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN(a5),@OR\n';
  empty += '\t\t\t\tsub.w\t#16384,@OR\n';
  empty += '\t\t\t\tmove.w\t@OR,d5\n';
  empty += '\t\t\t\tbge.s\t.SineNoAbs_' + st.localLabel + '\n';
  empty += '\t\t\t\tneg.w\td5\n';
  empty += '.SineNoAbs_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#32767,d6\n';
  empty += '\t\t\t\tsub.w\td5,d6\n';
  empty += '\t\t\t\tmuls\td6,@OR\n';
  empty += '\t\t\t\tswap\t@OR\n';
  empty += '\t\t\t\tasl.w\t#3,@OR\n';
  if (gnText !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)) {
      empty += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      empty += '\t\t\t\tmuls\t@TR1,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  empty = gnText.includes('#')
    ? empty.replaceAll('@TR1', gnText)
    : empty.replaceAll('@TR1', 'd4');
  empty = empty.replaceAll('@IN', inVal);
  empty = empty.replaceAll('@FR', frVal);
  empty = empty.replaceAll('@GN', gnText);
  empty = empty.replaceAll('@GS', gsVal);
  empty = empty.replaceAll('@OR', orVal);
  st.currentWordInstance++;
  return empty;
}

/** Program.cs Osc_Pulse 581-645. */
export function oscPulse(st: AkGenState, output: string, inputs: string[]): string {
  const orVal = remapVarToRegisterOrImmediate(output);
  const inVal = String(st.currentWordInstance * 2);
  const frVal = remapVarToRegisterOrImmediate(inputs[1]!);
  const gnText = remapVarToRegisterOrImmediate(inputs[2]!);
  const gsVal = Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)
    ? st.mulRightShifts[gnText]!
    : '';
  const dcText = remapVarToRegisterOrImmediate(inputs[3]!);
  let empty = '';
  empty += '\t\t\t\tadd.w\t@FR,AK_OpInstance+@IN(a5)\n';
  if (!gnText.includes('#')) {
    empty += '\t\t\t\tmove.w\t@GN,@TR2\n';
    empty += '\t\t\t\tand.w\t#255,@TR2\n';
  }
  if (dcText.includes('#')) {
    if (Number.parseInt(dcText.replace('#', ''), 10) !== 63) {
      const startIndex = dcText.indexOf('#');
      empty +=
        '\t\t\t\tcmp.w\t#((' +
        (dcText.slice(0, startIndex) + dcText.slice(startIndex + 1)) +
        '-63)<<9),AK_OpInstance+@IN(a5)\n';
    }
  } else {
    if (dcText === gnText) {
      empty += '\t\t\t\tmove.w\t@TR2,@TR1\n';
    } else {
      empty += '\t\t\t\tmove.w\t@DC,@TR1\n';
      empty += '\t\t\t\tand.w\t#255,@TR1\n';
    }
    empty += '\t\t\t\tsub.w\t#63,@TR1\n';
    empty += '\t\t\t\tasl.w\t#8,@TR1\n';
    empty += '\t\t\t\tadd.w\t@TR1,@TR1\n';
    empty += '\t\t\t\tcmp.w\tAK_OpInstance+@IN(a5),@TR1\n';
  }
  empty += '\t\t\t\tslt\t\t@OR\n';
  empty += '\t\t\t\text.w\t@OR\n';
  empty += '\t\t\t\teor.w\t#$7fff,@OR\n';
  if (gnText !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, gnText)) {
      empty += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      empty += '\t\t\t\tmuls\t@TR2,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  empty = empty.replaceAll('@TR1', 'd4');
  empty = gnText.includes('#')
    ? empty.replaceAll('@TR2', gnText)
    : empty.replaceAll('@TR2', 'd5');
  empty = empty.replaceAll('@IN', inVal);
  empty = empty.replaceAll('@FR', frVal);
  empty = empty.replaceAll('@DC', dcText);
  empty = empty.replaceAll('@GN', gnText);
  empty = empty.replaceAll('@GS', gsVal);
  empty = empty.replaceAll('@OR', orVal);
  st.currentWordInstance++;
  return empty;
}

/** Program.cs Osc_Noise 694-730. Sets usedNoise=true (-> AK_NoiseSeeds in VarsCode).
 * inputs[0] is the operand (the dan-script `smp` token -> d7); the method does
 * NOT bump currentWordInstance. */
export function oscNoise(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const text = remapVarToRegisterOrImmediate(inputs[0]!);
  const newValue2 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text)
    ? st.mulRightShifts[text]!
    : '';
  let empty = '';
  empty += '\t\t\t\tmove.l\tAK_NoiseSeeds+0(a5),d4\n';
  empty += '\t\t\t\tmove.l\tAK_NoiseSeeds+4(a5),d5\n';
  empty += '\t\t\t\teor.l\td5,d4\n';
  empty += '\t\t\t\tmove.l\td4,AK_NoiseSeeds+0(a5)\n';
  empty += '\t\t\t\tadd.l\td5,AK_NoiseSeeds+8(a5)\n';
  empty += '\t\t\t\tadd.l\td4,AK_NoiseSeeds+4(a5)\n';
  if (!text.includes('#')) {
    empty += '\t\t\t\tmove.w\t@GN,@TR1\n';
    empty += '\t\t\t\tand.w\t#255,@TR1\n';
  }
  empty += '\t\t\t\tmove.w\tAK_NoiseSeeds+10(a5),@OR\n';
  if (text !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text)) {
      empty += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      empty += '\t\t\t\tmuls\t@TR1,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  empty = text.includes('#')
    ? empty.replaceAll('@TR1', text)
    : empty.replaceAll('@TR1', 'd4');
  empty = empty.replaceAll('@GN', text);
  empty = empty.replaceAll('@GS', newValue2);
  empty = empty.replaceAll('@OR', newValue);
  st.usedNoise = true;
  return empty;
}

/** Program.cs Add 891-918. inputs = [val1, val2]. */
export function add(st: AkGenState, output: string, inputs: string[]): string {
  const text = remapVarToRegisterOrImmediate(output);
  const text2 = remapVarToRegisterOrImmediate(inputs[0]!);
  const text3 = remapVarToRegisterOrImmediate(inputs[1]!);
  let empty = '';
  if (text === text2) {
    empty += '\t\t\t\tadd.w\t@V2,@OR\n';
  } else if (text === text3) {
    empty += '\t\t\t\tadd.w\t@V1,@OR\n';
  } else {
    empty += '\t\t\t\tmove.w\t@V1,@OR\n';
    empty += '\t\t\t\tadd.w\t@V2,@OR\n';
  }
  empty = empty + '\t\t\t\tbvc.s\t.AddNoClamp_' + st.localLabel + '\n';
  empty += '\t\t\t\tspl\t\t@OR\n';
  empty += '\t\t\t\text.w\t@OR\n';
  empty += '\t\t\t\teor.w\t#$7fff,@OR\n';
  empty = empty + '.AddNoClamp_' + st.localLabel + '\n';
  empty = empty.replaceAll('@OR', text);
  empty = empty.replaceAll('@V1', text2);
  return empty.replaceAll('@V2', text3);
}

/** Program.cs Mul 865-888. inputs = [val1, val2]. */
export function mul(_st: AkGenState, output: string, inputs: string[]): string {
  const text = remapVarToRegisterOrImmediate(output);
  const text2 = remapVarToRegisterOrImmediate(inputs[0]!);
  const text3 = remapVarToRegisterOrImmediate(inputs[1]!);
  let empty = '';
  if (text === text2) {
    empty += '\t\t\t\tmuls\t@V2,@OR\n';
  } else if (text === text3) {
    empty += '\t\t\t\tmuls\t@V1,@OR\n';
  } else {
    empty += '\t\t\t\tmove.w\t@V1,@OR\n';
    empty += '\t\t\t\tmuls\t@V2,@OR\n';
  }
  empty += '\t\t\t\tadd.l\t@OR,@OR\n';
  empty += '\t\t\t\tswap\t@OR\n';
  empty = empty.replaceAll('@OR', text);
  empty = empty.replaceAll('@V1', text2);
  return empty.replaceAll('@V2', text3);
}

/** Program.cs Control 920-934. inputs = [source var]. */
export function control(_st: AkGenState, output: string, inputs: string[]): string {
  const text = remapVarToRegisterOrImmediate(output);
  const text2 = remapVarToRegisterOrImmediate(inputs[0]!);
  let text3 = '';
  if (text !== text2) {
    text3 += '\t\t\t\tmove.w\t@IR,@OR\n';
  }
  text3 += '\t\t\t\tmoveq\t#9,d4\n';
  text3 += '\t\t\t\tasr.w\td4,@OR\n';
  text3 += '\t\t\t\tadd.w\t#64,@OR\n';
  text3 = text3.replaceAll('@OR', text);
  return text3.replaceAll('@IR', text2);
}

/** Program.cs Env_Decay 770-818. inputs = [smp, decayIndex, sustain, gain]. */
export function envDecay(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentEnvDInstance * 4);
  const decayValue = getDecayValue(Number.parseInt(inputs[1]!, 10));
  const num = Number.parseInt(inputs[2]!, 10) << 24;
  const text = '#' + (Number.parseInt(inputs[2]!, 10) << 24);
  const text2 = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue3 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)
    ? st.mulRightShifts[text2]!
    : '';
  let text3 = '';
  if (!text2.includes('#')) {
    text3 += '\t\t\t\tmove.w\t@GN,@TR1\n';
    text3 += '\t\t\t\tand.w\t#255,@TR1\n';
  }
  text3 += '\t\t\t\tmove.l\tAK_EnvDValue+@IN(a5),d5\n';
  text3 += '\t\t\t\tmove.l\td5,@OR\n';
  text3 += '\t\t\t\tswap\t@OR\n';
  text3 += '\t\t\t\tsub.l\t@DV,d5\n';
  if (text !== '#0') {
    text3 += '\t\t\t\tcmp.l\t@SV,d5\n';
  }
  text3 = text3 + '\t\t\t\tbgt.s   .EnvDNoSustain_' + st.localLabel + '\n';
  text3 =
    num > 127 || num < -128
      ? text3 + '\t\t\t\tmove.l\t@SV,d5\n'
      : text3 + '\t\t\t\tmoveq\t@SV,d5\n';
  text3 = text3 + '.EnvDNoSustain_' + st.localLabel + '\n';
  text3 += '\t\t\t\tmove.l\td5,AK_EnvDValue+@IN(a5)\n';
  if (text2 !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)) {
      text3 += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      text3 += '\t\t\t\tmuls\t@TR1,@OR\n';
      text3 += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  text3 = text2.includes('#')
    ? text3.replaceAll('@TR1', text2)
    : text3.replaceAll('@TR1', 'd4');
  text3 = text3.replaceAll('@IN', newValue2);
  text3 = text3.replaceAll('@GN', text2);
  text3 = text3.replaceAll('@GS', newValue3);
  text3 = text3.replaceAll('@OR', newValue);
  text3 = text3.replaceAll('@DV', decayValue);
  text3 = text3.replaceAll('@SV', text);
  st.currentEnvDInstance++;
  return text3;
}

/** Program.cs Env_Attack 820-863 (constant attack). inputs = [smp, attackIndex, sustain(=0), gain]. */
export function envAttack(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentWordInstance * 2);
  const decayValue = getDecayValue(Number.parseInt(inputs[1]!, 10));
  const newValue3 = '#' + (Number.parseInt(inputs[2]!, 10) << 24);
  const text = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue4 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text)
    ? st.mulRightShifts[text]!
    : '';
  let text2 = '';
  if (!text.includes('#')) {
    text2 += '\t\t\t\tmove.w\t@GN,@TR1\n';
    text2 += '\t\t\t\tand.w\t#255,@TR1\n';
  }
  text2 += '\t\t\t\tmove.l\tAK_OpInstance+@IN(a5),d5\n';
  text2 += '\t\t\t\tmove.l\td5,@OR\n';
  text2 += '\t\t\t\tswap\t@OR\n';
  text2 += '\t\t\t\tadd.l\t@AV,d5\n';
  text2 = text2 + '\t\t\t\tbvc.s   .EnvANoMax_' + st.localLabel + '\n';
  text2 += '\t\t\t\tmove.l\t#32767<<16,d5\n';
  text2 = text2 + '.EnvANoMax_' + st.localLabel + '\n';
  text2 += '\t\t\t\tmove.l\td5,AK_OpInstance+@IN(a5)\n';
  if (text !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text)) {
      text2 += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else {
      text2 += '\t\t\t\tmuls\t@TR1,@OR\n';
      text2 += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  }
  text2 = text.includes('#')
    ? text2.replaceAll('@TR1', text)
    : text2.replaceAll('@TR1', 'd4');
  text2 = text2.replaceAll('@IN', newValue2);
  text2 = text2.replaceAll('@GN', text);
  text2 = text2.replaceAll('@GS', newValue4);
  text2 = text2.replaceAll('@OR', newValue);
  text2 = text2.replaceAll('@AV', decayValue);
  text2 = text2.replaceAll('@SV', newValue3);
  st.currentWordInstance += 2;
  return text2;
}

/** Program.cs SVFilter 1259-1352. inputs = [instance, signalVar, cutoff(CO),
 *  resonance(RE), mode("0".."3")]. Bumps currentWordInstance += 3. */
export function svFilter(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentWordInstance * 2);
  const newValue3 = remapVarToRegisterOrImmediate(inputs[1]!);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  const newValue4 = Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text)
    ? st.mulLeftShifts[text]!
    : '';
  const text2 = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue5 = Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text2)
    ? st.mulLeftShifts[text2]!
    : '';
  const text3 = inputs[4]!;
  let empty = '';
  empty += '\t\t\t\tmove.w\tAK_OpInstance+AK_BPF+@IN(a5),d5\n';
  empty += '\t\t\t\tasr.w\t#7,d5\n';
  empty += '\t\t\t\tmove.w\td5,d6\n';
  empty = Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text)
    ? empty + '\t\t\t\tasl.w\t@CS,d5\n'
    : !text.includes('#')
      ? empty + '\t\t\t\tmuls\t@CO,d5\n'
      : empty + '\t\t\t\tmuls\t@CO,d5\n';
  empty += '\t\t\t\tmove.w\tAK_OpInstance+AK_LPF+@IN(a5),d4\n';
  empty += '\t\t\t\tadd.w\td5,d4\n';
  empty = empty + '\t\t\t\tbvc.s\t.NoClampLPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tspl\t\td4\n';
  empty += '\t\t\t\text.w\td4\n';
  empty += '\t\t\t\teor.w\t#$7fff,d4\n';
  empty = empty + '.NoClampLPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td4,AK_OpInstance+AK_LPF+@IN(a5)\n';
  if (Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text2)) {
    empty += '\t\t\t\tasl.w\t@RS,d6\n';
    empty += '\t\t\t\text.l\td6\n';
  } else if (text2.includes('#')) {
    empty += '\t\t\t\tmuls\t@RE,d6\n';
  } else {
    empty += '\t\t\t\tmove.w\t@RE,d5\n';
    empty += '\t\t\t\tand.w\t#255,d5\n';
    empty += '\t\t\t\tmuls\td5,d6\n';
  }
  empty += '\t\t\t\tmove.w\t@VL,d5\n';
  empty += '\t\t\t\text.l\td5\n';
  empty += '\t\t\t\text.l\td4\n';
  empty += '\t\t\t\tsub.l\td4,d5\n';
  empty += '\t\t\t\tsub.l\td6,d5\n';
  empty += '\t\t\t\tcmp.l\t#32767,d5\n';
  empty = empty + '\t\t\t\tble.s\t.NoClampMaxHPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#32767,d5\n';
  empty = empty + '\t\t\t\tbra.s\t.NoClampMinHPF_' + st.localLabel + '\n';
  empty = empty + '.NoClampMaxHPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tcmp.l\t#-32768,d5\n';
  empty = empty + '\t\t\t\tbge.s\t.NoClampMinHPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#-32768,d5\n';
  empty = empty + '.NoClampMinHPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td5,AK_OpInstance+AK_HPF+@IN(a5)\n';
  empty += '\t\t\t\tasr.w\t#7,d5\n';
  empty = Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text)
    ? empty + '\t\t\t\tasl.w\t@CS,d5\n'
    : !text.includes('#')
      ? empty + '\t\t\t\tmuls\t@CO,d5\n'
      : empty + '\t\t\t\tmuls\t@CO,d5\n';
  empty += '\t\t\t\tadd.w\tAK_OpInstance+AK_BPF+@IN(a5),d5\n';
  empty = empty + '\t\t\t\tbvc.s\t.NoClampBPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tspl\t\td5\n';
  empty += '\t\t\t\text.w\td5\n';
  empty += '\t\t\t\teor.w\t#$7fff,d5\n';
  empty = empty + '.NoClampBPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td5,AK_OpInstance+AK_BPF+@IN(a5)\n';
  switch (text3) {
    case '0':
      empty += '\t\t\t\tmove.w\tAK_OpInstance+AK_LPF+@IN(a5),@OR\n';
      break;
    case '1':
      empty += '\t\t\t\tmove.w\tAK_OpInstance+AK_HPF+@IN(a5),@OR\n';
      break;
    case '2':
      empty += '\t\t\t\tmove.w\td5,@OR\n';
      break;
    case '3':
      empty += '\t\t\t\tmove.w\tAK_OpInstance+AK_HPF+@IN(a5),@OR\n';
      empty += '\t\t\t\tadd.w\t@OR,@OR\n';
      empty = empty + '\t\t\t\tbvc.s\t.NoClampMode3_' + st.localLabel + '\n';
      empty += '\t\t\t\tspl\t\t@OR\n';
      empty += '\t\t\t\text.w\t@OR\n';
      empty += '\t\t\t\teor.w\t#$7fff,@OR\n';
      empty = empty + '.NoClampMode3_' + st.localLabel + '\n';
      break;
  }
  empty = empty.replaceAll('@IN', newValue2);
  empty = empty.replaceAll('@VL', newValue3);
  empty = empty.replaceAll('@CO', text);
  empty = empty.replaceAll('@CS', newValue4);
  empty = empty.replaceAll('@RE', text2);
  empty = empty.replaceAll('@RS', newValue5);
  empty = empty.replaceAll('@OR', newValue);
  st.currentWordInstance += 3;
  return empty;
}

/** Program.cs OnePoleFilter 1353-1429. inputs = [instance, signalVar(VL),
 *  cutoff(CO, uses mulLeftShifts), mode("0"|"1")]. Bumps currentWordInstance++. */
export function onePoleFilter(st: AkGenState, output: string, inputs: string[]): string {
  const text = remapVarToRegisterOrImmediate(output);
  const newValue = String(st.currentWordInstance * 2);
  const text2 = remapVarToRegisterOrImmediate(inputs[1]!);
  const text3 = remapVarToRegisterOrImmediate(inputs[2]!);
  const newValue2 = Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text3)
    ? st.mulLeftShifts[text3]!
    : '';
  const text4 = inputs[3]!;
  let empty = '';
  empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN(a5),d5\n';
  empty += '\t\t\t\tmove.w\td5,d6\n';
  empty += '\t\t\t\text.l\td6\n';
  empty += '\t\t\t\tasr.w\t#7,d5\n';
  if (Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text3)) {
    empty += '\t\t\t\tasl.w\t@CS,d5\n';
    empty += '\t\t\t\text.l\td5\n';
  } else if (text3.includes('#')) {
    empty += '\t\t\t\tmuls\t@CO,d5\n';
  } else {
    empty += '\t\t\t\tmove.w\t@CO,d4\n';
    empty += '\t\t\t\tand.w\t#255,d4\n';
    empty += '\t\t\t\tmuls\td4,d5\n';
  }
  empty += '\t\t\t\tsub.l\td5,d6\n';
  empty += '\t\t\t\tmove.w\t@VL,d5\n';
  empty += '\t\t\t\tasr.w\t#7,d5\n';
  if (Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text3)) {
    empty += '\t\t\t\tasl.w\t@CS,d5\n';
    empty += '\t\t\t\text.l\td5\n';
  } else if (text3.includes('#')) {
    empty += '\t\t\t\tmuls\t@CO,d5\n';
  } else {
    empty += '\t\t\t\tmove.w\t@CO,d4\n';
    empty += '\t\t\t\tand.w\t#255,d4\n';
    empty += '\t\t\t\tmuls\td4,d5\n';
  }
  empty += '\t\t\t\tadd.l\td6,d5\n';
  empty += '\t\t\t\tcmp.l\t#32767,d5\n';
  empty = empty + '\t\t\t\tble.s\t.NoClampMaxOPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#32767,d5\n';
  empty = empty + '\t\t\t\tbra.s\t.NoClampMinOPF_' + st.localLabel + '\n';
  empty = empty + '.NoClampMaxOPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tcmp.l\t#-32768,d5\n';
  empty = empty + '\t\t\t\tbge.s\t.NoClampMinOPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#-32768,d5\n';
  empty = empty + '.NoClampMinOPF_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td5,AK_OpInstance+@IN(a5)\n';
  if (text4 === '0') {
    empty += '\t\t\t\tmove.w\td5,@OR\n';
  } else if (text4 === '1') {
    if (text2 !== text) {
      empty += '\t\t\t\tmove.w\t@VL,@OR\n';
    }
    empty += '\t\t\t\tsub.w\td5,@OR\n';
    // 1.11+: clamp the mode-1 (high pass) result on overflow.
    empty = empty + '\t\t\t\tbvc.s\t.NoClampOPFMode1_' + st.localLabel + '\n';
    empty += '\t\t\t\tspl\t\t@OR\n';
    empty += '\t\t\t\text.w\t@OR\n';
    empty += '\t\t\t\teor.w\t#$7fff,@OR\n';
    empty = empty + '.NoClampOPFMode1_' + st.localLabel + '\n';
  }
  empty = empty.replaceAll('@IN', newValue);
  empty = empty.replaceAll('@VL', text2);
  empty = empty.replaceAll('@CO', text3);
  empty = empty.replaceAll('@CS', newValue2);
  empty = empty.replaceAll('@OR', text);
  st.currentWordInstance++;
  return empty;
}

/** Program.cs Delay 936-1018. inputs = [instance, signalVar(VL), delayLen(DL,
 *  freq/freqVal), feedback(GN, gain/gainVal)]. Bumps currentLargeBufferInstance++
 *  and currentWordInstance++. */
export function delay(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentWordInstance * 2);
  const num = st.currentLargeBufferInstance * 4096;
  const newValue3 = String(num);
  const newValue4 = remapVarToRegisterOrImmediate(inputs[1]!);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  const num2 = text.includes('#');
  const text2 = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue5 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)
    ? st.mulRightShifts[text2]!
    : '';
  let empty = '';
  empty += '\t\t\t\tmove.w\t@VL,d4\n';
  if (text2 !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)) {
      empty += '\t\t\t\tasr.w\t@GS,d4\n'; // 1.23 fix (V1.1 wrote the unassemblable `@d4`)
    } else if (text2.includes('#')) {
      empty += '\t\t\t\tmuls\t@GN,d4\n';
      empty += '\t\t\t\tasr.l\t#7,d4\n';
    } else {
      empty += '\t\t\t\tmove.w\t@GN,d5\n';
      empty += '\t\t\t\tand.w\t#255,d5\n';
      empty += '\t\t\t\tmuls\td5,d4\n';
      empty += '\t\t\t\tasr.l\t#7,d4\n';
    }
  }
  if (num === 0) {
    empty += '\t\t\t\tmove.l\ta1,a4\n';
  } else if (num < 32767) {
    empty += '\t\t\t\tlea\t\t@IN2(a1),a4\n';
  } else {
    empty += '\t\t\t\tmove.l\ta1,a4\n';
    empty += '\t\t\t\tadd.l\t#@IN2,a4\n';
  }
  empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN1(a5),d5\n';
  empty += '\t\t\t\tmove.w\td4,(a4,d5.w)\n';
  if (num2) {
    empty += '\t\t\t\taddq.w\t#2,d5\n';
    empty += '\t\t\t\tcmp.w\t@DL<<1,d5\n';
    empty = empty + '\t\t\t\tblt.s\t.NoDelayReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmoveq\t#0,d5\n';
    empty = empty + '.NoDelayReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmove.w  d5,AK_OpInstance+@IN1(a5)\n';
    empty += '\t\t\t\tmove.w\t(a4,d5.w),@OR\n';
  } else {
    empty += '\t\t\t\tmove.w\t@DL,d6\n';
    empty += '               cmp.w\t#2047,d6\n';
    empty = empty + '\t\t\t\tble.s\t.NoClampDelay_' + st.localLabel + '\n';
    empty += '\t\t\t\tmove.w  #2047,d6\n';
    empty = empty + '.NoClampDelay_' + st.localLabel + '\n';
    empty += '\t\t\t\tadd.w\td6,d6\n';
    empty += '\t\t\t\taddq.w\t#2,d5\n';
    empty += '\t\t\t\tcmp.w\td6,d5\n';
    empty = empty + '\t\t\t\tblt.s\t.NoDelayReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmoveq\t#0,d5\n';
    empty = empty + '.NoDelayReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmove.w  d5,AK_OpInstance+@IN1(a5)\n';
    empty += '\t\t\t\tmove.w\t(a4,d5.w),@OR\n';
  }
  empty = empty.replaceAll('@IN1', newValue2);
  empty = empty.replaceAll('@IN2', newValue3);
  empty = empty.replaceAll('@VL', newValue4);
  empty = empty.replaceAll('@DL', text);
  empty = empty.replaceAll('@GN', text2);
  empty = empty.replaceAll('@GS', newValue5);
  empty = empty.replaceAll('@OR', newValue);
  st.currentLargeBufferInstance++;
  st.currentWordInstance++;
  return empty;
}

/** Program.cs CombFilter 1021-1138. inputs = [instance, signalVar(VL),
 *  delayLen(DL, freq/freqVal), feedback(FB, val2/val2Value, uses mulRightShifts),
 *  outGain(GN, gain/gainVal, uses mulRightShifts)]. Bumps currentLargeBufferInstance++
 *  and currentWordInstance++. */
export function combFilter(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentWordInstance * 2);
  const num = st.currentLargeBufferInstance * 4096;
  const newValue3 = String(num);
  const newValue4 = remapVarToRegisterOrImmediate(inputs[1]!);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  const num2 = text.includes('#');
  const text2 = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue5 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)
    ? st.mulRightShifts[text2]!
    : '';
  const text3 = remapVarToRegisterOrImmediate(inputs[4]!);
  const newValue6 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text3)
    ? st.mulRightShifts[text3]!
    : '';
  let empty = '';
  if (num === 0) {
    empty += '\t\t\t\tmove.l\ta1,a4\n';
  } else if (num < 32767) {
    empty += '\t\t\t\tlea\t\t@IN2(a1),a4\n';
  } else {
    empty += '\t\t\t\tmove.l\ta1,a4\n';
    empty += '\t\t\t\tadd.l\t#@IN2,a4\n';
  }
  empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN1(a5),d5\n';
  empty += '\t\t\t\tmove.w\t(a4,d5.w),d4\n';
  if (text2 !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)) {
      empty += '\t\t\t\tasr.w\t@FS,d4\n';
    } else if (text2.includes('#')) {
      empty += '\t\t\t\tmuls\t@FB,d4\n';
      empty += '\t\t\t\tasr.l\t#7,d4\n';
    } else {
      empty += '\t\t\t\tmove.w\t@FB,d6\n';
      empty += '\t\t\t\tand.w\t#255,d6\n';
      empty += '\t\t\t\tmuls\td6,d4\n';
      empty += '\t\t\t\tasr.l\t#7,d4\n';
    }
  }
  empty += '\t\t\t\tadd.w\t@VL,d4\n';
  empty = empty + '\t\t\t\tbvc.s\t.CombAddNoClamp_' + st.localLabel + '\n';
  empty += '\t\t\t\tspl\t\td4\n';
  empty += '\t\t\t\text.w\td4\n';
  empty += '\t\t\t\teor.w\t#$7fff,d4\n';
  empty = empty + '.CombAddNoClamp_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td4,(a4,d5.w)\n';
  if (num2) {
    empty += '\t\t\t\taddq.w\t#2,d5\n';
    empty += '\t\t\t\tcmp.w\t@DL<<1,d5\n';
    empty = empty + '\t\t\t\tblt.s\t.NoCombReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmoveq\t#0,d5\n';
    empty = empty + '.NoCombReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmove.w  d5,AK_OpInstance+@IN1(a5)\n';
  } else {
    empty += '\t\t\t\tmove.w\t@DL,d6\n';
    empty += '               cmp.w\t#2047,d6\n';
    empty = empty + '\t\t\t\tble.s\t.NoClampComb_' + st.localLabel + '\n';
    empty += '\t\t\t\tmove.w  #2047,d6\n';
    empty = empty + '.NoClampComb_' + st.localLabel + '\n';
    empty += '\t\t\t\tadd.w\td6,d6\n';
    empty += '\t\t\t\taddq.w\t#2,d5\n';
    empty += '\t\t\t\tcmp.w\td6,d5\n';
    empty = empty + '\t\t\t\tblt.s\t.NoCombReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmoveq\t#0,d5\n';
    empty = empty + '.NoCombReset_' + st.localLabel + '\n';
    empty += '\t\t\t\tmove.w  d5,AK_OpInstance+@IN1(a5)\n';
  }
  if (text3 !== '#128') {
    if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text3)) {
      empty += '\t\t\t\tmove.w\td4,@OR\n';
      empty += '\t\t\t\tasr.w\t@GS,@OR\n';
    } else if (text3.includes('#')) {
      empty += '\t\t\t\tmove.w\td4,@OR\n';
      empty += '\t\t\t\tmuls\t@GN,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    } else {
      empty += '\t\t\t\tmove.w\t@GN,d5\n';
      empty += '\t\t\t\tand.w\t#255,d5\n';
      empty += '\t\t\t\tmove.w\td4,@OR\n';
      empty += '\t\t\t\tmuls\td5,@OR\n';
      empty += '\t\t\t\tasr.l\t#7,@OR\n';
    }
  } else {
    empty += '\t\t\t\tmove.w\td4,@OR\n';
  }
  empty = empty.replaceAll('@IN1', newValue2);
  empty = empty.replaceAll('@IN2', newValue3);
  empty = empty.replaceAll('@VL', newValue4);
  empty = empty.replaceAll('@DL', text);
  empty = empty.replaceAll('@GN', text3);
  empty = empty.replaceAll('@GS', newValue6);
  empty = empty.replaceAll('@FB', text2);
  empty = empty.replaceAll('@FS', newValue5);
  empty = empty.replaceAll('@OR', newValue);
  st.currentLargeBufferInstance++;
  st.currentWordInstance++;
  return empty;
}

/** Program.cs Reverb 1140-1257. dan-script: reverb(var1(signal->VL),
 *  val2(feedback FB, uses mulRightShifts), gain(output gain GN, uses
 *  mulRightShifts)). 8 comb buffers; each iteration bumps both
 *  currentLargeBufferInstance++ and currentWordInstance++. */
export function reverb(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = remapVarToRegisterOrImmediate(inputs[0]!);
  const text = remapVarToRegisterOrImmediate(inputs[1]!);
  const newValue3 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text)
    ? st.mulRightShifts[text]!
    : '';
  const text2 = remapVarToRegisterOrImmediate(inputs[2]!);
  const newValue4 = Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)
    ? st.mulRightShifts[text2]!
    : '';
  const array = [557, 593, 641, 677, 709, 743, 787, 809];
  let empty = '';
  empty += '\t\t\t\tmove.l\td7,-(sp)\n';
  empty += '\t\t\t\tsub.l\ta6,a6\n';
  for (let i = 0; i < 8; i++) {
    const newValue5 = String(st.currentWordInstance * 2);
    const num = st.currentLargeBufferInstance * 4096;
    const newValue6 = String(num);
    const newValue7 = '#' + array[i]!;
    if (num === 0) {
      empty += '\t\t\t\tmove.l\ta1,a4\n';
    } else if (num < 32767) {
      empty += '\t\t\t\tlea\t\t@IN2(a1),a4\n';
    } else {
      empty += '\t\t\t\tmove.l\ta1,a4\n';
      empty += '\t\t\t\tadd.l\t#@IN2,a4\n';
    }
    empty += '\t\t\t\tmove.w\tAK_OpInstance+@IN1(a5),d5\n';
    empty += '\t\t\t\tmove.w\t(a4,d5.w),d4\n';
    if (text !== '#128') {
      if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text)) {
        empty += '\t\t\t\tasr.w\t@FS,d4\n';
      } else if (text.includes('#')) {
        empty += '\t\t\t\tmuls\t@FB,d4\n';
        empty += '\t\t\t\tasr.l\t#7,d4\n';
      } else {
        empty += '\t\t\t\tmove.w\t@FB,d6\n';
        empty += '\t\t\t\tand.w\t#255,d6\n';
        empty += '\t\t\t\tmuls\td6,d4\n';
        empty += '\t\t\t\tasr.l\t#7,d4\n';
      }
    }
    empty += '\t\t\t\tadd.w\t@VL,d4\n';
    empty = empty + '\t\t\t\tbvc.s\t.ReverbAddNoClamp_' + st.localLabel + '_' + i + '\n';
    empty += '\t\t\t\tspl\t\td4\n';
    empty += '\t\t\t\text.w\td4\n';
    empty += '\t\t\t\teor.w\t#$7fff,d4\n';
    empty = empty + '.ReverbAddNoClamp_' + st.localLabel + '_' + i + '\n';
    empty += '\t\t\t\tmove.w\td4,(a4,d5.w)\n';
    empty += '\t\t\t\taddq.w\t#2,d5\n';
    empty += '\t\t\t\tcmp.w\t@DL<<1,d5\n';
    empty = empty + '\t\t\t\tble.s\t.NoReverbReset_' + st.localLabel + '_' + i + '\n';
    empty += '\t\t\t\tmoveq\t#0,d5\n';
    empty = empty + '.NoReverbReset_' + st.localLabel + '_' + i + '\n';
    empty += '\t\t\t\tmove.w  d5,AK_OpInstance+@IN1(a5)\n';
    if (text2 !== '#128') {
      if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, text2)) {
        empty += '\t\t\t\tmove.w\td4,d7\n';
        empty += '\t\t\t\tasr.w\t@GS,d7\n';
      } else if (text2.includes('#')) {
        empty += '\t\t\t\tmove.w\td4,d7\n';
        empty += '\t\t\t\tmuls\t@GN,d7\n';
        empty += '\t\t\t\tasr.l\t#7,d7\n';
      } else {
        empty += '\t\t\t\tmove.w\t@GN,d5\n';
        empty += '\t\t\t\tand.w\t#255,d5\n';
        empty += '\t\t\t\tmove.w\td4,d7\n';
        empty += '\t\t\t\tmuls\td5,d7\n';
        empty += '\t\t\t\tasr.l\t#7,d7\n';
      }
      empty += '\t\t\t\tadd.w\td7,a6\n';
    } else {
      empty += '\t\t\t\tadd.w\td4,a6\n';
    }
    empty = empty.replaceAll('@IN1', newValue5);
    empty = empty.replaceAll('@IN2', newValue6);
    empty = empty.replaceAll('@VL', newValue2);
    empty = empty.replaceAll('@DL', newValue7);
    empty = empty.replaceAll('@GN', text2);
    empty = empty.replaceAll('@GS', newValue4);
    empty = empty.replaceAll('@FB', text);
    empty = empty.replaceAll('@FS', newValue3);
    empty = empty.replaceAll('@OR', newValue);
    st.currentLargeBufferInstance++;
    st.currentWordInstance++;
  }
  empty += '\t\t\t\tmove.l\ta6,d7\n';
  empty += '\t\t\t\tcmp.l\t#32767,d7\n';
  empty = empty + '\t\t\t\tble.s\t.NoReverbMax_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#32767,d7\n';
  empty = empty + '\t\t\t\tbra.s\t.NoReverbMin_' + st.localLabel + '\n';
  empty = empty + '.NoReverbMax_' + st.localLabel + '\n';
  empty += '\t\t\t\tcmp.l\t#-32768,d7\n';
  empty = empty + '\t\t\t\tbge.s\t.NoReverbMin_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#-32768,d7\n';
  empty = empty + '.NoReverbMin_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td7,@OR\n';
  empty += '\t\t\t\tmove.l\t(sp)+,d7\n';
  return empty.replaceAll('@OR', newValue);
}

/** Program.cs Sample_And_Hold 732-768. dan-script: sh(instance, var1(signal->VL),
 *  gain(STR, the S&H trigger source; uses varlit gain/gainVal)). val1 must be
 *  non-zero (errIfVal1Zero). Bumps currentWordInstance += 2. */
export function sampleHold(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentWordInstance * 2);
  const newValue3 = String(st.currentWordInstance * 2 + 2);
  const newValue4 = remapVarToRegisterOrImmediate(inputs[1]!);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  let newValue5 = '';
  const num = text.includes('#');
  let text2 = '';
  if (!num) {
    text2 += '\t\t\t\tmove.w\t@STR,d4\n';
    text2 += '\t\t\t\tand.w\t#255,d4\n';
    text2 += '\t\t\t\tmuls\td4,d4\n';
    text2 += '\t\t\t\tasr.l\t#2,d4\n';
  } else {
    const num2 = Number.parseInt(inputs[2]!, 10);
    newValue5 = '#' + ((num2 * num2) >> 2);
  }
  text2 += '\t\t\t\tsub.w\t#1,AK_OpInstance+@IN1(a5)\n';
  text2 = text2 + '\t\t\t\tbge.s\t.SHNoStore_' + st.localLabel + '\n';
  text2 += '\t\t\t\tmove.w\t@VL,AK_OpInstance+@IN2(a5)\n';
  text2 = num
    ? text2 + '\t\t\t\tmove.w\t@STI,AK_OpInstance+@IN1(a5)\n'
    : text2 + '\t\t\t\tmove.w\td4,AK_OpInstance+@IN1(a5)\n';
  text2 = text2 + '.SHNoStore_' + st.localLabel + '\n';
  text2 += '\t\t\t\tmove.w\tAK_OpInstance+@IN2(a5),@OR\n';
  text2 = text2.replaceAll('@IN1', newValue2);
  text2 = text2.replaceAll('@IN2', newValue3);
  text2 = text2.replaceAll('@STR', text);
  text2 = text2.replaceAll('@STI', newValue5);
  text2 = text2.replaceAll('@VL', newValue4);
  text2 = text2.replaceAll('@OR', newValue);
  st.currentWordInstance += 2;
  return text2;
}

/** Program.cs Distortion 1431-1481. dan-script: distortion(var1(signal->VL),
 *  gain(GN, the distortion amount; varlit gain/gainVal, uses mulLeftShifts)).
 *  Note: when gain has no '#' (a variable selector), the gain is masked to 8
 *  bits (and.w #255) then muls; const power-of-2 gains use the mulLeftShifts
 *  asl path; other const gains use muls directly. */
export function distortion(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = remapVarToRegisterOrImmediate(inputs[0]!);
  const text = remapVarToRegisterOrImmediate(inputs[1]!);
  const newValue3 = Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text)
    ? st.mulLeftShifts[text]!
    : '';
  let empty = '';
  empty += '\t\t\t\tmove.w\t@VL,d5\n';
  if (!text.includes('#')) {
    empty += '\t\t\t\tmove.w\t@GN,d4\n';
    empty += '\t\t\t\tand.w\t#255,d4\n';
    empty += '\t\t\t\tmuls\td4,d5\n';
    empty += '\t\t\t\tasr.l\t#5,d5\n';
  } else if (Object.prototype.hasOwnProperty.call(st.mulLeftShifts, text)) {
    empty += '\t\t\t\text.l\td5\n';
    empty += '\t\t\t\tasl.l\t@GS,d5\n';
    empty += '\t\t\t\tasr.l\t#5,d5\n';
  } else {
    empty += '\t\t\t\tmuls\t@GN,d5\n';
    empty += '\t\t\t\tasr.l\t#5,d5\n';
  }
  empty += '\t\t\t\tcmp.l\t#32767,d5\n';
  empty = empty + '\t\t\t\tble.s\t.NoClampMaxDist_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#32767,d5\n';
  empty = empty + '\t\t\t\tbra.s\t.NoClampMinDist_' + st.localLabel + '\n';
  empty = empty + '.NoClampMaxDist_' + st.localLabel + '\n';
  empty += '\t\t\t\tcmp.l\t#-32768,d5\n';
  empty = empty + '\t\t\t\tbge.s\t.NoClampMinDist_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#-32768,d5\n';
  empty = empty + '.NoClampMinDist_' + st.localLabel + '\n';
  empty += '\t\t\t\tasr.w\t#1,d5\n';
  empty += '\t\t\t\tmove.w\td5,@OR\n';
  empty = empty + '\t\t\t\tbge.s\t.DistNoAbs_' + st.localLabel + '\n';
  empty += '\t\t\t\tneg.w\td5\n';
  empty = empty + '.DistNoAbs_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\t#32767,d6\n';
  empty += '\t\t\t\tsub.w\td5,d6\n';
  empty += '\t\t\t\tmuls\td6,@OR\n';
  empty += '\t\t\t\tswap\t@OR\n';
  empty += '\t\t\t\tasl.w\t#3,@OR\n';
  empty = empty.replaceAll('@VL', newValue2);
  empty = empty.replaceAll('@GN', text);
  empty = empty.replaceAll('@GS', newValue3);
  return empty.replaceAll('@OR', newValue);
}

/** Program.cs ADSR 1482-1507. dan-script: adsr(l, AA, DA, SLEV, SLEN, RA, PV).
 *  inputs[0] = instance `l` (unused here); inputs[1..6] = AA,DA,SLEV,SLEN,RA,PV.
 *  Uses three word slots @IN1=cwi*2, @IN2=cwi*2+4, @IN3=cwi*2+6 and bumps
 *  currentWordInstance += 5. */
export function adsr(st: AkGenState, output: string, inputs: string[]): string {
  const num = st.currentWordInstance * 2;
  const newValue = String(num);
  const newValue2 = String(num + 4);
  const newValue3 = String(num + 6);
  const newValue4 = remapVarToRegisterOrImmediate(output);
  const newValue5 = remapVarToRegisterOrImmediate(inputs[1]!);
  const newValue6 = remapVarToRegisterOrImmediate(inputs[2]!);
  const newValue7 = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue8 = remapVarToRegisterOrImmediate(inputs[4]!);
  const newValue9 = remapVarToRegisterOrImmediate(inputs[5]!);
  const newValue10 = remapVarToRegisterOrImmediate(inputs[6]!);
  const ll = st.localLabel;
  let result = '';
  result += '\t\t\t\tmove.l\tAK_OpInstance+@IN1(a5),@OR\n';
  result += '\t\t\t\tmove.w\tAK_OpInstance+@IN2(a5),d4\n';
  result += '\t\t\t\tbeq.s\t.ADSR_A_' + ll + '\n';
  result += '\t\t\t\tsubq.w\t#1,d4\n';
  result += '\t\t\t\tbeq.s\t.ADSR_D_' + ll + '\n';
  result += '\t\t\t\tsubq.w\t#1,d4\n';
  result += '\t\t\t\tbeq.s\t.ADSR_S_' + ll + '\n';
  result += '.ADSR_R_' + ll + '\n';
  result += '\t\t\t\tsub.l\t@RA,@OR\n';
  result += '\t\t\t\tbge.s\t.ADSR_End_' + ll + '\n';
  result += '\t\t\t\tmoveq\t#0,@OR\n';
  result += '\t\t\t\tbra.s\t.ADSR_End_' + ll + '\n';
  result += '.ADSR_A_' + ll + '\n';
  result += '\t\t\t\tadd.l\t@AA,@OR\n';
  result += '\t\t\t\tcmp.l\t@PV,@OR\n';
  result += '\t\t\t\tblt.s\t.ADSR_End_' + ll + '\n';
  result += '\t\t\t\tmove.l\t@PV,@OR\n';
  result += '\t\t\t\tmove.w\t#1,AK_OpInstance+@IN2(a5)\n';
  result += '\t\t\t\tbra.s\t.ADSR_End_' + ll + '\n';
  result += '.ADSR_D_' + ll + '\n';
  result += '\t\t\t\tsub.l\t@DA,@OR\n';
  result += '\t\t\t\tcmp.l\t@SLEV,@OR\n';
  result += '\t\t\t\tbgt.s\t.ADSR_End_' + ll + '\n';
  result += '\t\t\t\tmove.l\t@SLEV,@OR\n';
  result += '\t\t\t\tmove.l\t@SLEN,AK_OpInstance+@IN3(a5)\n';
  result += '\t\t\t\tmove.w\t#2,AK_OpInstance+@IN2(a5)\n';
  result += '\t\t\t\tbra.s\t.ADSR_End_' + ll + '\n';
  result += '.ADSR_S_' + ll + '\n';
  result += '\t\t\t\tsubq.l\t#1,AK_OpInstance+@IN3(a5)\n';
  result += '\t\t\t\tbge.s\t.ADSR_End_' + ll + '\n';
  result += '\t\t\t\tmove.w\t#3,AK_OpInstance+@IN2(a5)\n';
  result += '.ADSR_End_' + ll + '\n';
  result += '\t\t\t\tmove.l\t@OR,AK_OpInstance+@IN1(a5)\n';
  result += '\t\t\t\tasr.l\t#8,@OR\n';
  result = result.replaceAll('@IN1', newValue);
  result = result.replaceAll('@IN2', newValue2);
  result = result.replaceAll('@IN3', newValue3);
  result = result.replaceAll('@AA', newValue5);
  result = result.replaceAll('@DA', newValue6);
  result = result.replaceAll('@SLEV', newValue7);
  result = result.replaceAll('@SLEN', newValue8);
  result = result.replaceAll('@RA', newValue9);
  result = result.replaceAll('@PV', newValue10);
  result = result.replaceAll('@OR', newValue4);
  st.currentWordInstance += 5;
  return result;
}

/** Program.cs ChordGen 1508-1578. dan-script: chordgen(smp, BaseAdr[base],
 *  note1, note2, note3, val2(@SH)).
 *  inputs[0]=smp(d7), inputs[1]=BaseAdr[..] (-> GetInstanceOffset, non-numeric
 *  so @BS = "0" in a single-instrument patch), inputs[2..4]=chord-note indices
 *  (GetChordValue table), inputs[5]=val2 (varlit: const -> #N (@SH offset add),
 *  variable selector -> d0..d3 (the and.w #255 / add.w d4,a4 path)).
 *  Bumps currentWordInstance += 6. */
export function chordGen(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const newValue2 = String(st.currentWordInstance * 2);
  const instanceOffset = getInstanceOffset(inputs[1]!, 4);
  const chordValue = getChordValue(Number.parseInt(inputs[2]!, 10));
  const chordValue2 = getChordValue(Number.parseInt(inputs[3]!, 10));
  const chordValue3 = getChordValue(Number.parseInt(inputs[4]!, 10));
  const text = remapVarToRegisterOrImmediate(inputs[5]!);
  const num = text.includes('#') ? Number.parseInt(inputs[5]!, 10) : 0;
  // 1.21+/1.23: end-of-source checks where a voice can pass the source's end.
  const chk = chordChecks(st, inputs[1]!,
    [Number.parseInt(inputs[2]!, 10), Number.parseInt(inputs[3]!, 10), Number.parseInt(inputs[4]!, 10)], text);
  const flag = chk[1] || chk[2] || chk[3];
  if (st.wide) return chordGenWide(st, newValue, newValue2, instanceOffset, [chordValue, chordValue2, chordValue3], text, num, chk);
  let empty = '';
  empty += '\t\t\t\tmove.l\tAK_SmpAddr+@BS(a5),a4\n';
  if (chk[0] || flag) empty += '\t\t\t\tmove.l\tAK_SmpLen+@BS(a5),a6\n';
  if (chk[0]) {
    empty += '\t\t\t\tmoveq\t#0,d6\n';
    empty += '\t\t\t\tcmp.l\ta6,d7\n';
    empty = empty + '\t\t\t\tbge.s\t.ChordEnd0_' + st.localLabel + '\n';
  }
  empty += '\t\t\t\tmove.b\t(a4,d7.l),d6\n';
  empty += '\t\t\t\text.w\td6\n';
  if (chk[0]) empty = empty + '.ChordEnd0_' + st.localLabel + '\n';
  if (!text.includes('#')) {
    empty += '\t\t\t\tmove.w\t@SH,d4\n';
    empty += '\t\t\t\tand.w\t#255,d4\n';
    empty += '\t\t\t\tadd.w\td4,a4\n';
    if (flag) empty += '\t\t\t\tsub.w\td4,a6\n';
  } else if (num !== 0) {
    if (num <= 8) {
      empty += '\t\t\t\taddq.w\t@SH,a4\n';
      if (flag) empty += '\t\t\t\tsubq.w\t@SH,a6\n';
    } else {
      empty += '\t\t\t\tadd.w\t@SH,a4\n';
      if (flag) empty += '\t\t\t\tsub.w\t@SH,a6\n';
    }
  }
  empty += '\t\t\t\tmoveq\t#0,d4\n';
  const voice = (n: 1 | 2 | 3, check: boolean): void => {
    empty += `\t\t\t\tmove.w\tAK_OpInstance+AK_CHORD${n}+@IN(a5),d4\n`;
    empty += `\t\t\t\tadd.l\t@N${n},AK_OpInstance+AK_CHORD${n}+@IN(a5)\n`;
    if (check) {
      empty += '\t\t\t\tcmp.l\ta6,d4\n';
      empty = empty + `\t\t\t\tbge.s\t.ChordEnd${n}_` + st.localLabel + '\n';
    }
    empty += '\t\t\t\tmove.b\t(a4,d4.l),d5\n';
    empty += '\t\t\t\text.w\td5\n';
    empty += '\t\t\t\tadd.w\td5,d6\n';
    if (check) empty = empty + `.ChordEnd${n}_` + st.localLabel + '\n';
  };
  if (chordValue !== '#0') voice(1, chk[1]!);
  if (chordValue2 !== '#0' && chordValue2 !== chordValue) voice(2, chk[2]!);
  if (chordValue3 !== '#0' && chordValue3 !== chordValue && chordValue3 !== chordValue2) voice(3, chk[3]!);
  empty += '\t\t\t\tmove.w\t#255,d5\n';
  empty += '\t\t\t\tcmp.w\td5,d6\n';
  empty = empty + '\t\t\t\tblt.s\t.NoClampMaxChord_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td5,d6\n';
  empty = empty + '\t\t\t\tbra.s\t.NoClampMinChord_' + st.localLabel + '\n';
  empty = empty + '.NoClampMaxChord_' + st.localLabel + '\n';
  empty += '\t\t\t\tnot.w\td5\n';
  empty += '\t\t\t\tcmp.w\td5,d6\n';
  empty = empty + '\t\t\t\tbge.s\t.NoClampMinChord_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.w\td5,d6\n';
  empty = empty + '.NoClampMinChord_' + st.localLabel + '\n';
  empty += '\t\t\t\tasl.w\t#7,d6\n';
  empty += '\t\t\t\tmove.w\td6,@OR\n';
  empty = empty.replaceAll('@OR', newValue);
  empty = empty.replaceAll('@IN', newValue2);
  empty = empty.replaceAll('@BS', instanceOffset);
  empty = empty.replaceAll('@SH', text);
  empty = empty.replaceAll('@N1', chordValue);
  empty = empty.replaceAll('@N2', chordValue2);
  empty = empty.replaceAll('@N3', chordValue3);
  st.currentWordInstance += 6;
  return empty;
}

/** aklang2asm 1.23 ChordGenWide (-16 / -unz): every voice halved, summed in 32 bit,
 *  limited to a word with swap / eor; the shift is samples, so twice the bytes. */
function chordGenWide(st: AkGenState, outReg: string, instance: string, basesample: string,
  notes: string[], shift: string, shiftInt: number, check: boolean[]): string {
  const flag = check[1] || check[2] || check[3];
  let e = '';
  e += '\t\t\t\tmove.l\tAK_SmpAddr+@BS(a5),a4\n';
  if (check[0] || flag) e += '\t\t\t\tmove.l\tAK_SmpLen+@BS(a5),a6\n';
  if (check[0]) {
    e += '\t\t\t\tmoveq\t#0,d6\n';
    e += '\t\t\t\tcmp.l\ta6,d7\n';
    e += '\t\t\t\tbge.s\t.ChordEnd0_' + st.localLabel + '\n';
  }
  e += '\t\t\t\tmove.l\td7,d4\n';
  e += '\t\t\t\tadd.l\td4,d4\n';
  e += '\t\t\t\tmove.w\t(a4,d4.l),d6\n';
  e += '\t\t\t\tasr.w\t#1,d6\n';
  e += '\t\t\t\text.l\td6\n';
  if (check[0]) e += '.ChordEnd0_' + st.localLabel + '\n';
  if (!shift.includes('#')) {
    e += '\t\t\t\tmove.w\t@SH,d4\n';
    e += '\t\t\t\tand.w\t#255,d4\n';
    e += '\t\t\t\tadd.w\td4,a4\n';
    e += '\t\t\t\tadd.w\td4,a4\n';
    if (flag) e += '\t\t\t\tsub.w\td4,a6\n';
  } else if (shiftInt !== 0) {
    e += shiftInt * 2 > 8 ? '\t\t\t\tadd.w\t#' + shiftInt * 2 + ',a4\n' : '\t\t\t\taddq.w\t#' + shiftInt * 2 + ',a4\n';
    if (flag) e += '\t\t\t\tsub.w\t#' + shiftInt + ',a6\n';
  }
  for (let i = 0; i < 3; i++) {
    if (notes[i] === '#0' || (i >= 1 && notes[i] === notes[0]) || (i === 2 && notes[i] === notes[1])) continue;
    const v = 'AK_OpInstance+AK_CHORD' + (i + 1) + '+@IN(a5)';
    e += '\t\t\t\tmoveq\t#0,d4\n';
    e += '\t\t\t\tmove.w\t' + v + ',d4\n';
    e += '\t\t\t\tadd.l\t' + notes[i] + ',' + v + '\n';
    if (check[i + 1]) {
      e += '\t\t\t\tcmp.l\ta6,d4\n';
      e += '\t\t\t\tbge.s\t.ChordEnd' + (i + 1) + '_' + st.localLabel + '\n';
    }
    e += '\t\t\t\tadd.l\td4,d4\n';
    e += '\t\t\t\tmove.w\t(a4,d4.l),d5\n';
    e += '\t\t\t\tasr.w\t#1,d5\n';
    e += '\t\t\t\text.l\td5\n';
    e += '\t\t\t\tadd.l\td5,d6\n';
    if (check[i + 1]) e += '.ChordEnd' + (i + 1) + '_' + st.localLabel + '\n';
  }
  e += '\t\t\t\tmove.w\td6,d5\n';
  e += '\t\t\t\text.l\td5\n';
  e += '\t\t\t\tcmp.l\td6,d5\n';
  e += '\t\t\t\tbeq.s\t.NoClampChord_' + st.localLabel + '\n';
  e += '\t\t\t\tswap\td6\n';
  e += '\t\t\t\teor.w\t#$7fff,d6\n';
  e += '.NoClampChord_' + st.localLabel + '\n';
  e += '\t\t\t\tmove.w\td6,@OR\n';
  e = e.replaceAll('@OR', outReg);
  e = e.replaceAll('@IN', instance);
  e = e.replaceAll('@BS', basesample);
  e = e.replaceAll('@SH', shift);
  st.currentWordInstance += 6;
  return e;
}

/** aklang2asm 1.23 ChordChecks: [base, voice1, voice2, voice3] — whether that
 *  read can reach the end of the source. Unknown / non-earlier sources check all. */
function chordChecks(st: AkGenState, source: string, notes: number[], shift: string): boolean[] {
  const ratio = [0, 271, 287, 304, 322, 342, 362, 383, 406, 430, 456, 483, 512];
  const res = [true, true, true, true];
  const cur = st.instrumentLengthInt.length - 1;
  const src = /^-?\d+$/.test(source) ? Number.parseInt(source, 10) : -1;
  if (src < 0 || src >= cur) return res;
  const len = st.instrumentLengthInt[cur]!;
  const srcLen = st.instrumentLengthInt[src]!;
  const sh = shift.includes('#') ? Number.parseInt(shift.substring(1), 10) : 255;
  res[0] = len > srcLen;
  for (let i = 0; i < 3; i++) res[i + 1] = Math.trunc(((len - 1) * ratio[notes[i]!]!) / 256) >= srcLen - sh; // C# long division
  return res;
}

/** aklang2asm 1.23 ReadSample: 8-bit, the byte at before(a4,index.l) → word; 16-bit (-16 /
 *  -unz), the word at 2·before(a4 + index, index.l). */
function readSample(st: AkGenState, index: string, before: string, target: string): string {
  if (st.wide) {
    return '\t\t\t\tadd.l\t' + index + ',a4\n'
      + '\t\t\t\tmove.w\t' + (before === '' ? '' : String(Number.parseInt(before, 10) * 2)) + '(a4,' + index + '.l),' + target + '\n';
  }
  return '\t\t\t\tmove.b\t' + before + '(a4,' + index + '.l),' + target + '\n'
    + '\t\t\t\tasl.w\t#8,' + target + '\n';
}

/** aklang2asm 1.23 Clone. dan-script: clone(smp,src, offset[, transpose]).
 *  inputs[1]=source instrument (-> GetInstanceOffset *4 -> @BS), inputs[2]=
 *  offset; a non-zero inputs[3] (transpose) goes to CloneTranspose. */
export function clone(st: AkGenState, output: string, inputs: string[]): string {
  if (inputs.length > 3 && inputs[3] !== '0') return cloneTranspose(st, output, inputs, false);
  const newValue = remapVarToRegisterOrImmediate(output);
  const instanceOffset = getInstanceOffset(inputs[1]!, 4);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  const num = text.includes('#') ? Number.parseInt(inputs[2]!, 10) : 0;
  let text2 = '';
  if (num > 0) {
    text2 += '\t\t\t\tmove.l\td7,d6\n';
    text2 = num > 8 ? text2 + '\t\t\t\tadd.l\t@OS,d6\n' : text2 + '\t\t\t\taddq.l\t@OS,d6\n';
  }
  text2 += '\t\t\t\tmoveq\t#0,@OR\n';
  text2 =
    num <= 0
      ? text2 + '\t\t\t\tcmp.l\tAK_SmpLen+@BS(a5),d7\n'
      : text2 + '\t\t\t\tcmp.l\tAK_SmpLen+@BS(a5),d6\n';
  text2 = text2 + '\t\t\t\tbge.s\t.NoClone_' + st.localLabel + '\n';
  text2 += '\t\t\t\tmove.l\tAK_SmpAddr+@BS(a5),a4\n';
  text2 += readSample(st, num > 0 ? 'd6' : 'd7', '', '@OR');
  text2 = text2 + '.NoClone_' + st.localLabel + '\n';
  text2 = text2.replaceAll('@OR', newValue);
  text2 = text2.replaceAll('@BS', instanceOffset);
  return text2.replaceAll('@OS', text);
}

/** aklang2asm 1.23 CloneReverse (label `.NoCloneR_`, transpose → CloneTranspose). */
export function cloneReverse(st: AkGenState, output: string, inputs: string[]): string {
  if (inputs.length > 3 && inputs[3] !== '0') return cloneTranspose(st, output, inputs, true);
  const newValue = remapVarToRegisterOrImmediate(output);
  const instanceOffset = getInstanceOffset(inputs[1]!, 4);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  const num = text.includes('#') ? Number.parseInt(inputs[2]!, 10) : 0;
  let empty = '';
  empty += '\t\t\t\tmove.l\td7,d6\n';
  if (num > 0) {
    empty = num > 8 ? empty + '\t\t\t\tadd.l\t@OS,d6\n' : empty + '\t\t\t\taddq.l\t@OS,d6\n';
  }
  empty += '\t\t\t\tmoveq\t#0,@OR\n';
  empty += '\t\t\t\tcmp.l\tAK_SmpLen+@BS(a5),d6\n';
  empty = empty + '\t\t\t\tbge.s\t.NoCloneR_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.l\tAK_SmpAddr+@BS+4(a5),a4\n';
  empty += '\t\t\t\tneg.l\td6\n';
  empty += readSample(st, 'd6', '-1', '@OR');
  empty = empty + '.NoCloneR_' + st.localLabel + '\n';
  empty = empty.replaceAll('@OR', newValue);
  empty = empty.replaceAll('@BS', instanceOffset);
  return empty.replaceAll('@OS', text);
}

/** aklang2asm 1.12+/1.23 CloneTranspose: 16.16 position in AK_OpInstance, step
 *  65536 + (t<0 ? t : 2t), immediate or from a variable (@TR). */
export function cloneTranspose(st: AkGenState, output: string, inputs: string[], reverse: boolean): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const instanceOffset = getInstanceOffset(inputs[1]!, 4);
  const text = remapVarToRegisterOrImmediate(inputs[2]!);
  const num = text.includes('#') ? Number.parseInt(inputs[2]!, 10) : 0;
  const text2 = remapVarToRegisterOrImmediate(inputs[3]!);
  const newValue2 = String(st.currentWordInstance * 2);
  let t = '';
  if (!text2.includes('#')) {
    t += '\t\t\t\tmove.w\t@TR,d5\n';
    t += '\t\t\t\text.l\td5\n';
    t = t + '\t\t\t\tbmi.s\t.CloneTrNeg_' + st.localLabel + '\n';
    t += '\t\t\t\tadd.l\td5,d5\n';
    t = t + '.CloneTrNeg_' + st.localLabel + '\n';
    t += '\t\t\t\tadd.l\t#65536,d5\n';
  }
  t += '\t\t\t\tmove.l\tAK_OpInstance+@IN(a5),d6\n';
  t += '\t\t\t\tclr.w\td6\n';
  t += '\t\t\t\tswap\td6\n';
  if (num > 0) t = num > 8 ? t + '\t\t\t\tadd.l\t@OS,d6\n' : t + '\t\t\t\taddq.l\t@OS,d6\n';
  t += '\t\t\t\tmoveq\t#0,@OR\n';
  t += '\t\t\t\tcmp.l\tAK_SmpLen+@BS(a5),d6\n';
  t = t + '\t\t\t\tbge.s\t.NoCloneT_' + st.localLabel + '\n';
  if (!text2.includes('#')) {
    t += '\t\t\t\tadd.l\td5,AK_OpInstance+@IN(a5)\n';
  } else {
    const num2 = Number.parseInt(inputs[3]!, 10);
    t = t + '\t\t\t\tadd.l\t#' + (65536 + (num2 < 0 ? num2 : 2 * num2)) + ',AK_OpInstance+@IN(a5)\n';
  }
  if (!reverse) {
    t += '\t\t\t\tmove.l\tAK_SmpAddr+@BS(a5),a4\n';
    t += readSample(st, 'd6', '', '@OR');
  } else {
    t += '\t\t\t\tmove.l\tAK_SmpAddr+@BS+4(a5),a4\n';
    t += '\t\t\t\tneg.l\td6\n';
    t += readSample(st, 'd6', '-1', '@OR');
  }
  t = t + '.NoCloneT_' + st.localLabel + '\n';
  t = t.replaceAll('@OR', newValue);
  t = t.replaceAll('@BS', instanceOffset);
  t = t.replaceAll('@OS', text);
  t = t.replaceAll('@TR', text2);
  t = t.replaceAll('@IN', newValue2);
  st.currentWordInstance += 2;
  return t;
}

/** aklang2asm 1.23 ImportedSample (delta-coded slot; label `.NoCloneIS_`).
 *  dan-script: imported_sample(smp,N); inputs[1]=slot (-> *4 -> @BS). */
export function importedSample(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const instanceOffset = getInstanceOffset(inputs[1]!, 4);
  const num = parseInt(inputs[1]!, 10);
  if (num < st.externalSampleAdpcm.length && st.externalSampleAdpcm[num]) {
    return importedSampleAdpcm(st, newValue, instanceOffset);
  }
  let empty = '';
  empty += '\t\t\t\tmoveq\t#0,@OR\n';
  empty += '\t\t\t\tcmp.l\tAK_ExtSmpLen+@BS(a5),d7\n';
  empty = empty + '\t\t\t\tbge.s\t.NoCloneIS_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.l\tAK_ExtSmpAddr+@BS(a5),a4\n';
  // 1.23 inlines this 8-bit read (imports stay 8 bit under -16 / -unz too).
  empty += '\t\t\t\tmove.b\t(a4,d7.l),@OR\n';
  empty += '\t\t\t\tasl.w\t#8,@OR\n';
  empty = empty + '.NoCloneIS_' + st.localLabel + '\n';
  empty = empty.replaceAll('@OR', newValue);
  return empty.replaceAll('@BS', instanceOffset);
}

/** aklang2asm 1.23 ImportedSampleAdpcm (label `.NoAdpcmIS_`): decodes the slot
 *  sequentially through `AK_AdpcmNext`, with the decoder state (value, step) in
 *  one word-instance pair; 8-bit output keeps only the high byte. */
function importedSampleAdpcm(st: AkGenState, outReg: string, basesample: string): string {
  const num = st.currentWordInstance * 2;
  st.usedAdpcm = true;
  let empty = '';
  empty += '\t\t\t\tmoveq\t#0,@OR\n';
  empty += '\t\t\t\tcmp.l\tAK_ExtSmpLen+@BS(a5),d7\n';
  empty = empty + '\t\t\t\tbge.s\t.NoAdpcmIS_' + st.localLabel + '\n';
  empty += '\t\t\t\tmove.l\tAK_ExtSmpAddr+@BS(a5),a4\n';
  empty += '\t\t\t\tlea\t\tAK_OpInstance+@IN(a5),a6\n';
  empty += '\t\t\t\tbsr\t\tAK_AdpcmNext\n';
  empty += '\t\t\t\tmove.w\td6,@OR\n';
  if (!st.wide) empty += '\t\t\t\tclr.b\t@OR\n'; // 16 bit keeps the decoder's full value (1.20+)
  empty = empty + '.NoAdpcmIS_' + st.localLabel + '\n';
  empty = empty.replaceAll('@OR', outReg);
  empty = empty.replaceAll('@BS', basesample);
  empty = empty.replaceAll('@IN', String(num));
  st.currentWordInstance += 2;
  return empty;
}

/**
 * Program.cs LoopGenerator 1637-1687. Not an OpGen: invoked by the per-instrument
 * interleave hook (Main, instrumentLoop=="Y") with the header repeat fields and
 * the instrument index. `instrument` is the 0-based index (String(j)); the
 * GetInstanceOffset(instrument,4) call yields its byte offset (always parses).
 * Mutates st.fineProgressLength += repeat_length.
 */
export function loopGenerator(
  st: AkGenState,
  repeatLength: string,
  repeatOffset: string,
  instrument: string,
): string {
  // aklang2asm 1.14+/1.23: crossfade fd = min(repeat length, repeat offset)
  // samples ending at the loop end, constant step 8388352/fd (no divs).
  const instanceOffset = getInstanceOffset(instrument, 4);
  const num = Number.parseInt(repeatLength, 10);
  const num2 = Number.parseInt(repeatOffset, 10);
  const fd = Math.min(num, num2);
  if (fd <= 0) return '\t\t\t\t; no crossfade: the loop starts at the beginning of the sample\n';
  const start = num2 + num - fd;
  const step = Math.trunc(8388352 / fd);
  st.fineProgressLength += fd;
  let empty = '';
  empty += fd <= 127 ? '\t\t\t\tmoveq\t#@FD,d7\n' : '\t\t\t\tmove.l\t#@FD,d7\n';
  empty += '\t\t\t\tmove.l\tAK_SmpAddr+@IN(a5),a0\n';
  const stBytes = st.wide ? start * 2 : start;
  const rlBytes = st.wide ? num * 2 : num;
  empty = stBytes >= 32768 ? empty + '\t\t\t\tadd.l\t#@ST,a0\n' : empty + '\t\t\t\tlea\t\t@ST(a0),a0\n';
  if (rlBytes <= 32768) {
    empty += '\t\t\t\tlea\t\t-@RL(a0),a1\n';
  } else {
    empty += '\t\t\t\tmove.l\ta0,a1\n';
    empty += '\t\t\t\tsub.l\t#@RL,a1\n';
  }
  empty += '\t\t\t\tmoveq\t#0,d4\n';
  empty += '\t\t\t\tmove.l\t#32767<<8,d5\n';
  empty += '\t\t\t\tmove.l\t#@DT,d6\n';
  empty = empty + '.LoopGen_' + instrument + '\n';
  empty += '\t\t\t\tmove.l\td4,d2\n';
  empty += '\t\t\t\tasr.l\t#8,d2\n';
  empty += '\t\t\t\tmove.l\td5,d3\n';
  empty += '\t\t\t\tasr.l\t#8,d3\n';
  if (st.wide) {
    empty += '\t\t\t\tmove.w\t(a0),d0\n';
    empty += '\t\t\t\tmove.w\t(a1)+,d1\n';
  } else {
    empty += '\t\t\t\tmove.b\t(a0),d0\n';
    empty += '\t\t\t\tmove.b\t(a1)+,d1\n';
    empty += '\t\t\t\text.w\td0\n';
    empty += '\t\t\t\text.w\td1\n';
  }
  empty += '\t\t\t\tmuls\td3,d0\n';
  empty += '\t\t\t\tmuls\td2,d1\n';
  empty += '\t\t\t\tadd.l\td1,d0\n';
  empty += '\t\t\t\tadd.l\td0,d0\n';
  empty += '\t\t\t\tswap\td0\n';
  empty += st.wide ? '\t\t\t\tmove.w\td0,(a0)+\n' : '\t\t\t\tmove.b\td0,(a0)+\n';
  empty += '\t\t\t\tadd.l\td6,d4\n';
  empty += '\t\t\t\tsub.l\td6,d5\n';
  empty += '\n';
  empty += '\t\t\t\tifne\tAK_USE_PROGRESS\n';
  empty += '\t\t\t\t\tifne\tAK_FINE_PROGRESS\n';
  empty += '\t\t\t\t\t\taddq.l\t#1,(a3)\n';
  empty += '\t\t\t\t\tendif\n';
  empty += '\t\t\t\tendif\n';
  empty += '\n';
  empty += '\t\t\t\tsubq.l\t#1,d7\n';
  empty = empty + '\t\t\t\tbne.s\t.LoopGen_' + instrument + '\n';
  empty = empty.replaceAll('@IN', instanceOffset);
  empty = empty.replaceAll('@FD', String(fd));
  empty = empty.replaceAll('@ST', String(stBytes));
  empty = empty.replaceAll('@RL', String(rlBytes));
  return empty.replaceAll('@DT', String(step));
}

/**
 * Program.cs SampleMixer (1.23). 42 words of op instance per mixer:
 *   +0 row countdown, +2 next row, then per track (4 + track*20) sample address .l,
 *   length .l, 16.16 position .l, step .l, volume .w.
 * Inputs: slot, rowLength, n, then n × (row, track, source, step, volume).
 */
export function sampleMixer(st: AkGenState, output: string, inputs: string[]): string {
  const newValue = remapVarToRegisterOrImmediate(output);
  const num = parseInt(inputs[1]!, 10);
  const num2 = parseInt(inputs[2]!, 10);
  const instanceVal = st.currentWordInstance * 2;
  const v = (offset: number): string => 'AK_OpInstance+' + (instanceVal + offset) + '(a5)';
  const voice = (track: number): number => 4 + track * 20;
  // SortedDictionary<row, List<event>>: rows ascending, events in script order.
  const rows = new Map<number, number[][]>();
  const used = [false, false, false, false];
  for (let i = 0; i < num2; i++) {
    const at = 3 + i * 5;
    const ev = [0, 1, 2, 3, 4].map((k) => parseInt(inputs[at + k]!, 10));
    if (!rows.has(ev[0]!)) rows.set(ev[0]!, []);
    rows.get(ev[0]!)!.push(ev);
    used[ev[1]!] = true;
  }
  let e = '';
  e += '\t\t\t\ttst.w\t' + v(0) + '\n';
  e += '\t\t\t\tbne.w\t.MixNoRow_' + st.localLabel + '\n';
  e += '\t\t\t\tmove.w\t' + v(2) + ',d4\n';
  e += '\t\t\t\tcmp.w\t#16,d4\n';
  e += '\t\t\t\tbhs.w\t.MixNoRow_' + st.localLabel + '\n';
  e += '\t\t\t\taddq.w\t#1,' + v(2) + '\n';
  e += '\t\t\t\tmove.w\t#' + num + ',' + v(0) + '\n';
  for (const key of [...rows.keys()].sort((a, b) => a - b)) {
    e += '\t\t\t\tcmp.w\t#' + key + ',d4\n';
    e += '\t\t\t\tbne.w\t.MixRow' + key + '_' + st.localLabel + '\n';
    for (const ev of rows.get(key)!) {
      const n4 = voice(ev[1]!);
      if (ev[2]! < 0) {
        e += '\t\t\t\tclr.l\t' + v(n4 + 4) + '\n';
        continue;
      }
      e += '\t\t\t\tmove.l\tAK_SmpAddr+' + ev[2]! * 4 + '(a5),' + v(n4) + '\n';
      e += '\t\t\t\tmove.l\tAK_SmpLen+' + ev[2]! * 4 + '(a5),' + v(n4 + 4) + '\n';
      e += '\t\t\t\tclr.l\t' + v(n4 + 8) + '\n';
      e += '\t\t\t\tmove.l\t#' + ev[3]! + ',' + v(n4 + 12) + '\n';
      e += '\t\t\t\tmove.w\t#' + ev[4]! + ',' + v(n4 + 16) + '\n';
    }
    e += '.MixRow' + key + '_' + st.localLabel + '\n';
  }
  e += '.MixNoRow_' + st.localLabel + '\n';
  e += '\t\t\t\tsubq.w\t#1,' + v(0) + '\n';
  e += '\t\t\t\tmoveq\t#0,d5\n';
  for (let j = 0; j < 4; j++) {
    if (!used[j]) continue;
    const n5 = voice(j);
    e += '\t\t\t\tmove.l\t' + v(n5 + 8) + ',d6\n';
    e += '\t\t\t\tclr.w\td6\n';
    e += '\t\t\t\tswap\td6\n';
    e += '\t\t\t\tcmp.l\t' + v(n5 + 4) + ',d6\n';
    e += '\t\t\t\tbge.s\t.MixVoice' + j + '_' + st.localLabel + '\n';
    e += '\t\t\t\tmove.l\t' + v(n5) + ',a4\n';
    if (st.wide) {
      e += '\t\t\t\tadd.l\td6,a4\n';
      e += '\t\t\t\tmove.w\t(a4,d6.l),d4\n';
    } else {
      e += '\t\t\t\tmove.b\t(a4,d6.l),d4\n';
      e += '\t\t\t\text.w\td4\n';
    }
    e += '\t\t\t\tmuls\t' + v(n5 + 16) + ',d4\n';
    e += '\t\t\t\tadd.l\td4,d5\n';
    e += '\t\t\t\tmove.l\t' + v(n5 + 12) + ',d6\n';
    e += '\t\t\t\tadd.l\td6,' + v(n5 + 8) + '\n';
    e += '.MixVoice' + j + '_' + st.localLabel + '\n';
  }
  e += st.wide ? '\t\t\t\tasr.l\t#6,d5\n' : '\t\t\t\tasl.l\t#2,d5\n';
  e += '\t\t\t\tcmp.l\t#32767,d5\n';
  e += '\t\t\t\tble.s\t.MixNoMax_' + st.localLabel + '\n';
  e += '\t\t\t\tmove.w\t#32767,d5\n';
  e += '\t\t\t\tbra.s\t.MixDone_' + st.localLabel + '\n';
  e += '.MixNoMax_' + st.localLabel + '\n';
  e += '\t\t\t\tcmp.l\t#-32768,d5\n';
  e += '\t\t\t\tbge.s\t.MixDone_' + st.localLabel + '\n';
  e += '\t\t\t\tmove.w\t#-32768,d5\n';
  e += '.MixDone_' + st.localLabel + '\n';
  e += '\t\t\t\tmove.w\td5,@OR\n';
  e = e.replaceAll('@OR', newValue);
  st.currentWordInstance += 42;
  return e;
}

/** Program.cs BB: one indented instruction line. */
const BB = (instruction: string): string => '\t\t\t\t' + instruction + '\n';

/**
 * Program.cs BytebeatOp (1.23): `vN = bytebeat(gain, formula)`. The formula (after
 * the first comma, up to the last `)`) is parsed with the same parser as V1.5 and
 * compiled to a d4 expression over t = d7 (BytebeatExpr), then centred, scaled by
 * the gain (128 = none, a power of two = asr, else muls) and stored.
 */
export function bytebeatOp(st: AkGenState, output: string, _inputs: string[], line: string): string {
  const open = line.indexOf('(');
  const close = line.lastIndexOf(')');
  const text = line.substring(open + 1, close);
  const comma = text.indexOf(',');
  const gain = remapVarToRegisterOrImmediate(text.substring(0, comma).trim());
  const formula = text.substring(comma + 1);
  const parsed = tryParseBytebeat(formula);
  if (!parsed.ok) throw new Error(`Error in bytebeat formula '${formula}': ${parsed.error}`);
  const out = remapVarToRegisterOrImmediate(output);
  const labels = { n: 0 };
  const label = (name: string): string => '.BB' + name + '_' + st.localLabel + '_' + labels.n++;
  let e = bytebeatExpr(parsed.node, label);
  e += BB('lsl.w\t#8,d4');
  e += BB('eor.w\t#$8000,d4');
  if (gain === '#128') return e + BB('move.w\td4,' + out);
  if (Object.prototype.hasOwnProperty.call(st.mulRightShifts, gain)) {
    e += BB('asr.w\t' + st.mulRightShifts[gain]! + ',d4');
    return e + BB('move.w\td4,' + out);
  }
  if (gain.includes('#')) {
    e += BB('muls\t' + gain + ',d4');
  } else {
    e += BB('move.w\t' + gain + ',d5');
    e += BB('and.w\t#255,d5');
    e += BB('muls\td5,d4');
  }
  e += BB('asr.l\t#7,d4');
  return e + BB('move.w\td4,' + out);
}

/** Program.cs BytebeatOperand: an immediate / t operand needs no evaluation. */
function bytebeatOperand(n: BytebeatNode): string | null {
  if (n.op === 'Const') return '#' + n.value;
  if (n.op === 'T') return 'd7';
  return null;
}

/** Program.cs BytebeatExpr: the value of `n` into d4 (d5 / d6 / the stack as scratch). */
function bytebeatExpr(n: BytebeatNode, label: (name: string) => string): string {
  switch (n.op) {
    case 'Const': return BB(n.value < 128 ? 'moveq\t#' + n.value + ',d4' : 'move.w\t#' + n.value + ',d4');
    case 'T': return BB('move.w\td7,d4');
    case 'Neg': return bytebeatExpr(n.a!, label) + BB('neg.w\td4');
    case 'Not': return bytebeatExpr(n.a!, label) + BB('not.w\td4');
    case 'LogNot': return bytebeatExpr(n.a!, label) + BB('tst.w\td4') + BB('seq\td4') + BB('and.w\t#1,d4');
    case 'Cond': {
      const elseL = label('Else');
      const endL = label('End');
      let t2 = bytebeatExpr(n.a!, label) + BB('tst.w\td4') + BB('beq\t' + elseL);
      t2 = t2 + bytebeatExpr(n.b!, label) + BB('bra\t' + endL);
      return t2 + elseL + '\n' + bytebeatExpr(n.c!, label) + endL + '\n';
    }
    default: {
      let operand = bytebeatOperand(n.b!);
      let t2 = bytebeatExpr(n.a!, label);
      if (operand === null) {
        t2 += BB('move.w\td4,-(sp)');
        t2 += bytebeatExpr(n.b!, label);
        t2 += BB('move.w\td4,d5');
        t2 += BB('move.w\t(sp)+,d4');
        operand = 'd5';
      }
      const flag = operand.startsWith('#');
      const num = flag ? n.b!.value : 0;
      switch (n.op) {
        case 'Add': return t2 + BB('add.w\t' + operand + ',d4');
        case 'Sub': return t2 + BB('sub.w\t' + operand + ',d4');
        case 'Mul': return t2 + BB('mulu.w\t' + operand + ',d4');
        case 'And': return t2 + BB('and.w\t' + operand + ',d4');
        case 'Or': return t2 + BB('or.w\t' + operand + ',d4');
        case 'Xor': return t2 + BB('eor.w\t' + operand + ',d4');
        case 'Shl': case 'Shr': {
          const ins = n.op === 'Shl' ? 'lsl.w\t' : 'lsr.w\t';
          if (!flag) return t2 + BB(ins + operand + ',d4');
          let sh = num & 0x3f;
          if (sh === 0) return t2;
          if (sh >= 16) return t2 + BB('moveq\t#0,d4');
          while (sh > 8) { t2 += BB(ins + '#8,d4'); sh -= 8; }
          return t2 + BB(ins + '#' + sh + ',d4');
        }
        case 'Div': case 'Mod': {
          const tail = (n.op === 'Mod' ? BB('swap\td6') : '') + BB('move.w\td6,d4');
          const div = BB('moveq\t#0,d6') + BB('move.w\td4,d6') + BB('divu.w\t' + operand + ',d6') + tail;
          if (flag) return t2 + (num === 0 ? BB('moveq\t#0,d4') : div);
          const div0 = label('Div0');
          const divEnd = label('DivEnd');
          t2 = t2 + BB('tst.w\t' + operand) + BB('beq.s\t' + div0) + div + BB('bra.s\t' + divEnd);
          return t2 + div0 + '\n' + BB('moveq\t#0,d4') + divEnd + '\n';
        }
        case 'LogAnd': case 'LogOr': {
          const and = n.op === 'LogAnd';
          if (flag) {
            if (and && num === 0) return t2 + BB('moveq\t#0,d4');
            if (!and && num !== 0) return t2 + BB('moveq\t#1,d4');
            return t2 + BB('tst.w\td4') + BB('sne\td4') + BB('and.w\t#1,d4');
          }
          t2 = t2 + BB('tst.w\td4') + BB('sne\td6') + BB('tst.w\t' + operand) + BB('sne\td4');
          return t2 + BB((and ? 'and.b\t' : 'or.b\t') + 'd6,d4') + BB('and.w\t#1,d4');
        }
        default: {
          const set = n.op === 'Lt' ? 'scs' : n.op === 'Le' ? 'sls' : n.op === 'Gt' ? 'shi'
            : n.op === 'Ge' ? 'scc' : n.op === 'Eq' ? 'seq' : 'sne';
          return t2 + BB('cmp.w\t' + operand + ',d4') + BB(set + '\td4') + BB('and.w\t#1,d4');
        }
      }
    }
  }
}

function stub(name: string): OpGen {
  return () => {
    throw new Error(`akgen: op '${name}' not implemented`);
  };
}

/**
 * Dispatch by the same `Contains("<name>(")` substring tests Main uses
 * (Program.cs 293-385). Order matters only where one name is a prefix of
 * another; we keep the original ordering.
 */
export const OP_DISPATCH: Array<{ match: string; gen: OpGen }> = [
  { match: 'bytebeat(', gen: bytebeatOp },
  { match: 'vol(', gen: volume },
  { match: 'osc_saw(', gen: oscSaw },
  { match: 'osc_tri(', gen: oscTri },
  { match: 'osc_sine(', gen: oscSine },
  { match: 'osc_pulse(', gen: oscPulse },
  { match: 'osc_noise(', gen: oscNoise },
  { match: 'sh(', gen: sampleHold },
  { match: 'envd(', gen: envDecay },
  { match: 'enva(', gen: envAttack },
  { match: 'mul(', gen: mul },
  { match: 'add(', gen: add },
  { match: 'ctrl(', gen: control },
  { match: 'dly_cyc(', gen: delay },
  { match: 'cmb_flt_n(', gen: combFilter },
  { match: 'reverb(', gen: reverb },
  { match: 'sv_flt_n(', gen: svFilter },
  { match: 'onepole_flt(', gen: onePoleFilter },
  { match: 'chordgen(', gen: chordGen },
  { match: 'clone(', gen: clone },
  { match: 'clone_reverse(', gen: cloneReverse },
  { match: 'samplemixer(', gen: sampleMixer },
  { match: 'imported_sample(', gen: importedSample },
  { match: 'distortion(', gen: distortion },
  { match: 'adsr(', gen: adsr },
];

export function dispatchOp(st: AkGenState, stmt: string, output: string, inputs: string[]): string {
  for (const { match, gen } of OP_DISPATCH) {
    if (stmt.includes(match)) return gen(st, output, inputs, stmt);
  }
  // Main has no else: an unrecognised statement contributes nothing.
  return '';
}
