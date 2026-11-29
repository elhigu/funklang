// The Sample Mixer's pattern maths — ports of AmigaKlang V1.5 `Paula.cs` and
// `Sequencer.cs`. A pattern has 16 rows × 4 tracks; a row lasts
// `speed × C-3 rate / 50` samples (one PAL tick per speed step); a note plays its
// instrument at `Paula.Rate(note − 1) / Paula.Rate(C-3)` speed (16.16 step).
import { PATTERN_ROWS, PATTERN_TRACKS } from '../patch/types';
import type { Pattern } from '../patch/types';

/** V1.5 `Paula.Periods` (ProTracker octave-3 periods, C..B). */
export const PAULA_PERIODS: readonly number[] = [856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453];

/** V1.5 `Paula.Rate(note)`: sample rate of note 0..35 (C-1..B-3). */
export function paulaRate(note: number): number {
  const semitone = note % 12;
  const octave = Math.floor(note / 12) + 1;
  let num = Math.trunc((7093789.2 / PAULA_PERIODS[semitone]!) * 2.0);
  if (octave === 1) num = Math.trunc(num / 4);
  if (octave === 2) num = Math.trunc(num / 2);
  return num;
}

/** V1.5 `Sequencer.BaseNote` (C-3) and `BaseRate`. */
export const BASE_NOTE = 24;
export const BASE_RATE = paulaRate(BASE_NOTE);
/** V1.5 `Sequencer.MaxVolume`. */
export const MAX_VOLUME = 64;

/** V1.5 `Sequencer.RowLength`: samples per row. */
export const rowLength = (speed: number): number => Math.trunc((Math.max(1, speed) * BASE_RATE) / 50);

/** V1.5 `Sequencer.PatternLength`: samples of the 16 rows. */
export const patternLength = (speed: number): number => PATTERN_ROWS * rowLength(speed);

/** V1.5 `Sequencer.NoteStep`: 16.16 playback step of note 1..36 (25 = C-3 = 65536). */
export const noteStep = (note: number): number => Math.trunc((65536 * paulaRate(note - 1)) / BASE_RATE);

/** V1.5 `Sequencer.NoteEvent`. */
export interface NoteEvent { row: number; track: number; source: number; step: number; volume: number }

/**
 * V1.5 `Sequencer.Events(pattern, instrument)`: every note of the pattern in row
 * order, with the instrument latched per track; the source is the 0-based
 * instrument, or −1 when it is not rendered before `instrument` (or none is set).
 */
export function patternEvents(pattern: Pattern, instrument: number): NoteEvent[] {
  const list: NoteEvent[] = [];
  const last = [0, 0, 0, 0];
  for (let i = 0; i < PATTERN_ROWS; i++) {
    for (let j = 0; j < PATTERN_TRACKS; j++) {
      const cell = pattern.rows[i]![j]!;
      if (cell.instrument !== 0) last[j] = cell.instrument;
      if (cell.note !== 0) {
        const num = last[j]! - 1;
        list.push({ row: i, track: j, source: num >= 0 && num < instrument ? num : -1, step: noteStep(cell.note), volume: cell.volume });
      }
    }
  }
  return list;
}

/** V1.5 `Pattern.HighestInstrument`: the highest (1-based) instrument number in the pattern. */
export function highestPatternInstrument(pattern: Pattern): number {
  let n = 0;
  for (const row of pattern.rows) for (const c of row) if (c.instrument > n) n = c.instrument;
  return n;
}

/** V1.5 `Validation.MixerPattern`: the pattern a Sample Mixer slot plays. */
export const mixerPattern = (gainVal: number): number => gainVal % 16;
