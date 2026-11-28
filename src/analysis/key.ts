/**
 * Key detection: a chromagram from spectral peaks, matched against the
 * Krumhansl-Kessler major and minor key profiles.
 *
 * Each 4096-sample frame (about 0.37 s at the analysis rate) keeps its spectral
 * peaks from 65 Hz to 2.1 kHz, with the frequency refined by parabolic
 * interpolation. The tuning (how far the recording sits from A = 440 Hz) is the
 * circular mean of the peaks' offsets from the nearest semitone, so a band tuned
 * a little flat still lands on the right pitch classes.
 */
import { SONG_KEYS } from '../domain/keys';
import { Fft, hann, twoMagnitudes } from './fft';
import { clamp01 } from './signal';

export interface Chromagram {
  /** 12 values per frame, pitch class C first, each frame summing to 1 (or all 0 in silence). */
  frames: Float64Array[];
  /** Audio time of the centre of each frame is `startSec + i * hopSec`. */
  hopSec: number;
  startSec: number;
  /** Tuning offset from A = 440 Hz, in semitones (-0.5..0.5). */
  tuning: number;
}

export interface KeyEstimate {
  /** A key name from SONG_KEYS, e.g. "G", "Eb", or "F#m". */
  key: string;
  confidence: number;
}

const FRAME = 4096;
const HOP = 2048;
const MIN_HZ = 65;
const MAX_HZ = 2100;

interface Peak {
  frame: number;
  /** MIDI note number, fractional. */
  pitch: number;
  weight: number;
}

export function chromagram(x: Float32Array, rate: number): Chromagram {
  const fft = new Fft(FRAME);
  const window = hann(FRAME);
  const bins = FRAME / 2 + 1;
  const count = Math.max(0, Math.floor((x.length - FRAME) / HOP) + 1);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const a = new Float64Array(bins);
  const b = new Float64Array(bins);
  const lo = Math.max(2, Math.floor((MIN_HZ * FRAME) / rate));
  const hi = Math.min(bins - 2, Math.ceil((MAX_HZ * FRAME) / rate));
  const peaks: Peak[] = [];

  const collect = (frame: number, mag: Float64Array) => {
    let max = 0;
    for (let k = lo; k <= hi; k++) max = Math.max(max, mag[k]!);
    if (max <= 1e-6) return;
    for (let k = lo; k <= hi; k++) {
      const m = mag[k]!;
      if (m < max * 0.02 || m <= mag[k - 1]! || m < mag[k + 1]!) continue;
      const [l, c, r] = [Math.log(mag[k - 1]! + 1e-12), Math.log(m + 1e-12), Math.log(mag[k + 1]! + 1e-12)];
      const shift = l - 2 * c + r !== 0 ? (0.5 * (l - r)) / (l - 2 * c + r) : 0;
      const hz = ((k + shift) * rate) / FRAME;
      peaks.push({ frame, pitch: 69 + 12 * Math.log2(hz / 440), weight: m / max });
    }
  };
  for (let n = 0; n < count; n += 2) {
    twoMagnitudes(fft, window, x, n * HOP, (n + 1) * HOP, a, b, re, im);
    collect(n, a);
    if (n + 1 < count) collect(n + 1, b);
  }

  let tr = 0;
  let ti = 0;
  for (const p of peaks) {
    const angle = 2 * Math.PI * (p.pitch - Math.round(p.pitch));
    tr += p.weight * Math.cos(angle);
    ti += p.weight * Math.sin(angle);
  }
  const tuning = Math.atan2(ti, tr) / (2 * Math.PI);

  const frames = Array.from({ length: count }, () => new Float64Array(12));
  for (const p of peaks) {
    const pc = (((Math.round(p.pitch - tuning) % 12) + 12) % 12) as number;
    frames[p.frame]![pc]! += p.weight;
  }
  for (const f of frames) {
    const sum = f.reduce((s, v) => s + v, 0);
    if (sum > 0) for (let i = 0; i < 12; i++) f[i]! /= sum;
  }
  return { frames, hopSec: HOP / rate, startSec: FRAME / 2 / rate, tuning };
}

// Krumhansl & Kessler (1982) probe-tone profiles, tonic first.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(x: ArrayLike<number>, profile: readonly number[], tonic: number): number {
  let mx = 0;
  let my = 0;
  for (let i = 0; i < 12; i++) {
    mx += x[i]!;
    my += profile[i]!;
  }
  mx /= 12;
  my /= 12;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < 12; i++) {
    const dx = x[(i + tonic) % 12]! - mx;
    const dy = profile[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** The key whose profile best matches the summed chroma, or null for silence. */
export function detectKey(chroma: Chromagram): KeyEstimate | null {
  const total = new Float64Array(12);
  for (const f of chroma.frames) for (let i = 0; i < 12; i++) total[i]! += f[i]!;
  if (total.every((v) => v === 0)) return null;
  // SONG_KEYS lists each pitch class as major then minor, from C.
  const scores = SONG_KEYS.map((_, i) => correlation(total, i % 2 === 0 ? MAJOR : MINOR, i >> 1));
  const order = scores.map((_, i) => i).sort((p, q) => scores[q]! - scores[p]!);
  const best = scores[order[0]!]!;
  const second = scores[order[1]!]!;
  return { key: SONG_KEYS[order[0]!]!, confidence: clamp01(best) * clamp01(1 - Math.exp(-(best - second) / 0.05)) };
}
