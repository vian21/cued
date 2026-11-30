import { describe, expect, it } from 'vitest';
import { type LaneMix, audibleVolume } from './mix';
import { COUNT_IN_CHANNEL } from './plan';

const lane = (volume: number, patch: Partial<LaneMix> = {}): LaneMix => ({ volume, pan: 0, mute: false, solo: false, ...patch });

describe('mix', () => {
  it('plays a Track at its volume unless it is muted', () => {
    const mix = { a: lane(0.8), b: lane(0.5, { mute: true }) };
    expect([audibleVolume(mix, 'a'), audibleVolume(mix, 'b')]).toEqual([0.8, 0]);
  });

  it('plays only soloed Tracks while any is soloed, muted or not', () => {
    const mix = { a: lane(0.8), b: lane(0.5, { solo: true, mute: true }) };
    expect([audibleVolume(mix, 'a'), audibleVolume(mix, 'b')]).toEqual([0, 0.5]);
  });

  it('plays a Track with no entry at unity', () => {
    expect(audibleVolume({}, 'x')).toBe(1);
  });

  it('always plays the count-in, and a count-in solo silences nothing', () => {
    const mix = { a: lane(0.8), [COUNT_IN_CHANNEL]: lane(0.6, { mute: true, solo: true }) };
    expect([audibleVolume(mix, 'a'), audibleVolume(mix, COUNT_IN_CHANNEL)]).toEqual([0.8, 0.6]);
  });
});
