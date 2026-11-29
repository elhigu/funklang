import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAkp } from '../../src/fileio/akp';
import { renderPatch, createRenderCache } from '../../src/dsp/engine';
import { corpusDir, hasCorpus } from '../../tools/external-paths';

// V1.5 renders the whole patch in instrument order, so the UI path is a
// whole-patch render with a per-instrument cache. Best-of-N timing: the suite
// runs in parallel workers, so any single measurement can be preempted.
const bestOf = (n: number, f: () => void): number => {
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const t0 = performance.now(); f(); const dt = performance.now() - t0;
    if (dt < best) best = dt;
  }
  return best;
};

describe.skipIf(!hasCorpus())('DSP performance', () => {
  const load = () => parseAkp(new Uint8Array(readFileSync(join(corpusDir(), 'Tecon - disco transmission.akp'))));

  it('renders the whole largest corpus patch in under 800ms (≈160ms alone; suite runs in parallel)', () => {
    const p = load();
    for (let i = 0; i < 3; i++) renderPatch(p); // JIT warm-up
    const best = bestOf(8, () => renderPatch(p));
    console.log(`whole patch render best-of-8: ${best.toFixed(1)}ms`);
    expect(best).toBeLessThan(800);
  });

  it('re-renders only the edited last instrument from the cache in under 60ms', () => {
    const p = load();
    const last = p.instruments.reduce((hi, ins, i) => (ins.sampleLength > 0 ? i : hi), 0);
    const cache = createRenderCache();
    renderPatch(p, 30, cache);
    const slot = p.instruments[last]!.slots.find((s) => s.fn !== 0)!;
    let flip = 0;
    const best = bestOf(10, () => { slot.gainVal = (slot.gainVal + 1 + (flip++ & 1)) & 0xff; renderPatch(p, 30, cache); });
    console.log(`cached edit of instrument ${last} best-of-10: ${best.toFixed(1)}ms`);
    expect(best).toBeLessThan(60);
  });
});
