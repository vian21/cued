/**
 * Meter and downbeat guess: 3 or 4 beats per bar.
 *
 * Each beat gets an accent (the onset strength at the beat) and a harmonic
 * change (how different the chroma is in the beat after it from the beat before
 * it), both as z-scores. Bars of 3 and of 4 are tried at every phase; the one
 * where one beat of the bar stands out most from the others wins, and that beat
 * is the downbeat. A Song in 2/4 reads as 4/4, and 6/8 as 3/4 or 4/4 depending
 * on what is counted as the beat.
 */
import type { Chromagram } from './key';
import { clamp01 } from './signal';
import type { OnsetEnvelope } from './tempo';

export interface MeterEstimate {
  beatsPerBar: 3 | 4;
  /** Which of the given beats (0-based) is the first downbeat. */
  downbeat: number;
  confidence: number;
}

function zScores(x: number[]): number[] {
  const mean = x.reduce((s, v) => s + v, 0) / (x.length || 1);
  const sd = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / (x.length || 1));
  return x.map((v) => (sd > 1e-12 ? (v - mean) / sd : 0));
}

function accentAt(env: OnsetEnvelope, sec: number, radiusSec: number): number {
  const from = Math.max(0, Math.ceil((sec - radiusSec - env.startSec) * env.rate));
  const to = Math.min(env.values.length - 1, Math.floor((sec + radiusSec - env.startSec) * env.rate));
  let max = 0;
  for (let i = from; i <= to; i++) max = Math.max(max, env.values[i]!);
  return max;
}

function meanChroma(chroma: Chromagram, fromSec: number, toSec: number): Float64Array {
  const out = new Float64Array(12);
  const first = Math.max(0, Math.ceil((fromSec - chroma.startSec) / chroma.hopSec));
  const last = Math.min(chroma.frames.length - 1, Math.floor((toSec - chroma.startSec) / chroma.hopSec));
  for (let i = first; i <= last; i++) for (let k = 0; k < 12; k++) out[k]! += chroma.frames[i]![k]!;
  return out;
}

function cosineDistance(a: Float64Array, b: Float64Array): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let k = 0; k < 12; k++) {
    ab += a[k]! * b[k]!;
    aa += a[k]! * a[k]!;
    bb += b[k]! * b[k]!;
  }
  return aa > 0 && bb > 0 ? 1 - ab / Math.sqrt(aa * bb) : 0;
}

/** Guesses the meter from the beats at `firstBeatSec + i * periodSec` up to `endSec`. */
export function detectMeter(env: OnsetEnvelope, chroma: Chromagram, firstBeatSec: number, periodSec: number, endSec: number): MeterEstimate {
  const beats: number[] = [];
  for (let t = firstBeatSec; t < endSec - periodSec; t += periodSec) beats.push(t);
  if (beats.length < 16) return { beatsPerBar: 4, downbeat: 0, confidence: 0 };

  const accent = zScores(beats.map((t) => accentAt(env, t, 0.08 * periodSec)));
  const change = zScores(beats.map((t) => cosineDistance(meanChroma(chroma, t - periodSec, t), meanChroma(chroma, t, t + periodSec))));
  const score = beats.map((_, i) => accent[i]! + change[i]!);

  const contrast = (m: number) => {
    const means = Array.from({ length: m }, (_, p) => {
      let s = 0;
      let n = 0;
      for (let i = p; i < score.length; i += m) {
        s += score[i]!;
        n++;
      }
      return s / n;
    });
    const best = means.indexOf(Math.max(...means));
    const others = means.filter((_, p) => p !== best);
    return { phase: best, value: means[best]! - others.reduce((s, v) => s + v, 0) / others.length };
  };
  const three = contrast(3);
  const four = contrast(4);
  const [win, lose, beatsPerBar] = four.value >= three.value ? [four, three, 4 as const] : [three, four, 3 as const];
  return { beatsPerBar, downbeat: win.phase, confidence: clamp01((win.value - Math.max(0, lose.value)) / 1.5) };
}
