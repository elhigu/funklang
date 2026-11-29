// The SAMPLES popup's per-slot session memory (in memory only — never in the
// .akp; the patch keeps just each slot's 8-bit data, name and ADPCM flag).
//
// A slot's edit is what the editor shows and writes back:
//   - a FILE edit: the decoded original audio, the channel and the rate it is
//     converted with, and the trim over that conversion. Selecting the slot again
//     restores all of it while the audio is in memory.
//   - a STORED edit: the slot's stored 8-bit data, as it is, with a trim over it.
//     No original audio, so channel and rate can't change (load the file again).
//
// The slot's data is always `trimmedData(edit)`. When the patch changes under
// the editor (undo / redo, a file opened), `reconcile` finds the edit that made
// the slot's current data again — the trim it cut, or an earlier channel / rate
// conversion — and otherwise takes the data as a stored edit.
import { N_IMPORTS } from '../patch/types';
import {
  type ChannelMode, type DecodedAudio, type Trim,
  clampTrim, convertSample, defaultTrim, maxTargetRate, DEFAULT_TARGET_RATE, MIN_TARGET_RATE,
} from './sample-import';

export interface FileSource {
  fileName: string;
  audio: DecodedAudio;
  channel: ChannelMode;
  rate: number;
}

export interface SlotEdit {
  /** The original audio; null = the slot's stored data only. */
  source: FileSource | null;
  /** The 8-bit data the trim cuts from (the converted source, or the stored data). */
  full: Int8Array;
  trim: Trim;
}

// ── conversions, memoised per audio (the last few channel / rate choices) ──

const MAX_VARIANTS = 6;
const variants = new WeakMap<DecodedAudio, Map<string, Int8Array>>();
const key = (channel: ChannelMode, rate: number): string => `${channel}@${rate}`;

function converted(audio: DecodedAudio, channel: ChannelMode, rate: number): Int8Array {
  let m = variants.get(audio);
  if (!m) { m = new Map(); variants.set(audio, m); }
  const k = key(channel, rate);
  let d = m.get(k);
  if (d) { m.delete(k); m.set(k, d); return d; } // most recent last
  d = convertSample(audio, channel, rate);
  m.set(k, d);
  while (m.size > MAX_VARIANTS) m.delete(m.keys().next().value as string);
  return d;
}

// ── edits ──

/** A freshly loaded file: mixed, the C-3 rate (or the file's own when lower), the whole sample up to `max`. */
export function fileEdit(fileName: string, audio: DecodedAudio, max: number): SlotEdit | null {
  const rate = Math.min(DEFAULT_TARGET_RATE, maxTargetRate(audio.rate));
  const full = converted(audio, 'mix', rate);
  const trim = defaultTrim(full.length, max);
  return trim ? { source: { fileName, audio, channel: 'mix', rate }, full, trim } : null;
}

/** The slot's stored data as it is (whole). */
export function storedEdit(data: Int8Array): SlotEdit {
  return { source: null, full: data, trim: { start: 0, end: data.length } };
}

/** The slot data an edit makes. */
export const trimmedData = (e: SlotEdit): Int8Array => e.full.slice(e.trim.start, e.trim.end);

/** A new trim (already clamped by the caller). */
export const withTrim = (e: SlotEdit, trim: Trim): SlotEdit => ({ ...e, trim });

/** Re-clamp the trim to `max` samples (the budget left for the slot); null = no room. */
export function clampedTo(e: SlotEdit, max: number): SlotEdit | null {
  const t = clampTrim(e.trim.start, e.trim.end, e.full.length, max, 'both');
  return t ? { ...e, trim: t } : null;
}

const needSource = (e: SlotEdit): FileSource => {
  if (!e.source) throw new Error('no original audio for this slot');
  return e.source;
};

/** Another channel: the same trim, clamped. */
export function withChannel(e: SlotEdit, channel: ChannelMode, max: number): SlotEdit {
  const src = needSource(e);
  const full = converted(src.audio, channel, src.rate);
  const t = clampTrim(e.trim.start, e.trim.end, full.length, max, 'both') ?? e.trim;
  return { source: { ...src, channel }, full, trim: t };
}

/** Another rate (clamped to MIN_TARGET_RATE … the source's max): the trim stays on the same part of the sound. */
export function withRate(e: SlotEdit, rate: number, max: number): SlotEdit {
  const src = needSource(e);
  const r = Math.min(maxTargetRate(src.audio.rate), Math.max(MIN_TARGET_RATE, Math.round(rate)));
  const full = converted(src.audio, src.channel, r);
  const f = e.full.length > 0 ? full.length / e.full.length : 1;
  const t = clampTrim(Math.round(e.trim.start * f), Math.round(e.trim.end * f), full.length, max, 'both')
    ?? { start: 0, end: Math.min(full.length, 2) };
  return { source: { ...src, rate: r }, full, trim: t };
}

// ── finding a slot's data again ──

function sameAt(full: Int8Array, data: Int8Array, at: number): boolean {
  if (at < 0 || at + data.length > full.length) return false;
  for (let i = 0; i < data.length; i++) if (full[at + i] !== data[i]) return false;
  return true;
}

/** Where `data` sits in `full` (trying `hint` first), or −1. */
export function locate(full: Int8Array, data: Int8Array, hint: number): number {
  if (data.length === 0 || data.length > full.length) return -1;
  if (sameAt(full, data, hint)) return hint;
  const first = data[0];
  for (let at = 0; at + data.length <= full.length; at++) {
    if (full[at] === first && sameAt(full, data, at)) return at;
  }
  return -1;
}

/** The edit made from `e`'s source (or stored data) that gives `data`, or null. */
function refind(e: SlotEdit, data: Int8Array): SlotEdit | null {
  const at = locate(e.full, data, e.trim.start);
  if (at >= 0) {
    return at === e.trim.start && data.length === e.trim.end - e.trim.start ? e : { ...e, trim: { start: at, end: at + data.length } };
  }
  if (!e.source) return null;
  const m = variants.get(e.source.audio);
  if (!m) return null;
  for (const [k, full] of [...m.entries()].reverse()) {
    const i = locate(full, data, 0);
    if (i < 0) continue;
    const [channel, rate] = k.split('@') as [ChannelMode, string];
    return { source: { ...e.source, channel, rate: Number(rate) }, full, trim: { start: i, end: i + data.length } };
  }
  return null;
}

const MAX_EDITS = 4;

/** The per-slot memory: each slot's recent edits, newest first. */
export class SampleSession {
  private slots: SlotEdit[][] = Array.from({ length: N_IMPORTS }, () => []);

  /** The current edit of a slot (as last remembered). */
  current(slot: number): SlotEdit | null { return this.slots[slot]?.[0] ?? null; }

  /** Make `e` the slot's current edit. */
  remember(slot: number, e: SlotEdit): void {
    const list = this.slots[slot]!;
    const same = list[0] && list[0].source === e.source && list[0].full === e.full;
    if (same || (list[0] && list[0].source && list[0].source.audio === e.source?.audio)) list[0] = e;
    else list.unshift(e);
    list.length = Math.min(list.length, MAX_EDITS);
  }

  /**
   * The edit for the slot's current `data`: a remembered edit that makes it
   * (its trim, or an earlier channel / rate conversion of the same audio), else
   * the data itself as a stored edit; null for an empty slot.
   */
  reconcile(slot: number, data: Int8Array): SlotEdit | null {
    if (data.length === 0) return null;
    const list = this.slots[slot]!;
    for (let i = 0; i < list.length; i++) {
      const found = refind(list[i]!, data);
      if (!found) continue;
      list.splice(i, 1);
      list.unshift(found);
      return found;
    }
    const st = storedEdit(data);
    list.unshift(st);
    list.length = Math.min(list.length, MAX_EDITS);
    return st;
  }

  /** The memory follows a sample moved / swapped to another slot. */
  swap(a: number, b: number): void {
    const t = this.slots[a]!;
    this.slots[a] = this.slots[b]!;
    this.slots[b] = t;
  }

  clear(slot: number): void { this.slots[slot] = []; }
}
