/**
 * Bounce, like Logic's Bounce Project or Section: one stereo WAV of the mix as
 * preview plays it, with each Track's volume, pan, mute and solo, and the
 * master volume. The whole Set runs from bar 1 to its end plus the tail, like
 * the stems; the Cycle bounces exactly the Cycle area.
 */
import type { CycleRange } from '../audio/engine';
import { type LaneMix, audibleVolume, panOf } from '../audio/mix';
import type { PlaybackPlan } from '../audio/plan';
import { type RenderChannel, type RenderOptions, type RenderRange, TAIL_SEC, assertFitsWav, loadVoices, renderWav } from './render';
import { safeFileName } from './fileNames';

export type BounceRange = 'set' | 'cycle';

export function bounceRange(plan: PlaybackPlan, which: BounceRange, cycle: CycleRange | null): RenderRange {
  if (which === 'cycle' && cycle && cycle.endSec > cycle.startSec) return { fromSec: cycle.startSec, toSec: cycle.endSec };
  return { fromSec: 0, toSec: plan.durationSec + TAIL_SEC };
}

/** The Tracks that are heard, at their level and pan; muted and unsoloed Tracks are left out. */
export function bounceChannels(trackIds: readonly string[], mix: Readonly<Record<string, LaneMix>>): RenderChannel[] {
  return trackIds.map((trackId) => ({ trackId, volume: audibleVolume(mix, trackId), pan: panOf(mix, trackId) })).filter((c) => c.volume > 0);
}

/** The bounce file's name: the Set title, e.g. "Sunday.wav". */
export function bounceFileName(title: string): string {
  return `${safeFileName(title, 'Untitled Set')}.wav`;
}

export async function renderBounce(params: {
  plan: PlaybackPlan;
  channels: readonly RenderChannel[];
  master: number;
  range: RenderRange;
  recordings: ReadonlyMap<string, AudioBuffer>;
  loadSample: (url: string) => Promise<AudioBuffer | null>;
  options: RenderOptions;
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { plan, recordings, loadSample, ...render } = params;
  assertFitsWav(render.range, render.options);
  return renderWav({ loaded: await loadVoices(plan, recordings, loadSample), ...render });
}
