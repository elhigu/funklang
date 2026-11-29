// AmigaKlang V1.5 tagged file sections (AmigaKlang.Core PatchFile.cs).
//
// After the 8 legacy imports a V1.5 .akp may carry any number of sections, each
// `int32 tag, int32 version (1), payload`:
//   AKSQ  patterns          16 × { speed u8, 16 rows × 4 tracks × { note, instrument, volume } u8 }
//   AKIM  import extensions  12 ADPCM bools, then imports 9–12 in the legacy import layout
//   AKBB  bytebeat formulas  int32 count, then count × { instrument u8, slot u8, formula string }
//   AKTX  exe text           string
// V1.5 writes each only when needed, in that order, and reads them in any order;
// an unknown tag or a version above 1 is an error. A `.aki` may end with an AKBB
// section for its own instrument. See docs/format-notes.md.

import type { BinReader, BinWriter } from './binio';
import { diskSlots } from './disk-slots';
import {
  DEFAULT_EXE_TEXT,
  MAX_PATTERN_SPEED,
  N_IMPORTS,
  N_INSTRUMENTS,
  N_LEGACY_IMPORTS,
  PATTERN_ROWS,
  PATTERN_TRACKS,
} from '../patch/types';
import type { ImportedSample, Instrument, Patch, Slot } from '../patch/types';
import { hasPatternData, instrumentHasBytebeat, usesImportExtensions } from '../patch/queries';

export const TAG_PATTERNS = 1364413249; // "AKSQ"
export const TAG_IMPORTS = 1296649025; // "AKIM"
export const TAG_FORMULAS = 1111640897; // "AKBB"
export const TAG_EXE_TEXT = 1481919297; // "AKTX"
const SECTION_VERSION = 1;

/** On-disk slots per instrument that may hold a formula (V1.5 `Patch.Slots`). */
const FORMULA_SLOTS = 16;

function checkVersion(r: BinReader, what: string): void {
  const v = r.i32();
  if (v > SECTION_VERSION) throw new Error(`This patch needs a newer AmigaKlang (${what} format ${v})`);
}

// ── imports (legacy layout, shared by the 8-import block and AKIM) ──

export function writeImport(w: BinWriter, s: ImportedSample): void {
  w.cstr(s.name);
  w.i32(s.data.length);
  if (s.data.length > 0) w.bytes_(new Uint8Array(s.data.buffer, s.data.byteOffset, s.data.byteLength));
}

/** Reads one import's name + data into `s` (the ADPCM flag is left alone, like V1.5 `ReadImport`). */
export function readImport(r: BinReader, s: ImportedSample): void {
  s.name = r.cstr();
  const data = r.bytes_(r.i32());
  // Int8Array view over the same bytes (preserves length & sign for .NET sbyte interop)
  s.data = new Int8Array(data.buffer, data.byteOffset, data.byteLength);
}

// ── AKSQ ──

function writePatterns(w: BinWriter, patch: Patch): void {
  w.i32(TAG_PATTERNS);
  w.i32(SECTION_VERSION);
  for (const p of patch.patterns) {
    w.u8(p.speed);
    for (let row = 0; row < PATTERN_ROWS; row++) {
      for (let track = 0; track < PATTERN_TRACKS; track++) {
        const c = p.rows[row]![track]!;
        w.u8(c.note);
        w.u8(c.instrument);
        w.u8(c.volume);
      }
    }
  }
}

/** V1.5 `ReadPatterns`, including its load-time clamping. */
function readPatterns(r: BinReader, patch: Patch): void {
  checkVersion(r, 'pattern');
  for (const p of patch.patterns) {
    p.speed = Math.min(Math.max(r.u8(), 1), MAX_PATTERN_SPEED);
    for (let row = 0; row < PATTERN_ROWS; row++) {
      for (let track = 0; track < PATTERN_TRACKS; track++) {
        const note = r.u8();
        const instrument = r.u8();
        const volume = r.u8();
        p.rows[row]![track] = {
          note: note <= 36 ? note : 0,
          instrument: instrument <= 31 ? instrument : 0,
          volume: Math.min(volume, 64),
        };
      }
    }
  }
}

// ── AKIM ──

function writeImportExtensions(w: BinWriter, patch: Patch): void {
  w.i32(TAG_IMPORTS);
  w.i32(SECTION_VERSION);
  for (let i = 0; i < N_IMPORTS; i++) w.u8(patch.importedSamples[i]!.adpcm ? 1 : 0);
  for (let j = N_LEGACY_IMPORTS; j < N_IMPORTS; j++) writeImport(w, patch.importedSamples[j]!);
}

function readImportExtensions(r: BinReader, patch: Patch): void {
  checkVersion(r, 'import');
  for (let i = 0; i < N_IMPORTS; i++) patch.importedSamples[i]!.adpcm = r.u8() !== 0; // ReadBoolean
  for (let j = N_LEGACY_IMPORTS; j < N_IMPORTS; j++) readImport(r, patch.importedSamples[j]!);
}

// ── AKBB ──

/** V1.5 `WriteFormulas` for the given (patch index, instrument) pairs. */
export function writeFormulas(w: BinWriter, instruments: ReadonlyArray<readonly [number, Instrument]>): void {
  w.i32(TAG_FORMULAS);
  w.i32(SECTION_VERSION);
  const entries: [number, number, string][] = [];
  for (const [k, ins] of instruments) {
    const slots = diskSlots(ins);
    for (let l = 0; l < FORMULA_SLOTS; l++) {
      const s = slots[l]!;
      if (s.fn === 26) entries.push([k, l, s.formula ?? '']);
    }
  }
  w.i32(entries.length);
  for (const [k, l, f] of entries) {
    w.u8(k);
    w.u8(l);
    w.cstr(f);
  }
}

/**
 * V1.5 `ReadFormulas` after the tag. `instrument >= 0` forces every entry onto
 * that instrument (a `.aki`). Entries outside 31 instruments × 16 slots are
 * dropped, like V1.5.
 */
export function readFormulas(r: BinReader, onFormula: (instrument: number, slot: number, formula: string) => void,
  instrument = -1): void {
  checkVersion(r, 'formula');
  const n = r.i32();
  for (let i = 0; i < n; i++) {
    let k = r.u8();
    const l = r.u8();
    const text = r.cstr();
    if (instrument >= 0) k = instrument;
    if (k < N_INSTRUMENTS && l < FORMULA_SLOTS) onFormula(k, l, text);
  }
}

/** Puts `formula` on raw on-disk slot `l` (a copy, so shared slot objects stay untouched). */
export function attachFormula(rawSlots: Slot[], l: number, formula: string): void {
  const s = rawSlots[l];
  if (s) rawSlots[l] = { ...s, formula };
}

// ── AKTX ──

function writeExeText(w: BinWriter, patch: Patch): void {
  w.i32(TAG_EXE_TEXT);
  w.i32(SECTION_VERSION);
  w.cstr(patch.exeText);
}

function readExeText(r: BinReader, patch: Patch): void {
  checkVersion(r, 'text');
  patch.exeText = r.cstr();
}

// ── whole-patch section list ──

/** V1.5 `SavePatch` after the legacy imports: each section only when needed, in order. */
export function writeSections(w: BinWriter, patch: Patch): void {
  if (hasPatternData(patch)) writePatterns(w, patch);
  if (usesImportExtensions(patch)) writeImportExtensions(w, patch);
  if (patch.instruments.some(instrumentHasBytebeat)) {
    writeFormulas(w, patch.instruments.map((ins, k) => [k, ins] as const));
  }
  if (patch.exeText !== DEFAULT_EXE_TEXT) writeExeText(w, patch);
}

/** V1.5 `LoadPatch`'s section loop. Formulas land on `rawSlots[instrument][slot]`. */
export function readSections(r: BinReader, patch: Patch, rawSlots: Slot[][]): void {
  while (!r.eof) {
    const tag = r.i32();
    switch (tag) {
      case TAG_PATTERNS: readPatterns(r, patch); break;
      case TAG_IMPORTS: readImportExtensions(r, patch); break;
      case TAG_FORMULAS: readFormulas(r, (k, l, f) => attachFormula(rawSlots[k]!, l, f)); break;
      case TAG_EXE_TEXT: readExeText(r, patch); break;
      default: throw new Error('Error, unknown data after the imported samples');
    }
  }
}
