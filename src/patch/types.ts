// Patch / instrument / slot types for funklang.
//
// On-disk layout reference: funklang/docs/format-notes.md
// (verified against decompiled AmigaKlangGUI.Form1 save/load routines).

export const AKP_MAGIC = 0x02ceda9f; // 47110815
export const AKI_MAGIC = AKP_MAGIC + 1; // 0x02CEDAA0 = 47110816

export const N_INSTRUMENTS = 31;
export const N_SLOTS_MAX = 20;
/**
 * UI-visible cap on slots per instrument. Klang's editor exposes 16 slots
 * per instrument; the file format still allocates 20. Existing patches that
 * already contain more than 16 filled slots are loaded (with a console
 * warning) but the editor will not let the user insert beyond this.
 */
export const N_SLOTS_EDITABLE = 16;
/** AmigaKlang V1.5 import slots (`Patch.ImportSlots`). */
export const N_IMPORTS = 12;
/** Import slots in the legacy V1.00 block (`Patch.OriginalImportSlots`); slots 9–12
 *  live in the V1.5 `AKIM` section (see format-notes.md). */
export const N_LEGACY_IMPORTS = 8;

/** V1.5 `Patch.DefaultImportName`: `Sample_<n>` (1-based). */
export const defaultImportName = (slot: number): string => `Sample_${slot + 1}`;

/** Patterns for the Sample Mixer (V1.5 `Patch.patterns`). */
export const N_PATTERNS = 16;
export const PATTERN_ROWS = 16;
export const PATTERN_TRACKS = 4;
/** V1.5 `Pattern.DefaultSpeed` / `MaxSpeed`. */
export const DEFAULT_PATTERN_SPEED = 6;
export const MAX_PATTERN_SPEED = 31;

/** V1.5 `Patch.DefaultExeText` — the text shown by the Amiga exe. */
export const DEFAULT_EXE_TEXT = 'AmigaKlang - (c) Virgill\nLeft mouse button quits.';

/** Variable reference index (0..4) used by `outVar` / `val1` / `val2`. */
export type VarRef = 0 | 1 | 2 | 3 | 4;

/**
 * One synthesis slot. Fields appear in the order they live on disk
 * (see format-notes.md, "Slot layout — exact field order"). 33 bytes total.
 */
export interface Slot {
  outVar: number;     // arrayvar       Int32
  fn: number;         // arrayfunction  Int32
  instance: number;   // arrayinstance  UInt8
  freq: number;       // arrayfrequency Int16
  freqVal: number;    // arrayfrequencyval Int16
  gain: number;       // arraygain      UInt8
  gainVal: number;    // arraygainval   UInt8
  width: number;      // arraywidth     UInt8
  widthVal: number;   // arraywidthval  UInt8
  val1: number;       // arrayval1      Int16
  val1Value: number;  // arrayval1value Int16
  val2: number;       // arrayval2      Int16
  val2Value: number;  // arrayval2value Int16
  /**
   * Bytebeat formula (V1.5 `Patch.formulas[instr, slot]`). Not part of the
   * 33-byte slot record: it lives in the `.akp`/`.aki` `AKBB` section and is
   * written only for bytebeat (op 26) slots. Travels with the slot when slots
   * move, like V1.5 `SwapSlots`.
   */
  formula?: string;
}

/** The numeric slot fields (the 33-byte record) — what param widgets edit. */
export type SlotParamField = Exclude<keyof Slot, 'formula'>;

export interface Instrument {
  name: string;
  sampleLength: number;
  loopOffset: number;
  loopLength: number;
  slots: Slot[]; // length 0..N_SLOTS_MAX
}

export interface ImportedSample {
  name: string;
  data: Int8Array;
  /** V1.5 `Patch.importadpcm`: store this import 4-bit ADPCM-packed in the exe. */
  adpcm: boolean;
}

/** One pattern cell (V1.5 `Cell`): note 0..36, instrument 0..31, volume 0..64. */
export interface PatternCell {
  note: number;
  instrument: number;
  volume: number;
}

/** A Sample Mixer pattern (V1.5 `Pattern`): speed 1..31, `rows[row][track]`. */
export interface Pattern {
  speed: number;
  rows: PatternCell[][]; // PATTERN_ROWS × PATTERN_TRACKS
}

export interface Patch {
  instruments: Instrument[];   // length N_INSTRUMENTS
  importedSamples: ImportedSample[]; // length N_IMPORTS
  patterns: Pattern[]; // length N_PATTERNS
  /** The Amiga exe's text (V1.5 `Patch.exetext`; no editor UI, kept on save). */
  exeText: string;
}

export function emptySlot(): Slot {
  return {
    outVar: 0,
    fn: 0,
    instance: 0,
    freq: 0,
    freqVal: 0,
    gain: 0,
    gainVal: 0,
    width: 0,
    widthVal: 0,
    val1: 0,
    val1Value: 0,
    val2: 0,
    val2Value: 0,
  };
}

/**
 * Default length applied when the editor TURNS AN EMPTY instrument into a
 * populated one (first slot inserted). Not used by `emptyInstrument` —
 * patch slots that have never been touched keep `sampleLength = 0` so the
 * sidebar shows them as empty.
 *
 * User-stated: new-instrument default length is 8k bytes (8*1024 = 8192).
 */
export const DEFAULT_SAMPLE_LENGTH = 8 * 1024;

export function emptyInstrument(name = ''): Instrument {
  return {
    name,
    sampleLength: 0,
    loopOffset: 0,
    loopLength: 0,
    slots: [],
  };
}

/** An empty import slot. V1.5 names it `Sample_<n>` (`ClearImport`). */
export function emptyImportedSample(slot: number): ImportedSample {
  return { name: defaultImportName(slot), data: new Int8Array(0), adpcm: false };
}

export function emptyPatternCell(): PatternCell {
  return { note: 0, instrument: 0, volume: 0 };
}

export function emptyPattern(): Pattern {
  return {
    speed: DEFAULT_PATTERN_SPEED,
    rows: Array.from({ length: PATTERN_ROWS }, () => Array.from({ length: PATTERN_TRACKS }, emptyPatternCell)),
  };
}

export function emptyPatch(): Patch {
  const instruments: Instrument[] = [];
  for (let i = 0; i < N_INSTRUMENTS; i++) instruments.push(emptyInstrument());
  const importedSamples: ImportedSample[] = [];
  for (let i = 0; i < N_IMPORTS; i++) importedSamples.push(emptyImportedSample(i));
  const patterns: Pattern[] = [];
  for (let i = 0; i < N_PATTERNS; i++) patterns.push(emptyPattern());
  return { instruments, importedSamples, patterns, exeText: DEFAULT_EXE_TEXT };
}
