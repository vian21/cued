/**
 * Stem export: one full-length WAV per Track, all starting at bar 1 (output
 * time 0) and all the same length, zipped. Each stem is rendered from the same
 * plan and voices as preview playback, in short windows on an
 * OfflineAudioContext, so a long Set never needs one huge buffer.
 */
import type { PlaybackPlan } from '../audio/plan';
import { type VoiceSource, planVoices, scheduleVoice } from '../audio/voices';
import { type BitDepth, encodePcm, wavHeader } from './wav';
import { type ZipInput, buildZip } from './zip';

export interface StemTrack {
  id: string;
  /** The stem's name inside the zip (fileNames.ts). */
  fileName: string;
  /** Fader level and pan baked into the stem (1 and 0 for a flat stem). */
  volume: number;
  pan: number;
}

export interface StemOptions {
  sampleRate: number;
  bitDepth: BitDepth;
}

/** Room after the end of the Set for the last sounds to ring out. */
const TAIL_SEC = 2;
const WINDOW_SEC = 30;
const CHANNELS = 2;

/** A WAV file stores its size in 32 bits, so one stem stays under 4 GB. */
const MAX_WAV_BYTES = 0xffffffff;

/** Frames in each stem: the Set and its tail. */
export function stemFrames(plan: PlaybackPlan, options: StemOptions): number {
  return Math.ceil((plan.durationSec + TAIL_SEC) * options.sampleRate);
}

/** Bytes of one stem, to refuse an export that is too long before rendering. */
export function stemBytes(plan: PlaybackPlan, options: StemOptions): number {
  return 44 + stemFrames(plan, options) * CHANNELS * (options.bitDepth / 8);
}

export async function renderStems(params: {
  plan: PlaybackPlan;
  tracks: readonly StemTrack[];
  recordings: ReadonlyMap<string, AudioBuffer>;
  loadSample: (url: string) => Promise<AudioBuffer | null>;
  options: StemOptions;
  /** Small files zipped after the stems, such as the Live Set. */
  extras?: readonly ZipInput[];
  /** Called with the share done, 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { plan, tracks, recordings, options, onProgress, signal } = params;
  if (stemBytes(plan, options) > MAX_WAV_BYTES) throw new Error('The Set is too long to export as WAV.');

  const urls = [...new Set([...plan.hits.map((h) => h.url), ...plan.drones.map((d) => d.url)])];
  const samples = new Map(await Promise.all(urls.map(async (u) => [u, await params.loadSample(u)] as const)));
  const bufferOf = (source: VoiceSource) => (source.kind === 'recording' ? recordings.get(source.audioId) : samples.get(source.url)) ?? null;
  const voices = planVoices(plan, (source) => bufferOf(source)?.duration ?? null);

  const sr = options.sampleRate;
  const frames = stemFrames(plan, options);
  const windowFrames = WINDOW_SEC * sr;
  const windows = Math.ceil(frames / windowFrames);
  const entries: ZipInput[] = [];

  for (const [index, track] of tracks.entries()) {
    const own = voices.filter((v) => v.trackId === track.id);
    const header = wavHeader(frames, CHANNELS, sr, options.bitDepth);
    const parts: BlobPart[] = [header];
    for (let w = 0; w < windows; w++) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const start = w * windowFrames;
      const length = Math.min(windowFrames, frames - start);
      const from = start / sr;
      const to = (start + length) / sr;
      const sounding = own.filter((v) => v.atSec < to && v.atSec + v.durSec > from);
      let pcm: Uint8Array<ArrayBuffer>;
      if (sounding.length === 0) {
        pcm = new Uint8Array(length * CHANNELS * (options.bitDepth / 8));
      } else {
        const ctx = new OfflineAudioContext(CHANNELS, length, sr);
        const gain = ctx.createGain();
        const pan = ctx.createStereoPanner();
        gain.gain.value = track.volume;
        pan.pan.value = track.pan;
        gain.connect(pan).connect(ctx.destination);
        for (const v of sounding) scheduleVoice(ctx, gain, bufferOf(v.source)!, v, { from, to, at: 0 }, 0);
        const rendered = await ctx.startRendering();
        pcm = encodePcm(Array.from({ length: CHANNELS }, (_, c) => rendered.getChannelData(c)), options.bitDepth);
      }
      parts.push(new Blob([pcm]));
      onProgress?.((index + (w + 1) / windows) / tracks.length);
    }
    entries.push({ name: track.fileName, data: new Blob(parts) });
  }
  return buildZip([...entries, ...(params.extras ?? [])]);
}
