// Pure read-only queries over a Patch. No mutation, no events.

import { DEFAULT_PATTERN_SPEED, N_IMPORTS, N_LEGACY_IMPORTS, defaultImportName } from './types';
import type { Instrument, Patch, Pattern } from './types';
import { diskSlots } from '../fileio/disk-slots';

/** True when an instrument has at least one non-empty (fn ≠ 0) slot. */
function instrumentIsPopulated(ins: Patch['instruments'][number]): boolean {
  return ins.slots.some((s) => s.fn !== 0);
}

/**
 * Index of the first instrument with any non-empty slot, or 0 when the
 * whole patch is blank. Used to decide which instrument to focus when a
 * patch is loaded, restored from autosave, or reverted.
 */
export function firstPopulatedInstrument(patch: Patch): number {
  const idx = patch.instruments.findIndex(instrumentIsPopulated);
  return idx < 0 ? 0 : idx;
}

/** True when no instrument in the patch has any non-empty slot. */
export function isPatchBlank(patch: Patch): boolean {
  return !patch.instruments.some(instrumentIsPopulated);
}

/** True when the instrument at `idx` exists and has no non-empty slot. */
export function instrumentIsEmpty(patch: Patch, idx: number): boolean {
  const ins = patch.instruments[idx];
  return !ins || !instrumentIsPopulated(ins);
}

// ── AmigaKlang V1.5 `Patch.cs` predicates (which .akp sections get written) ──

/** V1.5 `Pattern.IsDefault`: speed 6 and every cell empty. */
export function isDefaultPattern(p: Pattern): boolean {
  return p.speed === DEFAULT_PATTERN_SPEED
    && p.rows.every((r) => r.every((c) => c.note === 0 && c.instrument === 0 && c.volume === 0));
}

/** V1.5 `Patch.HasPatternData`: any pattern differs from the default. */
export function hasPatternData(patch: Patch): boolean {
  return patch.patterns.some((p) => !isDefaultPattern(p));
}

/** V1.5 `Patch.UsesAdpcm`: the slot is flagged ADPCM and holds data. */
export function usesAdpcm(patch: Patch, slot: number): boolean {
  const s = patch.importedSamples[slot];
  return !!s && s.adpcm && s.data.length > 0;
}

/** V1.5 `Patch.UsesImportExtensions`: an ADPCM import, or slot 9–12 has data or a
 *  non-default name. Decides the `.akp` `AKIM` section and the 12-length imports
 *  line of the dan-script. */
export function usesImportExtensions(patch: Patch): boolean {
  for (let i = 0; i < N_IMPORTS; i++) {
    if (usesAdpcm(patch, i)) return true;
    const s = patch.importedSamples[i];
    if (i >= N_LEGACY_IMPORTS && s && (s.data.length > 0 || s.name !== defaultImportName(i))) return true;
  }
  return false;
}

/** V1.5 `Patch.HasBytebeat(instr)`: a bytebeat (op 26) in on-disk slots 1–16. */
export function instrumentHasBytebeat(ins: Instrument): boolean {
  return diskSlots(ins).slice(0, 16).some((s) => s.fn === 26);
}

/** V1.5 `Patch.HasBytebeat()`: any instrument uses the bytebeat op. */
export function hasBytebeat(patch: Patch): boolean {
  return patch.instruments.some(instrumentHasBytebeat);
}

// ── Import budget (V1.5 `Patch.StoredImportLength` / `TotalStoredImportLength`) ──

/** V1.5's import budget: the editor flags a total above 32767 stored bytes. */
export const IMPORT_BUDGET = 32767;
/** V1.5 `MainForm.MaxImportLength`: the longest single import, in samples. */
export const MAX_IMPORT_LENGTH = 65535;

/** V1.5 `Patch.StoredImportLength`: bytes the slot takes in the exe ((n + 1) / 2 for ADPCM). */
export function storedImportLength(patch: Patch, slot: number): number {
  const n = patch.importedSamples[slot]?.data.length ?? 0;
  return usesAdpcm(patch, slot) ? Math.trunc((n + 1) / 2) : n;
}

/** V1.5 `Patch.TotalStoredImportLength`: the import bytes in the exe, ADPCM counting half. */
export function totalStoredImportLength(patch: Patch): number {
  let n = 0;
  for (let i = 0; i < N_IMPORTS; i++) n += storedImportLength(patch, i);
  return n;
}

/** Budget bytes left for `slot` (its own current data not counted). May be negative. */
export function importBudgetLeft(patch: Patch, slot: number): number {
  return IMPORT_BUDGET - (totalStoredImportLength(patch) - storedImportLength(patch, slot));
}

/** The longest (even) import `slot` can take within the budget and V1.5's 65535 cap. */
export function maxImportLength(patch: Patch, slot: number, adpcm: boolean): number {
  const left = Math.max(0, importBudgetLeft(patch, slot));
  const n = Math.min(MAX_IMPORT_LENGTH, adpcm ? 2 * left : left);
  return n - (n & 1);
}

/** V1.5 `Patch.UsesLoopGenerator`: the loop generator sits in (disk) slot 16. */
export function usesLoopGenerator(ins: Instrument): boolean {
  return diskSlots(ins)[15]?.fn === 22;
}

/** An instrument the V1.5 sample exports write: longer than 2 samples (`NumberOfInstruments`). */
export const isExportedInstrument = (ins: Instrument | undefined): boolean => !!ins && ins.sampleLength > 2;

/** V1.5 `Patch.HighestInstrument`: 1 + the last instrument longer than 2 samples (1 when none). */
export function highestInstrument(patch: Patch): number {
  let n = 0;
  for (let i = 0; i < 31; i++) if (isExportedInstrument(patch.instruments[i])) n = i;
  return n + 1;
}
