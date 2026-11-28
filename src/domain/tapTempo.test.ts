import { describe, expect, it } from 'vitest';
import { TAP_WINDOW, addTap, tapBpm } from './tapTempo';

const tapAt = (times: number[]) => times.reduce<number[]>((taps, t) => addTap(taps, t), []);

describe('tap tempo', () => {
  it('sets the tempo from the third tap on, averaging the intervals', () => {
    expect(tapBpm(tapAt([0, 500]))).toBeNull();
    expect(tapBpm(tapAt([0, 500, 1000]))).toBe(120);
    // Uneven taps average out: 3 intervals over 1510 ms.
    expect(tapBpm(tapAt([0, 480, 1010, 1510]))).toBe(119);
  });

  it('starts a new run after a pause', () => {
    expect(tapAt([0, 500, 1000, 3500])).toEqual([3500]);
  });

  it('follows the last taps only', () => {
    const slow = Array.from({ length: TAP_WINDOW }, (_, i) => i * 1000);
    const taps = tapAt([...slow, ...Array.from({ length: TAP_WINDOW }, (_, i) => 7500 + (i + 1) * 500)]);
    expect(taps).toHaveLength(TAP_WINDOW);
    expect(tapBpm(taps)).toBe(120);
  });
});
