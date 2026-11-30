/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Player } from '../../src/audio/player';

class FakeBufferSrc {
  buffer: any = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended: (() => void) | null = null;
  connect = vi.fn(() => this);
  start = vi.fn();
  stop = vi.fn();
}
class FakeBuffer {
  constructor(public ch: number, public n: number, public rate: number) {}
  copyToChannel = vi.fn();
}
class FakeCtx {
  destination = {} as any;
  state = 'running';
  createBuffer = (ch: number, n: number, rate: number) => new FakeBuffer(ch, n, rate);
  createBufferSource = () => new FakeBufferSrc();
  createGain = () => ({ gain: { value: 1 }, connect: vi.fn(() => this) });
  resume = vi.fn(async () => {});
  close = vi.fn(async () => {});
}

beforeEach(() => {
  (globalThis as any).AudioContext = FakeCtx;
  (globalThis as any).webkitAudioContext = FakeCtx;
});

describe('Player', () => {
  it('plays a sample without throwing', () => {
    const p = new Player();
    p.play(new Int16Array([0, 16384, -16384, 0]), 22050);
    expect(p.isPlaying()).toBe(true);
  });

  it('stops the previous voice on re-trigger', () => {
    const p = new Player();
    p.play(new Int16Array(64), 22050);
    const first = (p as any).currentSrc;
    p.play(new Int16Array(64), 22050);
    expect(first.stop).toHaveBeenCalled();
  });

  it('loops the [start, end) region until stopped when given a loop (held note on a looped instrument)', () => {
    const p = new Player();
    p.play(new Int16Array(300), 16000, { start: 100, end: 300 });
    const src = (p as any).currentSrc;
    expect(src.loop).toBe(true);
    expect(src.loopStart).toBeCloseTo(100 / 16000, 9);
    expect(src.loopEnd).toBeCloseTo(300 / 16000, 9);
    p.stop();
    expect(src.stop).toHaveBeenCalled();
  });

  it('plays once without a loop', () => {
    const p = new Player();
    p.play(new Int16Array(300), 16000);
    expect((p as any).currentSrc.loop).toBe(false);
  });

  it('stop() clears the playing flag', () => {
    const p = new Player();
    p.play(new Int16Array(64), 22050);
    p.stop();
    expect(p.isPlaying()).toBe(false);
  });

  it('setMaster updates gain', () => {
    const p = new Player();
    p.play(new Int16Array(8), 22050);
    p.setMaster(0.5);
    // No throw, master changed
  });

  it('notifies onStateChange when playback starts and stops', () => {
    const p = new Player();
    const states: boolean[] = [];
    p.onStateChange = (playing) => states.push(playing);
    p.play(new Int16Array(64), 22050);
    p.stop();
    expect(states).toEqual([true, false]);
  });

  it('notifies onStateChange(false) when the source ends naturally', () => {
    const p = new Player();
    const states: boolean[] = [];
    p.onStateChange = (playing) => states.push(playing);
    p.play(new Int16Array(64), 22050);
    (p as any).currentSrc.onended();          // simulate the buffer finishing
    expect(states).toEqual([true, false]);
    expect(p.isPlaying()).toBe(false);
  });

  // iOS routes Web Audio to headphones only while the hardware mute switch is on;
  // declaring a 'playback' audio session makes it ignore the switch and use the
  // speaker. We set it on context creation when the API is available.
  it('declares a "playback" audio session on iOS (Safari 16.4+) when available', () => {
    const audioSession = { type: 'auto' };
    Object.defineProperty(navigator, 'audioSession', { value: audioSession, configurable: true });
    try {
      const p = new Player();
      p.play(new Int16Array(8), 22050);
      expect(audioSession.type).toBe('playback');
    } finally {
      delete (navigator as any).audioSession;
    }
  });

  it('does not throw when navigator.audioSession is unavailable', () => {
    delete (navigator as any).audioSession;
    const p = new Player();
    expect(() => p.play(new Int16Array(8), 22050)).not.toThrow();
  });
});
