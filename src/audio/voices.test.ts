import { describe, expect, it } from 'vitest';
import type { PlaybackPlan } from './plan';
import { FADE, type Voice, envelope, gainAt, planVoices } from './voices';

const plan: PlaybackPlan = {
  slices: [{ trackId: 'a', audioId: 'rec', startSec: 2, durationSec: 10, sourceOffsetSec: -1 }],
  hits: [{ trackId: 'k', atSec: 1, url: 'click' }],
  drones: [{ trackId: 'd', startSec: 0, endSec: 100, url: 'pad' }],
  durationSec: 100,
};
const lengths: Record<string, number> = { 'rec:rec': 5, click: 0.05, pad: 60 };

describe('voices', () => {
  const voices = planVoices(plan, (s) => lengths[s.kind === 'recording' ? `rec:${s.audioId}` : s.url] ?? null);

  it('plays recordings from their start, up to their end', () => {
    // 1 s before the recording starts is silence; then 5 s of audio, not 10.
    expect(voices.find((v) => v.trackId === 'a')).toMatchObject({ atSec: 3, offsetSec: 0, durSec: 5 });
  });

  it('plays samples whole and loops drone pads in crossfaded chunks from the middle', () => {
    expect(voices.find((v) => v.trackId === 'k')).toMatchObject({ atSec: 1, durSec: 0.05 });
    const pads = voices.filter((v) => v.trackId === 'd');
    expect(pads.map((v) => [v.atSec, v.offsetSec, v.durSec])).toEqual([[0, 8, 40], [36, 8, 40], [72, 8, 28]]);
    expect(pads[1]).toMatchObject({ fadeIn: 4, fadeOut: 4 });
  });

  it('skips sources that are not loaded', () => {
    expect(planVoices(plan, () => null)).toEqual([]);
  });

  const v: Voice = { trackId: 't', source: { kind: 'sample', url: 'x' }, atSec: 0, offsetSec: 0, durSec: 10, fadeIn: 1, fadeOut: 2 };

  it('fades in and out', () => {
    expect([gainAt(v, 0), gainAt(v, 0.5), gainAt(v, 5), gainAt(v, 9), gainAt(v, 10)]).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it('continues the envelope exactly across render windows', () => {
    expect(envelope(v, 0, 0.5, 0)).toEqual([[0, 0], [0.5, 0.5]]);
    expect(envelope(v, 0.5, 10, 0)).toEqual([[0.5, 0.5], [1, 1], [8, 1], [10, 0]]);
  });

  it('fades where a preview window cuts a voice', () => {
    expect(envelope(v, 5, 6, FADE).map(([, g]) => g)).toEqual([0, 1, 1, 0]);
  });
});
