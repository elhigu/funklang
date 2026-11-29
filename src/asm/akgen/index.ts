// emitAkGenerate(patch) — TypeScript port of Aklang2Asm's Main.
//
// We build the oracle's input (the dan-script) with the shipped emitDanScript,
// then parse it EXACTLY as Main does (Program.cs 131-227) so framework state is
// derived identically, then run the framework + op dispatch.

import type { Patch } from '../../patch/types';
import { emitDanScript } from '../../codegen/emit-inst';
import { newAkGenState } from './state';
import { emitFramework, type ParsedInstrument } from './framework';
import { dispatchOp } from './ops';

export function emitAkGenerate(patch: Patch): string {
  const script = emitDanScript(patch);
  const st = newAkGenState();

  // Main 198-228: split on '$'; first element is the imports line — up to 12
  // lengths, `<n>a` = a 4-bit ADPCM sample of n samples ((n+1)/2 bytes).
  const list = script.split('$');
  const importsRaw = list.shift()!;
  const importsClean = importsRaw.replace(/\r/g, '').replace(/\n/g, '').replace(/ /g, '');
  const pieces = importsClean.split(',');
  for (const piece of pieces) {
    const flag = piece.endsWith('a');
    const num = parseInt(flag ? piece.substring(0, piece.length - 1) : piece, 10);
    st.externalSampleLength.push(String(num));
    st.externalSampleLengthInt.push(num);
    st.externalSampleAdpcm.push(flag && num > 0);
    if (flag && num > 0) {
      st.externalAdpcm = true;
      st.externalSampleTotalLength += Math.trunc((num + 1) / 2);
    } else {
      st.externalDeltaLength += num;
      st.externalSampleTotalLength += num;
    }
  }
  st.externalSlots = Math.max(8, pieces.length);
  if (st.externalSlots > 12) throw new Error('Error: more than 12 external samples');

  // Main 212-234: parse each instrument segment.
  const parsed: ParsedInstrument[] = [];
  for (let j = 0; j < list.length; j++) {
    const seg = list[j]!.replace(/\r/g, '').replace(/\n/g, '');
    const onHash = seg.split('#');
    const headerStr = onHash[0]!.replace(/ /g, '');
    const header = headerStr.split(',');
    let statements = onHash[1]!.split(';');
    // Remove empty statements (Main 228-234).
    statements = statements.filter((s) => s.length > 0);
    parsed.push({ header, statements });
  }

  return emitFramework(st, parsed, (state, stmt) => {
    // Re-derive output + inputs exactly as Main 287-290.
    const output = stmt.substring(0, 2);
    const open = stmt.indexOf('(') + 1;
    const close = stmt.indexOf(')');
    const inputs = stmt.substring(open, close).replace(/ /g, '').split(',');
    return dispatchOp(state, stmt, output, inputs);
  });
}

/** aklang2asm 1.23 `-unz` (exemusic16.asm). */
export function emitAkGenerateUnz(_patch: Patch): string {
  throw new Error('akgen: -unz not implemented');
}

/** aklang2asm 1.23 `-arm` (arcmusic.asm). */
export function emitArmGenerate(_patch: Patch, _source = 'script.txt'): string {
  throw new Error('akgen: -arm not implemented');
}
