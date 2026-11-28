/**
 * Tempo and beat grid detection on mono PCM at the analysis rate.
 *
 * 1. A spectral-flux onset envelope (512-sample frames, 128-sample hop, about
 *    86 frames per second) is autocorrelated. Each tempo from 50 to 220 bpm is
 *    scored by the autocorrelation at 1-4 beat lengths, weighted by a log-normal
 *    prior around 120 bpm that settles the octave (Ellis 2007).
 * 2. The tempo is refined to 0.01 bpm with a harmonic periodogram of the same
 *    envelope (the frequency whose first four harmonics carry the most energy).
 * 3. The beat phase comes from a 1 ms log-energy onset envelope, as the angle of
 *    its Fourier coefficient at the beat frequency. Its strength (how much of the
 *    onset energy falls on the grid) is the confidence.
 */
import { Fft, hann, twoMagnitudes } from './fft';
import { clamp01 } from './signal';

export interface OnsetEnvelope {
  values: Float64Array;
  /** Frames per second. */
  rate: number;
  /** Audio time of frame 0. */
  startSec: number;
}

export interface TempoEstimate {
  bpm: number;
  /** Audio time of the first beat at or just before the music starts. */
  firstBeatSec: number;
  /** When the music starts (first sound above -20 dB of the mean level). */
  musicStartSec: number;
  confidence: number;
}

const FLUX_FRAME = 512;
const FLUX_HOP = 128;
const MIN_TEMPO = 50;
const MAX_TEMPO = 220;
const PRIOR_BPM = 120;
const PRIOR_OCTAVES = 0.9;

/**
 * Spectral flux: the summed rise of log magnitudes between frames, with the
 * local mean (about one second) taken off and negatives clipped.
 */
export function spectralFlux(x: Float32Array, rate: number): OnsetEnvelope {
  const fft = new Fft(FLUX_FRAME);
  const window = hann(FLUX_FRAME);
  const bins = FLUX_FRAME / 2 + 1;
  const frames = Math.max(0, Math.floor((x.length - FLUX_FRAME) / FLUX_HOP) + 1);
  const flux = new Float64Array(frames);
  const re = new Float64Array(FLUX_FRAME);
  const im = new Float64Array(FLUX_FRAME);
  const a = new Float64Array(bins);
  const b = new Float64Array(bins);
  const prev = new Float64Array(bins);
  for (let n = 0; n < frames; n += 2) {
    twoMagnitudes(fft, window, x, n * FLUX_HOP, (n + 1) * FLUX_HOP, a, b, re, im);
    for (const [frame, mag] of [[n, a], [n + 1, b]] as const) {
      if (frame >= frames) break;
      let rise = 0;
      for (let k = 1; k < bins; k++) {
        const y = Math.log1p(100 * mag[k]!);
        const d = y - prev[k]!;
        if (d > 0 && frame > 0) rise += d;
        prev[k] = y;
      }
      flux[frame] = rise;
    }
  }
  const envRate = rate / FLUX_HOP;
  return { values: highPass(flux, Math.round(envRate)), rate: envRate, startSec: FLUX_FRAME / 2 / rate };
}

/** `x` minus its moving average over `width` frames, clipped at zero. */
function highPass(x: Float64Array, width: number): Float64Array {
  const out = new Float64Array(x.length);
  const half = Math.max(1, Math.floor(width / 2));
  let sum = 0;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < x.length; i++) {
    while (hi < x.length && hi <= i + half) sum += x[hi++]!;
    while (lo < i - half) sum -= x[lo++]!;
    out[i] = Math.max(0, x[i]! - sum / (hi - lo));
  }
  return out;
}

function autocorrelation(x: Float64Array, maxLag: number): Float64Array {
  const ac = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag && lag < x.length; lag++) {
    let s = 0;
    for (let i = 0; i + lag < x.length; i++) s += x[i]! * x[i + lag]!;
    ac[lag] = s / (x.length - lag);
  }
  const zero = ac[0]! || 1;
  for (let lag = 0; lag <= maxLag; lag++) ac[lag]! /= zero;
  return ac;
}

/** The best tempo by autocorrelation and the prior, to within about 1%. */
export function coarseTempo(env: OnsetEnvelope): number {
  const lagOf = (bpm: number) => (60 * env.rate) / bpm;
  const ac = autocorrelation(env.values, Math.ceil(4 * lagOf(MIN_TEMPO)) + 2);
  const peakNear = (lag: number) => {
    const i = Math.round(lag);
    return Math.max(ac[i - 1] ?? 0, ac[i] ?? 0, ac[i + 1] ?? 0);
  };
  let best = PRIOR_BPM;
  let bestScore = -Infinity;
  for (let bpm = MIN_TEMPO; bpm <= MAX_TEMPO; bpm += 0.25) {
    const lag = lagOf(bpm);
    let s = 0;
    for (let k = 1; k <= 4; k++) s += peakNear(k * lag) / k;
    const octaves = Math.log2(bpm / PRIOR_BPM) / PRIOR_OCTAVES;
    s *= Math.exp(-0.5 * octaves * octaves);
    if (s > bestScore) {
      bestScore = s;
      best = bpm;
    }
  }
  return best;
}

/** Energy of the first four harmonics of `hz` in the envelope. */
function harmonicPower(env: OnsetEnvelope, hz: number): number {
  let total = 0;
  for (let h = 1; h <= 4; h++) {
    const w = (2 * Math.PI * h * hz) / env.rate;
    const c = Math.cos(w);
    const s = Math.sin(w);
    let pr = 1;
    let pi = 0;
    let zr = 0;
    let zi = 0;
    const v = env.values;
    for (let n = 0; n < v.length; n++) {
      zr += v[n]! * pr;
      zi -= v[n]! * pi;
      const t = pr * c - pi * s;
      pi = pr * s + pi * c;
      pr = t;
    }
    total += Math.hypot(zr, zi);
  }
  return total;
}

/** Refines a tempo to 0.01 bpm by the harmonic periodogram within ±1.5%. */
export function refineTempo(env: OnsetEnvelope, bpm: number): number {
  const step = 0.02;
  const lo = bpm * 0.985;
  const count = Math.ceil((bpm * 0.03) / step);
  const power = Array.from({ length: count + 1 }, (_, i) => harmonicPower(env, (lo + i * step) / 60));
  let i = 0;
  for (let k = 1; k <= count; k++) if (power[k]! > power[i]!) i = k;
  // Parabolic interpolation between the neighbouring candidates.
  const [l, m, r] = [power[i - 1], power[i]!, power[i + 1]];
  const shift = l !== undefined && r !== undefined && l - 2 * m + r !== 0 ? (0.5 * (l - r)) / (l - 2 * m + r) : 0;
  return Math.round((lo + (i + shift) * step) * 100) / 100;
}

const FINE_STEP_SEC = 0.001;
const FINE_WINDOW_SEC = 0.003;

/**
 * Onsets at 1 ms: the rise of log energy over a 3 ms window that ends at each
 * step, above 2 kHz (a second-order high-pass), where attacks stand out over
 * sustained notes. Also returns the energy per step.
 */
export interface FineOnsets {
  onsets: Float64Array;
  energy: Float64Array;
  /** Length of one step in seconds (about 1 ms, a whole number of samples). */
  stepSec: number;
}

export function fineOnsets(x: Float32Array, rate: number): FineOnsets {
  const step = Math.max(1, Math.round(rate * FINE_STEP_SEC));
  const width = Math.max(1, Math.round(rate * FINE_WINDOW_SEC));
  const count = Math.floor(x.length / step);
  const energy = new Float64Array(count);
  const sq = new Float64Array(x.length + 1);
  const hp = highPassBiquad(2000, rate);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]!;
    const y = hp.b0 * x0 + hp.b1 * x1 + hp.b2 * x2 - hp.a1 * y1 - hp.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y;
    sq[i + 1] = sq[i]! + y * y;
  }
  let mean = 0;
  for (let m = 0; m < count; m++) {
    const end = Math.min(x.length, (m + 1) * step);
    energy[m] = (sq[end]! - sq[Math.max(0, end - width)]!) / width;
    mean += energy[m]!;
  }
  mean /= count || 1;
  const floor = mean * 1e-3 + 1e-12;
  const onsets = new Float64Array(count);
  let prev = Math.log(floor);
  for (let m = 0; m < count; m++) {
    const l = Math.log(energy[m]! + floor);
    onsets[m] = Math.max(0, l - prev);
    prev = l;
  }
  return { onsets, energy, stepSec: step / rate };
}

/** RBJ cookbook high-pass, Q = 1/√2, normalized so a0 = 1. */
function highPassBiquad(hz: number, rate: number) {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.4)) / rate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  return { b0: (1 + cos) / 2 / a0, b1: -(1 + cos) / a0, b2: (1 + cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

/**
 * The phase of a pulse train in `values` (sampled every `stepSec`, sample 0 at
 * `startSec`): a beat time in [0, period), and how much of the weight falls on
 * that grid (0..1), from the Fourier coefficient at the beat frequency.
 */
export function circularPhase(values: Float64Array, stepSec: number, startSec: number, periodSec: number): { phaseSec: number; strength: number } {
  const w = (2 * Math.PI * stepSec) / periodSec;
  const c = Math.cos(w);
  const s = Math.sin(w);
  let pr = 1;
  let pi = 0;
  let zr = 0;
  let zi = 0;
  let total = 0;
  for (let m = 0; m < values.length; m++) {
    const v = values[m]!;
    zr += v * pr;
    zi -= v * pi;
    total += v;
    const t = pr * c - pi * s;
    pi = pr * s + pi * c;
    pr = t;
  }
  const phase = (-Math.atan2(zi, zr) / (2 * Math.PI)) * periodSec + startSec;
  return { phaseSec: ((phase % periodSec) + periodSec) % periodSec, strength: total > 0 ? Math.hypot(zr, zi) / total : 0 };
}

function weightedMedian(items: Array<{ value: number; weight: number }>): number {
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const half = sorted.reduce((s, i) => s + i.weight, 0) / 2;
  let acc = 0;
  for (const item of sorted) {
    acc += item.weight;
    if (acc >= half) return item.value;
  }
  return 0;
}

/**
 * Moves a beat phase onto the attacks: near each beat the steepest 1 ms rise is
 * taken as that beat's onset, and the phase moves by the weighted median of
 * their offsets, first within 60 ms, then within 20 ms.
 */
export function alignPhase({ onsets, stepSec }: FineOnsets, periodSec: number, phaseSec: number): number {
  let phase = phaseSec;
  // Step m ends at (m + 1) steps; its rise happened about half a step before that.
  const timeOf = (m: number) => (m + 0.5) * stepSec;
  for (const radiusSec of [0.06, 0.02]) {
    const r = Math.min(radiusSec, 0.25 * periodSec);
    const offsets: Array<{ value: number; weight: number }> = [];
    for (let beat = phase; beat < onsets.length * stepSec; beat += periodSec) {
      const from = Math.max(0, Math.ceil((beat - r) / stepSec - 0.5));
      const to = Math.min(onsets.length - 1, Math.floor((beat + r) / stepSec - 0.5));
      let best = -1;
      for (let m = from; m <= to; m++) if (best < 0 || onsets[m]! > onsets[best]!) best = m;
      if (best >= 0 && onsets[best]! > 0) offsets.push({ value: timeOf(best) - beat, weight: onsets[best]! });
    }
    if (offsets.length) phase += weightedMedian(offsets);
  }
  return ((phase % periodSec) + periodSec) % periodSec;
}

/** The first time the level reaches -20 dB of the mean level, in seconds (smoothed over 20 ms). */
export function musicStart({ energy, stepSec }: FineOnsets): number {
  let mean = 0;
  for (const e of energy) mean += e;
  mean /= energy.length || 1;
  const smooth = 20;
  let sum = 0;
  for (let m = 0; m < energy.length; m++) {
    sum += energy[m]!;
    if (m >= smooth) sum -= energy[m - smooth]!;
    if (sum / smooth > 0.01 * mean) return Math.max(0, m - smooth + 1) * stepSec;
  }
  return 0;
}

/** Tempo, the first beat, and a confidence, for mono audio at the analysis rate. */
export function detectTempo(x: Float32Array, rate: number, flux: OnsetEnvelope = spectralFlux(x, rate)): TempoEstimate | null {
  if (flux.values.length < flux.rate * 4) return null;
  const refined = refineTempo(flux, coarseTempo(flux));
  // A recording made to a click is usually at a whole tempo.
  const bpm = Math.abs(refined - Math.round(refined)) <= 0.05 ? Math.round(refined) : refined;
  const period = 60 / bpm;
  const coarse = circularPhase(flux.values, 1 / flux.rate, flux.startSec, period);
  const fine = fineOnsets(x, rate);
  const phase = alignPhase(fine, period, coarse.phaseSec);
  const start = musicStart(fine);
  const k = Math.max(0, Math.ceil((start - 0.3 * period - phase) / period));
  return {
    bpm,
    firstBeatSec: phase + k * period,
    musicStartSec: start,
    confidence: clamp01(1 - Math.exp(-coarse.strength / 0.2)),
  };
}
