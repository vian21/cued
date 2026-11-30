/**
 * Offline rendering of a PlaybackPlan to one stereo WAV: the same voices as
 * preview playback (audio/voices.ts), through one channel per Track (volume
 * and pan) into a master gain. Rendered in short windows on an
 * OfflineAudioContext, so a long Set never needs one huge buffer. Stems render
 * one Track per file; a bounce renders the whole mix into one.
 */
import type { PlaybackPlan } from '../audio/plan';
import { type Voice, type VoiceSource, planVoices, scheduleVoice } from '../audio/voices';
import { CuedError } from '../errors';
import { type BitDepth, encodePcm, wavHeader } from './wav';

export interface RenderOptions {
  sampleRate: number;
  bitDepth: BitDepth;
}

/** A Track in the render, with the level and pan baked into the file. */
export interface RenderChannel {
  trackId: string;
  volume: number;
  pan: number;
}

/** Output seconds rendered, from `fromSec` (time 0 of the file) to `toSec`. */
export interface RenderRange {
  fromSec: number;
  toSec: number;
}

/** Room after the end of the Set for the last sounds to ring out. */
export const TAIL_SEC = 2;
const WINDOW_SEC = 30;
const CHANNELS = 2;
/** A WAV file stores its size in 32 bits, so one file stays under 4 GB. */
const MAX_WAV_BYTES = 0xffffffff;

/** Frames of the WAV file for `range`. */
export const wavFrames = (range: RenderRange, sampleRate: number): number => Math.ceil((range.toSec - range.fromSec) * sampleRate);

/** Bytes of the WAV file for `range`, to refuse an export that is too long before rendering. */
export function wavBytes(range: RenderRange, options: RenderOptions): number {
  return 44 + wavFrames(range, options.sampleRate) * CHANNELS * (options.bitDepth / 8);
}

/** The plan's voices and their buffers, with every sample the plan uses loaded. */
export interface LoadedVoices {
  voices: readonly Voice[];
  bufferOf: (source: VoiceSource) => AudioBuffer | null;
}

export async function loadVoices(
  plan: PlaybackPlan,
  recordings: ReadonlyMap<string, AudioBuffer>,
  loadSample: (url: string) => Promise<AudioBuffer | null>,
): Promise<LoadedVoices> {
  const urls = [...new Set([...plan.hits.map((h) => h.url), ...plan.drones.map((d) => d.url)])];
  const samples = new Map(await Promise.all(urls.map(async (u) => [u, await loadSample(u)] as const)));
  const bufferOf = (source: VoiceSource) => (source.kind === 'recording' ? recordings.get(source.audioId) : samples.get(source.url)) ?? null;
  return { voices: planVoices(plan, (source) => bufferOf(source)?.duration ?? null), bufferOf };
}

/** Throws when `range` does not fit in a WAV file. */
export function assertFitsWav(range: RenderRange, options: RenderOptions): void {
  if (wavBytes(range, options) > MAX_WAV_BYTES) throw new CuedError('tooLongForWav', 'The Set is too long to export as WAV.');
}

/** One WAV file of `channels` mixed into `master`, over `range`. */
export async function renderWav(params: {
  loaded: LoadedVoices;
  channels: readonly RenderChannel[];
  master: number;
  range: RenderRange;
  options: RenderOptions;
  /** Called with the share done, 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { loaded, channels, master, range, options, onProgress, signal } = params;
  assertFitsWav(range, options);
  const sr = options.sampleRate;
  const frames = wavFrames(range, sr);
  const windowFrames = WINDOW_SEC * sr;
  const windows = Math.max(1, Math.ceil(frames / windowFrames));
  const own = loaded.voices.filter((v) => channels.some((c) => c.trackId === v.trackId));
  const parts: BlobPart[] = [wavHeader(frames, CHANNELS, sr, options.bitDepth)];

  for (let w = 0; w < windows; w++) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const start = w * windowFrames;
    const length = Math.min(windowFrames, frames - start);
    if (length <= 0) break;
    const from = range.fromSec + start / sr;
    const to = range.fromSec + (start + length) / sr;
    const sounding = own.filter((v) => v.atSec < to && v.atSec + v.durSec > from);
    let pcm: Uint8Array<ArrayBuffer>;
    if (sounding.length === 0 || master === 0) {
      pcm = new Uint8Array(length * CHANNELS * (options.bitDepth / 8));
    } else {
      const ctx = new OfflineAudioContext(CHANNELS, length, sr);
      const out = ctx.createGain();
      out.gain.value = master;
      out.connect(ctx.destination);
      const inputs = new Map(
        channels.map((c) => {
          const gain = ctx.createGain();
          const pan = ctx.createStereoPanner();
          gain.gain.value = c.volume;
          pan.pan.value = c.pan;
          gain.connect(pan).connect(out);
          return [c.trackId, gain] as const;
        }),
      );
      for (const v of sounding) scheduleVoice(ctx, inputs.get(v.trackId)!, loaded.bufferOf(v.source)!, v, { from, to, at: 0 }, 0);
      const rendered = await ctx.startRendering();
      pcm = encodePcm(Array.from({ length: CHANNELS }, (_, c) => rendered.getChannelData(c)), options.bitDepth);
    }
    parts.push(new Blob([pcm]));
    onProgress?.((w + 1) / windows);
  }
  return new Blob(parts, { type: 'audio/wav' });
}
