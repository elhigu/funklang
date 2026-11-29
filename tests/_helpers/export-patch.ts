// A synthetic patch that reaches every path of the V1.5 sample exports and of the
// 16-bit wide render: odd / tiny lengths, non-ASCII names, loops (with and without a
// crossfade), clone forward / reverse / transposed / self, chordgen, a plain and an
// ADPCM import, and a Sample Mixer. Built in code, so frozen digests over it guard the
// writers when the V1.5 oracle is not installed.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyPatch, emptySlot } from '../../src/patch/types';
import type { Patch, Slot } from '../../src/patch/types';
import { parseAkp, serializeAkp } from '../../src/fileio/akp';

const s = (fn: number, outVar: number, f: Partial<Slot> = {}): Slot => ({ ...emptySlot(), fn, outVar, ...f });
const loop = (): Slot => s(22, 1);

function ins(p: Patch, i: number, name: string, len: number, slots: Slot[], loopOffset = 0): void {
  const x = p.instruments[i]!;
  x.name = name; x.sampleLength = len; x.slots = slots;
  x.loopOffset = loopOffset; x.loopLength = len - loopOffset;
}

export function exportPatch(): Patch {
  const p = emptyPatch();
  ins(p, 0, 'saw äö — odd', 3001, [s(2, 1, { freqVal: 1200, gainVal: 100 })]);
  ins(p, 1, 'sine loop', 4000, [s(4, 1, { freqVal: 700, gainVal: 128 }), s(7, 2, { gainVal: 128, val1Value: 20 }), s(1, 1, { val1: 1, gain: 2 }), loop()], 1000);
  ins(p, 2, 'clone fwd tr', 3000, [s(17, 1, { gain: 1, gainVal: 0, freqVal: -9000, val2Value: 7 })]);
  ins(p, 3, 'clone rev', 2500, [s(17, 1, { gain: 1, gainVal: 1, val2Value: 3 })]);
  ins(p, 4, 'chord', 3000, [s(18, 1, { gain: 1, freq: 4, width: 7, val1: 12, val2Value: 5 })]);
  ins(p, 5, 'import plain', 1500, [s(20, 1, { gain: 0 })]);
  ins(p, 6, 'import adpcm', 1500, [s(20, 1, { gain: 1 })]);
  ins(p, 7, 'mixer', 6000, [s(25, 1, { gainVal: 0 })]);
  ins(p, 8, 'self clone', 3000, [s(2, 2, { freqVal: 300, gainVal: 80 }), s(17, 3, { gain: 8, gainVal: 0, freqVal: 2000 }), s(9, 1, { val1: 2, val2: 3 })]);
  ins(p, 9, 'two', 2, [s(2, 1, { freqVal: 500, gainVal: 64 })]);
  ins(p, 10, 'one', 1, [s(2, 1, { freqVal: 500, gainVal: 64 })]);
  ins(p, 12, 'noise loop @0', 2000, [s(6, 1, { gainVal: 90 }), loop()], 0);
  ins(p, 13, 'Ω name > 22 chars long, cut', 1234, [s(3, 1, { freqVal: 900, gainVal: 120 }), loop()], 300);
  p.importedSamples[0]!.data = Int8Array.from({ length: 900 }, (_, i) => Math.round(Math.sin(i / 9) * 100));
  p.importedSamples[1]!.data = Int8Array.from({ length: 1201 }, (_, i) => ((i * 7) & 0xff) - 128);
  p.importedSamples[1]!.adpcm = true;
  const pat = p.patterns[0]!;
  pat.speed = 2;
  pat.rows[0]![0] = { note: 13, instrument: 2, volume: 64 };
  pat.rows[1]![1] = { note: 20, instrument: 1, volume: 40 };
  pat.rows[3]![2] = { note: 25, instrument: 4, volume: 50 };
  pat.rows[6]![0] = { note: 1, instrument: 0, volume: 64 };
  return p;
}

/** The patch as V1.5 sees it: through the .akp writer and back (loops normalised on load). */
export function exportPatchLoaded(): Patch {
  return parseAkp(serializeAkp(exportPatch()));
}

/** Write a patch to a fresh tmp .akp for the oracle. */
export function writeTmpAkp(p: Patch, name = 'export.akp'): string {
  const path = join(mkdtempSync(join(tmpdir(), 'funklang-export-')), name);
  writeFileSync(path, serializeAkp(p));
  return path;
}
