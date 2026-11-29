// The external-sample data (`a2` of AK_Generate) — a port of AmigaKlang V1.5
// `ExeCreator.BuildImportedSamples`, which V1.5 writes as `Isamp.raw` and the exe
// `incbin`s. Layout (matching aklang2asm 1.23's AK_ExtSmpAddr setup):
//   1. every non-ADPCM import, in slot order, delta-coded with ONE running delta
//      across the slots (AK_Generate undoes it in place: `.DeltaLoop`);
//   2. then every ADPCM import's packed blob ((n + 1) / 2 bytes), in slot order.
import type { Patch } from '../patch/types';
import { N_IMPORTS } from '../patch/types';
import { totalStoredImportLength, usesAdpcm } from '../patch/queries';
import { adpcmEncode } from '../dsp/adpcm';

export function buildImportedSamples(patch: Patch): Uint8Array {
  const out = new Uint8Array(totalStoredImportLength(patch));
  let n = 0;
  let prev = 0;
  for (let i = 0; i < N_IMPORTS; i++) {
    if (usesAdpcm(patch, i)) continue;
    for (const v of patch.importedSamples[i]!.data) {
      const b = v & 0xff;
      out[n++] = (b - prev) & 0xff;
      prev = b;
    }
  }
  for (let k = 0; k < N_IMPORTS; k++) {
    if (!usesAdpcm(patch, k)) continue;
    const blob = adpcmEncode(patch.importedSamples[k]!.data);
    out.set(blob, n);
    n += blob.length;
  }
  return out;
}
