// The SAMPLES popup's in-memory per-slot session: the original audio a slot was
// loaded from (channel, rate, trim) while it is in memory, so selecting the slot
// again restores the editor — or, without it, the slot's stored data to trim.
import { describe, it, expect } from 'vitest';
import {
  SampleSession, fileEdit, storedEdit, trimmedData, withChannel, withRate, withTrim,
} from '../../src/ui/sample-session';
import { convertSample, type DecodedAudio } from '../../src/ui/sample-import';

const N = 6000;
const audio: DecodedAudio = {
  rate: 33148,
  channels: [
    Float64Array.from({ length: N }, (_, i) => 0.6 * Math.sin(i / 7)),
    Float64Array.from({ length: N }, (_, i) => (i % 40 < 20 ? 0.3 : -0.3)),
  ],
};

describe('sample session — edits', () => {
  it('fileEdit: mixed channel, the C-3 rate, the whole sample clamped to the budget', () => {
    const e = fileEdit('loop', audio, 65534)!;
    expect(e.source).toMatchObject({ fileName: 'loop', channel: 'mix', rate: 16574 });
    expect([...e.full]).toEqual([...convertSample(audio, 'mix', 16574)]);
    expect(e.trim).toEqual({ start: 0, end: 3000 });
    expect(fileEdit('loop', audio, 1000)!.trim).toEqual({ start: 0, end: 1000 });
    expect(fileEdit('loop', audio, 1)).toBeNull();
  });

  it('channel and rate re-convert; the rate keeps the trim on the same part of the sound', () => {
    const e = withTrim(fileEdit('loop', audio, 65534)!, { start: 1000, end: 2000 });
    const l = withChannel(e, 'left', 65534);
    expect([...trimmedData(l)]).toEqual([...convertSample(audio, 'left', 16574).subarray(1000, 2000)]);
    const r = withRate(l, 8287, 65534);
    expect(r.trim).toEqual({ start: 500, end: 1000 });
    expect([...trimmedData(r)]).toEqual([...convertSample(audio, 'left', 8287).subarray(500, 1000)]);
    expect(withRate(l, 16574, 300).trim).toEqual({ start: 1000, end: 1300 }); // budget
  });

  it('storedEdit: no source, the stored bytes as they are, the whole of them', () => {
    const d = Int8Array.of(1, 2, 3, 4, 5);
    const e = storedEdit(d);
    expect(e.source).toBeNull();
    expect(e.trim).toEqual({ start: 0, end: 5 });
    expect([...trimmedData(e)]).toEqual([1, 2, 3, 4, 5]);
    expect(() => withRate(e, 8000, 100)).toThrow();
  });
});

describe('sample session — per-slot memory', () => {
  it('reconcile keeps the edit while the slot holds its data; undo of a trim finds the old range', () => {
    const s = new SampleSession();
    const e = withTrim(fileEdit('loop', audio, 65534)!, { start: 100, end: 900 });
    s.remember(2, e);
    expect(s.reconcile(2, trimmedData(e))).toBe(e);
    const older = e.full.slice(40, 1240); // what an undo of a trim drag puts back
    expect(s.reconcile(2, older)!.trim).toEqual({ start: 40, end: 1240 });
    expect(s.reconcile(2, older)!.source).not.toBeNull();
  });

  it('undo of a rate or channel change finds the earlier conversion', () => {
    const s = new SampleSession();
    const e = fileEdit('loop', audio, 65534)!;
    s.remember(0, e);
    const before = trimmedData(e);
    s.remember(0, withRate(withChannel(e, 'right', 65534), 9000, 65534));
    const back = s.reconcile(0, before)!;
    expect(back.source).toMatchObject({ channel: 'mix', rate: 16574 });
  });

  it('data from elsewhere (a file, or an undo past the load) becomes a stored edit; redo finds the source again', () => {
    const s = new SampleSession();
    const e = fileEdit('loop', audio, 65534)!;
    s.remember(5, e);
    const other = Int8Array.of(9, 8, 7, 6);
    const st = s.reconcile(5, other)!;
    expect(st.source).toBeNull();
    expect([...trimmedData(st)]).toEqual([9, 8, 7, 6]);
    expect(s.reconcile(5, trimmedData(e))!.source).not.toBeNull();
    expect(s.reconcile(5, new Int8Array(0))).toBeNull(); // empty slot
  });

  it('swap moves the memory with the sample; clear forgets it', () => {
    const s = new SampleSession();
    const e = fileEdit('loop', audio, 65534)!;
    s.remember(1, e);
    s.swap(1, 7);
    expect(s.reconcile(7, trimmedData(e))).toBe(e);
    expect(s.reconcile(1, trimmedData(e))!.source).toBeNull();
    s.clear(7);
    expect(s.reconcile(7, trimmedData(e))!.source).toBeNull();
  });
});
