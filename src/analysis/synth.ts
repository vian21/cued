/** Synthesized test signals for the analysis tests. */

export const RATE = 44100;

/** Silence of `sec` seconds. */
export const silence = (sec: number, rate = RATE): Float32Array => new Float32Array(Math.round(sec * rate));

/** Adds a decaying sine burst at `atSec`. */
export function addClick(x: Float32Array, atSec: number, hz: number, gain: number, rate = RATE): void {
  const start = Math.round(atSec * rate);
  const length = Math.round(0.03 * rate);
  for (let i = 0; i < length && start + i < x.length; i++) {
    if (start + i < 0) continue;
    x[start + i]! += gain * Math.sin((2 * Math.PI * hz * i) / rate) * Math.exp(-i / (0.006 * rate));
  }
}

/** A click track: every beat from `offsetSec`, the first of each bar higher and louder. */
export function clickTrack(opts: { bpm: number; offsetSec: number; beatsPerBar: number; sec: number; rate?: number }): Float32Array {
  const rate = opts.rate ?? RATE;
  const x = silence(opts.sec, rate);
  const period = 60 / opts.bpm;
  for (let i = 0; opts.offsetSec + i * period < opts.sec; i++) {
    const down = i % opts.beatsPerBar === 0;
    addClick(x, opts.offsetSec + i * period, down ? 1500 : 1000, down ? 0.8 : 0.4, rate);
  }
  return x;
}

/** MIDI note to Hz. */
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Adds a chord of sine tones (MIDI notes) from `atSec` for `lengthSec`, with 10 ms fades. */
export function addChord(x: Float32Array, notes: readonly number[], atSec: number, lengthSec: number, gain = 0.1, rate = RATE): void {
  const start = Math.round(atSec * rate);
  const length = Math.round(lengthSec * rate);
  const fade = Math.round(0.01 * rate);
  for (const note of notes) {
    const w = (2 * Math.PI * hz(note)) / rate;
    for (let i = 0; i < length && start + i < x.length; i++) {
      const env = Math.min(1, i / fade, (length - i) / fade);
      x[start + i]! += gain * env * Math.sin(w * i);
    }
  }
}

/** A chord progression, one chord per `chordSec`, repeated to fill `sec`. */
export function progression(chords: readonly (readonly number[])[], chordSec: number, sec: number, startSec = 0, rate = RATE): Float32Array {
  const x = silence(sec, rate);
  for (let i = 0; startSec + i * chordSec < sec; i++) addChord(x, chords[i % chords.length]!, startSec + i * chordSec, chordSec, 0.1, rate);
  return x;
}

export function mix(...signals: Float32Array[]): Float32Array {
  const out = new Float32Array(Math.max(...signals.map((s) => s.length)));
  for (const s of signals) for (let i = 0; i < s.length; i++) out[i]! += s[i]!;
  return out;
}

/** A seeded pseudo-random source in [-1, 1), so tests are repeatable. */
export function noiseSource(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/**
 * A drum groove: kick on 1 and 3, snare on 2 and 4, closed hi-hat on every
 * eighth note, from `offsetSec`, plus steady noise at `noise` gain.
 */
export function drumGroove(opts: { bpm: number; offsetSec: number; sec: number; noise?: number; rate?: number }): Float32Array {
  const rate = opts.rate ?? RATE;
  const x = silence(opts.sec, rate);
  const rand = noiseSource(7);
  const period = 60 / opts.bpm;
  const hit = (at: number, length: number, sample: (i: number) => number) => {
    const start = Math.round(at * rate);
    for (let i = 0; i < Math.round(length * rate) && start + i < x.length; i++) x[start + i]! += sample(i);
  };
  for (let i = 0; opts.offsetSec + (i * period) / 2 < opts.sec; i++) {
    const t = opts.offsetSec + (i * period) / 2;
    let last = 0;
    hit(t, 0.03, (n) => {
      const v = rand();
      const out = 0.15 * (v - last) * Math.exp(-n / (0.008 * rate));
      last = v;
      return out;
    });
    if (i % 2 !== 0) continue;
    const beat = (i / 2) % 4;
    if (beat === 0 || beat === 2) {
      let phase = 0;
      hit(t, 0.15, (n) => {
        phase += (2 * Math.PI * (50 + 100 * Math.exp(-n / (0.03 * rate)))) / rate;
        return 0.7 * Math.sin(phase) * Math.exp(-n / (0.05 * rate));
      });
    } else {
      hit(t, 0.12, (n) => 0.35 * rand() * Math.exp(-n / (0.03 * rate)));
    }
  }
  if (opts.noise) for (let i = 0; i < x.length; i++) x[i]! += opts.noise * rand();
  return x;
}
