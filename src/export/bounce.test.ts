import { describe, expect, it } from 'vitest';
import type { LaneMix } from '../audio/mix';
import type { PlaybackPlan } from '../audio/plan';
import { bounceChannels, bounceFileName, bounceRange } from './bounce';
import { TAIL_SEC, wavBytes } from './render';

const plan: PlaybackPlan = { slices: [], hits: [], drones: [], durationSec: 100 };
const lane = (volume: number, patch: Partial<LaneMix> = {}): LaneMix => ({ volume, pan: 0, mute: false, solo: false, ...patch });

describe('bounce', () => {
  it('bounces the whole Set from bar 1 with the tail, or exactly the Cycle area', () => {
    const cycle = { startSec: 10, endSec: 18 };
    expect(bounceRange(plan, 'set', cycle)).toEqual({ fromSec: 0, toSec: 100 + TAIL_SEC });
    expect(bounceRange(plan, 'cycle', cycle)).toEqual({ fromSec: 10, toSec: 18 });
  });

  it('bounces the whole Set when there is no Cycle area', () => {
    expect(bounceRange(plan, 'cycle', null)).toEqual({ fromSec: 0, toSec: 100 + TAIL_SEC });
  });

  it('mixes the Tracks preview plays, at their volume and pan', () => {
    const mix = { audio: lane(0.9, { pan: -0.5 }), click: lane(0.6, { mute: true }), guide: lane(1) };
    expect(bounceChannels(['audio', 'click', 'guide'], mix)).toEqual([
      { trackId: 'audio', volume: 0.9, pan: -0.5 },
      { trackId: 'guide', volume: 1, pan: 0 },
    ]);
  });

  it('mixes only the soloed Tracks while any is soloed', () => {
    const mix = { audio: lane(0.9), click: lane(0.6, { solo: true }) };
    expect(bounceChannels(['audio', 'click'], mix)).toEqual([{ trackId: 'click', volume: 0.6, pan: 0 }]);
  });

  it('names the file after the Set', () => {
    expect([bounceFileName('Sunday 12/1'), bounceFileName(' ')]).toEqual(['Sunday 12-1.wav', 'Untitled Set.wav']);
  });

  it('sizes the WAV of a range, stereo', () => {
    expect(wavBytes({ fromSec: 10, toSec: 11 }, { sampleRate: 48000, bitDepth: 24 })).toBe(44 + 48000 * 2 * 3);
  });
});
