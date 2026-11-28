/**
 * Stem export: one full-length WAV per Track, all starting at bar 1 (output
 * time 0) and all the same length, zipped. Each stem is rendered from the same
 * plan and voices as preview playback, in short windows on an
 * OfflineAudioContext, so a long Set never needs one huge buffer.
 */
import type { PlaybackPlan } from '../audio/plan';
import { type VoiceSource, planVoices, scheduleVoice } from '../audio/voices';
import { type BitDepth, encodePcm, wavHeader } from './wav';
import { MAX_ZIP_BYTES, type ZipEntry, buildZip, crc32, safeFileName } from './zip';

export interface StemTrack {
  id: string;
  name: string;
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

/** File name inside the zip: Track order, then name, e.g. "02 Click.wav". */
export function stemFileName(index: number, name: string): string {
  return `${String(index + 1).padStart(2, '0')} ${safeFileName(name, 'Track')}.wav`;
}

/** Bytes the zip will take, to refuse an export that is too large before rendering. */
export function stemsSize(plan: PlaybackPlan, trackCount: number, options: StemOptions): number {
  const frames = Math.ceil((plan.durationSec + TAIL_SEC) * options.sampleRate);
  return trackCount * (44 + 30 + 46 + 40 + frames * CHANNELS * (options.bitDepth / 8)) + 22;
}

export async function renderStems(params: {
  plan: PlaybackPlan;
  tracks: readonly StemTrack[];
  recordings: ReadonlyMap<string, AudioBuffer>;
  loadSample: (url: string) => Promise<AudioBuffer | null>;
  options: StemOptions;
  /** Small files zipped after the stems, such as the MIDI file. */
  extras?: readonly ZipEntry[];
  /** Called with the share done, 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { plan, tracks, recordings, options, onProgress, signal } = params;
  if (stemsSize(plan, tracks.length, options) > MAX_ZIP_BYTES) throw new Error('The Set is too long to export these Tracks in one file.');

  const urls = [...new Set([...plan.hits.map((h) => h.url), ...plan.drones.map((d) => d.url)])];
  const samples = new Map(await Promise.all(urls.map(async (u) => [u, await params.loadSample(u)] as const)));
  const bufferOf = (source: VoiceSource) => (source.kind === 'recording' ? recordings.get(source.audioId) : samples.get(source.url)) ?? null;
  const voices = planVoices(plan, (source) => bufferOf(source)?.duration ?? null);

  const sr = options.sampleRate;
  const frames = Math.ceil((plan.durationSec + TAIL_SEC) * sr);
  const windowFrames = WINDOW_SEC * sr;
  const windows = Math.ceil(frames / windowFrames);
  const entries: ZipEntry[] = [];

  for (const [index, track] of tracks.entries()) {
    const own = voices.filter((v) => v.trackId === track.id);
    const header = wavHeader(frames, CHANNELS, sr, options.bitDepth);
    const parts: BlobPart[] = [header];
    let crc = crc32(header);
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
      crc = crc32(pcm, crc);
      parts.push(new Blob([pcm]));
      onProgress?.((index + (w + 1) / windows) / tracks.length);
    }
    entries.push({ name: stemFileName(index, track.name), parts, size: header.length + frames * CHANNELS * (options.bitDepth / 8), crc });
  }
  return buildZip([...entries, ...(params.extras ?? [])]);
}
