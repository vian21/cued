/** Waveform peaks: min/max per block of samples, so long audio draws quickly at any zoom. */

export interface Peaks {
  sampleRate: number;
  samplesPerPeak: number;
  min: Float32Array;
  max: Float32Array;
}

export function computePeaks(channels: readonly Float32Array[], sampleRate: number, samplesPerPeak = 256): Peaks {
  const length = channels[0]?.length ?? 0;
  const count = Math.ceil(length / samplesPerPeak);
  const min = new Float32Array(count);
  const max = new Float32Array(count);
  for (let p = 0; p < count; p++) {
    let lo = 0;
    let hi = 0;
    const end = Math.min(length, (p + 1) * samplesPerPeak);
    for (const data of channels) {
      for (let i = p * samplesPerPeak; i < end; i++) {
        const v = data[i]!;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    min[p] = lo;
    max[p] = hi;
  }
  return { sampleRate, samplesPerPeak, min, max };
}

/** Min and max over [startSec, endSec). Silence outside the audio. */
export function peakRange(peaks: Peaks, startSec: number, endSec: number): [number, number] {
  const toIndex = (sec: number) => Math.floor((sec * peaks.sampleRate) / peaks.samplesPerPeak);
  const from = Math.max(0, toIndex(startSec));
  const to = Math.min(peaks.min.length, Math.max(from + 1, toIndex(endSec)));
  let lo = 0;
  let hi = 0;
  for (let i = from; i < to; i++) {
    if (peaks.min[i]! < lo) lo = peaks.min[i]!;
    if (peaks.max[i]! > hi) hi = peaks.max[i]!;
  }
  return [lo, hi];
}
