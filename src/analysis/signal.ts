/** Signal helpers shared by the detectors. Pure functions on PCM arrays. */

/** The mean of the channels, as one mono signal. */
export function downmix(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first.slice();
  const out = new Float32Array(first.length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i]! += ch[i] ?? 0;
  const g = 1 / channels.length;
  for (let i = 0; i < out.length; i++) out[i]! *= g;
  return out;
}

/** The analysis rate: detection works on audio decimated to about 11 kHz. */
export const ANALYSIS_RATE = 11025;

/**
 * Low-pass filters and keeps every `factor`-th sample, for a rate near
 * ANALYSIS_RATE. The filter is a Blackman-windowed sinc, evaluated only at the
 * kept samples, and has no delay: output sample i lines up with input i·factor.
 */
export function decimate(x: Float32Array, sampleRate: number): { signal: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_RATE));
  if (factor === 1) return { signal: x, rate: sampleRate };
  const half = 4 * factor;
  const taps = new Float64Array(2 * half + 1);
  const cutoff = 0.45 / factor;
  let sum = 0;
  for (let k = -half; k <= half; k++) {
    const sinc = k === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * k) / (Math.PI * k);
    const w = 0.42 + 0.5 * Math.cos((Math.PI * k) / half) + 0.08 * Math.cos((2 * Math.PI * k) / half);
    taps[k + half] = sinc * w;
    sum += sinc * w;
  }
  for (let k = 0; k < taps.length; k++) taps[k]! /= sum;

  const out = new Float32Array(Math.floor(x.length / factor));
  for (let i = 0; i < out.length; i++) {
    const c = i * factor;
    let acc = 0;
    if (c - half >= 0 && c + half < x.length) {
      for (let k = 0; k < taps.length; k++) acc += taps[k]! * x[c - half + k]!;
    } else {
      for (let k = 0; k < taps.length; k++) acc += taps[k]! * (x[c - half + k] ?? 0);
    }
    out[i] = acc;
  }
  return { signal: out, rate: sampleRate / factor };
}

export const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
