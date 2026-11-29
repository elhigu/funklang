// Helpers shared by per-op tests. Construct a Patch with one instrument,
// serialize to a tmp .akp, run both the AmigaKlang V1.5 oracle and the JS
// engine, return both.

import { createHash } from 'node:crypto';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serializeAkp, parseAkp } from '../../src/fileio/akp';
import { emptyPatch } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';
import { renderInstrument } from '../../src/dsp/engine';
import { refRenderV15, refRenderWideV15, hasRefrenderV15 } from '../_helpers/refrender-v15';

/** Per-op oracle suites skip when the V1.5 harness is not built. */
export const oracleReady = hasRefrenderV15;

export function sha(buf: ArrayBufferView): string {
  return createHash('sha256').update(
    Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength),
  ).digest('hex');
}

/** Build a single-instrument patch with the given sampleLength and slots. */
export function makePatch(sampleLength: number, slots: Slot[]): Patch {
  const p = emptyPatch();
  const ins = p.instruments[0]!;
  ins.sampleLength = sampleLength;
  ins.slots = slots;
  return p;
}

/** Build a patch with N instruments populated; each entry is { sampleLength, slots }. */
export function makeMultiPatch(
  ...instrs: ReadonlyArray<{ sampleLength: number; slots: Slot[] }>
): Patch {
  const p = emptyPatch();
  for (let i = 0; i < instrs.length; i++) {
    const ins = p.instruments[i]!;
    ins.sampleLength = instrs[i]!.sampleLength;
    ins.slots = instrs[i]!.slots;
  }
  return p;
}

function writeTmp(patch: Patch): string {
  const dir = mkdtempSync(join(tmpdir(), 'funklang-dsp-'));
  const path = join(dir, 'test.akp');
  writeFileSync(path, serializeAkp(patch));
  return path;
}

/**
 * Full-precision comparison: V1.5 `RenderWide` (variable[1] per sample) vs
 * funklang's pre-truncation `sample`. Valid for instruments that do not read
 * other instruments (clone / chordgen read 16-bit sources in the wide render).
 */
export function runBoth(patch: Patch, idx = 0): { c: Int16Array; js: Int16Array } {
  // Both sides render the patch as LOADED from the same file (V1.5 normalises
  // loops on load; so does parseAkp).
  const c = refRenderWideV15(writeTmp(patch))[idx]!;
  const js = renderInstrument(parseAkp(serializeAkp(patch)), idx).sample;
  return { c, js };
}

/** 8-bit comparison (what the Amiga stores): V1.5 `RenderAll` vs funklang bytes. */
export function runBothBytes(patch: Patch, idx = 0): { c: Int8Array; js: Int8Array } {
  const c = refRenderV15(writeTmp(patch))[idx]!;
  const js = renderInstrument(parseAkp(serializeAkp(patch)), idx).bytes;
  return { c, js };
}

/** Equality fingerprint: length + sha. Cheap to diff in test output. */
export function fp(a: Int16Array | Int8Array): { len: number; sha: string } {
  return { len: a.length, sha: sha(a) };
}
