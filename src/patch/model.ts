// Mutator-facing wrapper around a Patch. All edits go through here so the
// editor (and anyone else listening) can observe changes via `events`.

import { EventBus } from './events';
import type { PatchChange } from './events';
import { N_INSTRUMENTS, N_SLOTS_MAX, defaultImportName, emptyImportedSample } from './types';
import type { ImportedSample, Instrument, Patch, Slot } from './types';
import { clampLoopOffset } from './loop-rules';
import { isCrossInstrumentOp } from '../schema/op-metadata';

/**
 * Where does an index that pointed at OLD instrument position `idx` land
 * after `moveInstrument(from, to)` permutes the array? Pure mirror of the
 * splice `moveInstrument` performs — host-side view-state indices
 * (activeIdx, selection, outputTarget) feed through this so they follow
 * the reorder. Kept beside `moveInstrument` so the two splice-mirror
 * computations can't drift apart.
 */
export function adjustIndexForMove(idx: number, from: number, to: number): number {
  if (from === to) return idx;
  if (idx === from) return to;
  if (from < idx && idx <= to) return idx - 1;  // splice-out shifts these left
  if (to <= idx && idx < from) return idx + 1;  // splice-in shifts these right
  return idx;
}

export class PatchModel {
  readonly events = new EventBus<PatchChange>();

  constructor(public patch: Patch) {}

  setSlotParam<K extends keyof Slot>(
    instrIdx: number,
    slotIdx: number,
    key: K,
    value: Slot[K],
  ): void {
    const instr = this.instr(instrIdx);
    const slot = instr.slots[slotIdx];
    if (!slot) throw new RangeError(`slot index out of range: ${slotIdx}`);
    if (value === undefined) delete slot[key]; // an optional field (formula) cleared
    else slot[key] = value;
    if (key === 'fn' && value === 22) this.defaultLoop(instr);
    // Changing `fn` is structural — the slot's whole param schema changes,
    // so the UI needs to rebuild the row (new knobs, new labels) rather
    // than just refresh the existing waveform tap.
    // Changing `outVar` is structural for OTHER slots: it widens (or
    // narrows) the set of variables earlier slots have written to, which
    // affects the var-source warning colours rendered by LATER slots.
    if (key === 'fn' || key === 'outVar') {
      this.events.emit({ instrIdx, kind: 'structure' });
    } else {
      this.events.emit({
        instrIdx,
        kind: 'param',
        coalesceKey: { instrIdx, slotIdx, field: String(key) },
      });
    }
  }

  insertSlot(instrIdx: number, at: number, slot: Slot): void {
    const instr = this.instr(instrIdx);
    if (instr.slots.length >= N_SLOTS_MAX) {
      throw new RangeError(`cannot insert: instrument already has ${N_SLOTS_MAX} slots`);
    }
    const clamped = Math.max(0, Math.min(at, instr.slots.length));
    instr.slots.splice(clamped, 0, slot);
    if (slot.fn === 22) this.defaultLoop(instr);
    this.events.emit({ instrIdx, kind: 'structure' });
  }

  /** V1.5 `ClearFunction` / `LoopOffsetDefault`: a newly placed loop generator
   *  starts the loop at half the sample (even), the loop runs to the end. */
  private defaultLoop(instr: Patch['instruments'][number]): void {
    const off = Math.max(0, instr.sampleLength >> 1) & ~1;
    instr.loopOffset = off;
    instr.loopLength = Math.max(0, instr.sampleLength - off);
  }

  removeSlot(instrIdx: number, at: number): void {
    const instr = this.instr(instrIdx);
    if (at < 0 || at >= instr.slots.length) return;
    instr.slots.splice(at, 1);
    this.events.emit({ instrIdx, kind: 'structure' });
  }

  /** Splice-remove `from`, then splice-insert at `to` in the post-removal array. */
  moveSlot(instrIdx: number, from: number, to: number): void {
    const instr = this.instr(instrIdx);
    if (from < 0 || from >= instr.slots.length) return;
    const [moved] = instr.slots.splice(from, 1);
    if (!moved) return;
    const clamped = Math.max(0, Math.min(to, instr.slots.length));
    instr.slots.splice(clamped, 0, moved);
    this.events.emit({ instrIdx, kind: 'structure' });
  }

  setInstrumentField<K extends keyof Instrument>(
    instrIdx: number,
    key: K,
    value: Instrument[K],
  ): void {
    const instr = this.instr(instrIdx);
    // Klang requires even sample lengths. Round DOWN to the nearest even
    // value as a defensive floor — the UI already does this on input but
    // a stray caller (history-restore, future API, …) shouldn't be able
    // to put an odd value into the model.
    if (key === 'sampleLength' && typeof value === 'number') {
      const v = value | 0;
      (value as unknown as number) = Math.max(0, v - (v & 1));
    }
    // Capture sampleLength BEFORE the assignment so we can rescale
    // loopOffset proportionally — user-stated rule: the loop region
    // should keep the same fractional position when the sample is
    // resized. Otherwise lowering sampleLength can pin loopOffset to
    // the new maximum and shrink the loop to almost nothing.
    const oldSL = instr.sampleLength;
    instr[key] = value;

    if (key === 'sampleLength') {
      const newSL = instr.sampleLength;
      if (oldSL > 0 && newSL > 0 && instr.loopOffset > 0 && oldSL !== newSL) {
        // Scale linearly: newOffset / newSL == oldOffset / oldSL.
        instr.loopOffset = Math.round(instr.loopOffset * newSL / oldSL);
      }
      // Snap to the legal even range for the new sampleLength.
      const snappedOffset = clampLoopOffset(instr.sampleLength, instr.loopOffset);
      if (snappedOffset !== instr.loopOffset) instr.loopOffset = snappedOffset;
      const newLen = Math.max(0, instr.sampleLength - instr.loopOffset);
      if (newLen !== instr.loopLength) instr.loopLength = newLen;
    }

    this.events.emit({
      instrIdx,
      kind: 'meta',
      // slotIdx=-1 sentinel for instrument-level mutations so the history
      // layer can coalesce a loop-handle drag into a single undo step.
      coalesceKey: { instrIdx, slotIdx: -1, field: String(key) },
    });
  }

  /**
   * Re-permute the instruments array so `from` lands at `to`, shifting
   * everything between. Then rewrite every `clone`/`chordgen` source
   * index (slot.gain when fn === 17 || fn === 18) using a forward old→new
   * index map so cross-instrument links survive the reorder. Links
   * that end up invalid per Klang's ordering rule (src >= owner) reset
   * to 0 — the sidebar's existing invalid-state styling surfaces this
   * as a warning.
   *
   * Sample Mixer patterns name instruments too (1-based, 0 = none): every
   * non-zero cell follows its instrument through the same map. AmigaKlang V1.5
   * has no instrument reorder, so this is funklang's rule; a pattern is shared by
   * every mixer that plays it, so its numbers are never reset — a mixer whose
   * pattern now names a later instrument turns red (validation) instead.
   *
   * Emits ONE structure event for the whole reorder.
   */
  moveInstrument(from: number, to: number): void {
    const n = this.patch.instruments.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
    // Snapshot identities before the splice so we can build the old→new
    // index map by indexOf on the new array.
    const oldOrder = this.patch.instruments.slice();
    const [moved] = this.patch.instruments.splice(from, 1);
    if (!moved) return;
    this.patch.instruments.splice(to, 0, moved);
    const remap = new Map<number, number>();
    for (let i = 0; i < n; i++) {
      remap.set(i, this.patch.instruments.indexOf(oldOrder[i]!));
    }
    for (let i = 0; i < n; i++) {
      const ins = this.patch.instruments[i]!;
      for (const slot of ins.slots) {
        if (!isCrossInstrumentOp(slot.fn)) continue;
        const newSrc = remap.get(slot.gain) ?? slot.gain;
        slot.gain = (newSrc < i) ? newSrc : 0;
      }
    }
    for (const pattern of this.patch.patterns ?? []) {
      for (const row of pattern.rows) {
        for (const cell of row) {
          if (cell.instrument > 0 && cell.instrument <= n) cell.instrument = (remap.get(cell.instrument - 1) ?? cell.instrument - 1) + 1;
        }
      }
    }
    this.events.emit({ instrIdx: to, kind: 'structure' });
  }

  // ── import slots (the SAMPLES library) ──
  // A patch-level change: announced as ONE structure event with instrIdx -1
  // (every instrument reading the slot re-renders; one undo step each).

  /** Store a sample in import slot `slot` (0..11). A blank name becomes V1.5's
   *  default; a name another slot already uses gets a number (V1.5 refuses
   *  duplicate import names, `PatchFile.RenameImport`). */
  setImport(slot: number, imp: ImportedSample): void {
    const s = this.importSlot(slot);
    s.name = this.uniqueImportName(slot, imp.name);
    s.data = imp.data;
    s.adpcm = imp.adpcm;
    this.events.emit({ instrIdx: -1, kind: 'structure' });
  }

  /**
   * A live edit from the SAMPLES popup (trim drag, rate knob, channel, name
   * typing): writes the data and/or the name of slot `slot`. Announced as a
   * coalescable patch-level `meta` event keyed `import.<field>`, so one gesture
   * on one control is one undo step (the popup seals the step at gesture end).
   */
  editImport(slot: number, edit: { data?: Int8Array | undefined; name?: string | undefined }, field: string): void {
    const s = this.importSlot(slot);
    if (edit.data) s.data = edit.data;
    if (edit.name !== undefined) s.name = this.uniqueImportName(slot, edit.name);
    this.events.emit({ instrIdx: -1, kind: 'meta', coalesceKey: { instrIdx: -1, slotIdx: slot, field: `import.${field}` } });
  }

  /**
   * Swap import slots `a` and `b` (a drop on an empty slot is a move) and
   * remap every imported-sample op (fn 20, slot index in `gain`) in every
   * instrument, so the patch renders exactly the same. A sample still named
   * after its old slot's default (`Sample_<n>`) takes the new slot's default,
   * as an empty slot does. funklang's rule (V1.5 has no slot move). One
   * structure event = one undo step.
   */
  swapImports(a: number, b: number): void {
    if (a === b) return;
    const A = this.importSlot(a);
    const B = this.importSlot(b);
    const follow = (imp: ImportedSample, from: number, to: number): ImportedSample =>
      imp.name === defaultImportName(from) ? { ...imp, name: defaultImportName(to) } : imp;
    const imps = this.patch.importedSamples;
    imps[a] = follow(B, b, a);
    imps[b] = follow(A, a, b);
    for (const k of [a, b]) imps[k]!.name = this.uniqueImportName(k, imps[k]!.name);
    for (const ins of this.patch.instruments) {
      for (const slot of ins.slots) {
        if (slot.fn !== 20) continue;
        if (slot.gain === a) slot.gain = b;
        else if (slot.gain === b) slot.gain = a;
      }
    }
    this.events.emit({ instrIdx: -1, kind: 'structure' });
  }

  /** A blank name becomes V1.5's default; a name another slot already uses gets
   *  a number (V1.5 refuses duplicate import names, `PatchFile.RenameImport`). */
  private uniqueImportName(slot: number, name: string): string {
    const want = name.trim() || defaultImportName(slot);
    const taken = (n: string): boolean => this.patch.importedSamples.some((o, k) => k !== slot && o.name === n);
    let out = want;
    for (let k = 2; taken(out); k++) out = `${want} ${k}`;
    return out;
  }

  /** V1.5 `checkBoxImportAdpcm`: store the slot 4-bit ADPCM (the 8-bit data stays). */
  setImportAdpcm(slot: number, adpcm: boolean): void {
    this.importSlot(slot).adpcm = adpcm;
    this.events.emit({ instrIdx: -1, kind: 'structure' });
  }

  /** V1.5 `ClearImport`: default name, no data, ADPCM off. */
  clearImport(slot: number): void {
    this.importSlot(slot);
    this.patch.importedSamples[slot] = emptyImportedSample(slot);
    this.events.emit({ instrIdx: -1, kind: 'structure' });
  }

  private importSlot(slot: number): ImportedSample {
    const s = this.patch.importedSamples[slot];
    if (!s) throw new RangeError(`import slot out of range: ${slot}`);
    return s;
  }

  private instr(instrIdx: number): Instrument {
    if (instrIdx < 0 || instrIdx >= N_INSTRUMENTS) {
      throw new RangeError(`instrument index out of range: ${instrIdx}`);
    }
    const instr = this.patch.instruments[instrIdx];
    if (!instr) throw new RangeError(`instrument missing at index: ${instrIdx}`);
    return instr;
  }
}
