import { describe, expect, it } from 'vitest';
import { analyzeRecording } from './analyze';
import { chromagram, detectKey } from './key';
import { decimate } from './signal';
import { RATE, clickTrack, drumGroove, mix, noiseSource, progression } from './synth';
import { detectTempo } from './tempo';

const atRate = (x: Float32Array, rate = RATE) => decimate(x, rate);

describe('tempo and beat grid', () => {
  const cases = [
    { bpm: 120, offsetSec: 0.237, beatsPerBar: 4 },
    { bpm: 72, offsetSec: 1.013, beatsPerBar: 4 },
    { bpm: 87, offsetSec: 0.05, beatsPerBar: 3 },
    { bpm: 134, offsetSec: 2.5, beatsPerBar: 4 },
    { bpm: 96.5, offsetSec: 0.4, beatsPerBar: 4 },
    { bpm: 150, offsetSec: 0.731, beatsPerBar: 4 },
  ];
  for (const c of cases) {
    it(`finds ${c.bpm} bpm with the first beat at ${c.offsetSec} s`, () => {
      const { signal, rate } = atRate(clickTrack({ ...c, sec: 60 }));
      const t = detectTempo(signal, rate)!;
      expect(Math.abs(t.bpm - c.bpm)).toBeLessThanOrEqual(1);
      expect(Math.abs(t.firstBeatSec - c.offsetSec)).toBeLessThan(0.003);
      expect(t.confidence).toBeGreaterThan(0.8);
    });
  }

  it('works at 48 kHz', () => {
    const { signal, rate } = atRate(clickTrack({ bpm: 110, offsetSec: 0.333, beatsPerBar: 4, sec: 40, rate: 48000 }), 48000);
    const t = detectTempo(signal, rate)!;
    expect(Math.abs(t.bpm - 110)).toBeLessThanOrEqual(1);
    expect(Math.abs(t.firstBeatSec - 0.333)).toBeLessThan(0.003);
  });

  for (const bpm of [124, 100, 84]) {
    it(`finds ${bpm} bpm in a drum groove with eighth-note hi-hats and noise`, () => {
      const offsetSec = 0.81;
      const { signal, rate } = atRate(drumGroove({ bpm, offsetSec, sec: 60, noise: 0.02 }));
      const t = detectTempo(signal, rate)!;
      expect(Math.abs(t.bpm - bpm)).toBeLessThanOrEqual(1);
      // The noise runs from 0 s, so the grid starts there: compare the beat phase.
      const period = 60 / bpm;
      const error = (((t.firstBeatSec - offsetSec) % period) + period * 1.5) % period - period / 2;
      expect(Math.abs(error)).toBeLessThan(0.005);
    });
  }

  it('has low confidence in noise', () => {
    const rand = noiseSource(3);
    const { signal, rate } = atRate(Float32Array.from({ length: RATE * 30 }, () => 0.2 * rand()));
    const t = detectTempo(signal, rate)!;
    expect(t.confidence).toBeLessThan(0.5);
  });

  it('gives up on a recording too short to have a tempo', () => {
    const { signal, rate } = atRate(clickTrack({ bpm: 120, offsetSec: 0, beatsPerBar: 4, sec: 2 }));
    expect(detectTempo(signal, rate)).toBeNull();
  });
});

// MIDI notes. Each chord has a bass note and a triad above it.
const G = [43, 55, 59, 62];
const C = [48, 60, 64, 67];
const D = [50, 57, 62, 66];
const Em = [40, 55, 59, 64];
const Am = [45, 57, 60, 64];
const Dm = [38, 57, 62, 65];
const E = [40, 56, 59, 64];
const A = [45, 57, 61, 64];
const F = [41, 57, 60, 65];
const Eb = [39, 55, 58, 63];
const Ab = [44, 56, 60, 63];
const Bb = [46, 58, 62, 65];
const Cm = [36, 55, 60, 63];

describe('key', () => {
  const cases: Array<[string, number[][]]> = [
    ['G', [G, C, D, G]],
    ['G', [G, Em, C, D]],
    ['Am', [Am, Dm, E, Am]],
    ['C', [C, F, G, C]],
    ['Eb', [Eb, Ab, Bb, Eb]],
    ['Cm', [Cm, Ab, Bb, Cm]],
  ];
  for (const [key, chords] of cases) {
    it(`finds ${key} in ${chords.length} chords`, () => {
      const { signal, rate } = atRate(progression(chords, 2, 24));
      const k = detectKey(chromagram(signal, rate))!;
      expect(k.key).toBe(key);
      expect(k.confidence).toBeGreaterThan(0.3);
    });
  }

  it('finds the key of a band tuned 30 cents flat', () => {
    const flat = (cs: number[][]) => cs.map((c) => c.map((n) => n - 0.3));
    const { signal, rate } = atRate(progression(flat([G, C, D, G]), 2, 24));
    const chroma = chromagram(signal, rate);
    expect(chroma.tuning).toBeCloseTo(-0.3, 1);
    expect(detectKey(chroma)!.key).toBe('G');
  });

  it('finds no key in silence', () => {
    const { signal, rate } = atRate(new Float32Array(RATE * 5));
    expect(detectKey(chromagram(signal, rate))).toBeNull();
  });
});

describe('analyzeRecording', () => {
  it('detects tempo, bar 1, meter, and key of a click with chords', () => {
    const bpm = 76;
    const offset = 0.612;
    const bar = (4 * 60) / bpm;
    const audio = mix(clickTrack({ bpm, offsetSec: offset, beatsPerBar: 4, sec: 90 }), progression([G, C, Em, D], bar, 90, offset));
    const a = analyzeRecording(audio, RATE)!;
    expect(Math.abs(a.detected.bpm - bpm)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.originSec - offset)).toBeLessThan(0.003);
    expect(a.detected.beatsPerBar).toBe(4);
    expect(a.detected.key).toBe('G');
  });

  it('finds 3/4 and the downbeat after a two-beat pickup', () => {
    const bpm = 90;
    const period = 60 / bpm;
    const first = 0.5;
    // The first two clicks are a pickup: bar 1 starts on the third one.
    const clicks = clickTrack({ bpm, offsetSec: first - period, beatsPerBar: 3, sec: 60 });
    const downbeat = first + 2 * period;
    const audio = mix(clicks, progression([D, G, A, D], 3 * period, 60, downbeat));
    const a = analyzeRecording(audio, RATE)!;
    expect(a.detected.beatsPerBar).toBe(3);
    expect(Math.abs(a.originSec - downbeat)).toBeLessThan(0.003);
    expect(a.detected.key).toBe('D');
  });

  it('runs on 5 minutes of audio', () => {
    const audio = mix(clickTrack({ bpm: 128, offsetSec: 0.2, beatsPerBar: 4, sec: 300 }), progression([G, C, D, G], 2, 300));
    const a = analyzeRecording(audio, RATE)!;
    expect(a.detected.bpm).toBe(128);
  });
});

