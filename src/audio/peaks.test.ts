import { describe, expect, it } from 'vitest';
import { computePeaks, peakRange } from './peaks';

describe('peaks', () => {
  it('takes min/max across channels per block', () => {
    const left = Float32Array.from([0.1, -0.5, 0.2, 0.9]);
    const right = Float32Array.from([-0.7, 0, 0, 0]);
    const peaks = computePeaks([left, right], 4, 2);
    expect(Array.from(peaks.min)).toEqual([-0.7, 0].map(Math.fround));
    expect(Array.from(peaks.max)).toEqual([0.1, 0.9].map(Math.fround));
    expect(peakRange(peaks, 0, 1)).toEqual([Math.fround(-0.7), Math.fround(0.9)]);
    expect(peakRange(peaks, 5, 6)).toEqual([0, 0]);
  });
});
