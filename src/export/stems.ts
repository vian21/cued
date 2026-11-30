/**
 * Stem export: one full-length WAV per Track, all starting at bar 1 (output
 * time 0) and all the same length, zipped. Each stem is rendered on its own
 * (render.ts), from the same plan and voices as preview playback.
 */
import type { PlaybackPlan } from '../audio/plan';
import { type RenderChannel, type RenderOptions, type RenderRange, TAIL_SEC, assertFitsWav, loadVoices, renderWav } from './render';
import { type ZipInput, buildZip } from './zip';

export interface StemTrack extends RenderChannel {
  /** The stem's name inside the zip (fileNames.ts). */
  fileName: string;
}

/** What every stem covers: bar 1 to the end of the Set, and a tail. */
export const stemRange = (plan: PlaybackPlan): RenderRange => ({ fromSec: 0, toSec: plan.durationSec + TAIL_SEC });

export async function renderStems(params: {
  plan: PlaybackPlan;
  tracks: readonly StemTrack[];
  recordings: ReadonlyMap<string, AudioBuffer>;
  loadSample: (url: string) => Promise<AudioBuffer | null>;
  options: RenderOptions;
  /** Small files zipped after the stems, such as the Live Set. */
  extras?: readonly ZipInput[];
  /** Called with the share done, 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { plan, tracks, options, onProgress, signal } = params;
  const range = stemRange(plan);
  assertFitsWav(range, options);
  const loaded = await loadVoices(plan, params.recordings, params.loadSample);
  const entries: ZipInput[] = [];
  for (const [index, track] of tracks.entries()) {
    const data = await renderWav({
      loaded,
      channels: [track],
      master: 1,
      range,
      options,
      onProgress: (done) => onProgress?.((index + done) / tracks.length),
      signal,
    });
    entries.push({ name: track.fileName, data });
  }
  return buildZip([...entries, ...(params.extras ?? [])]);
}
