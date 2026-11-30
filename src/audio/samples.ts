/**
 * Samples (click sounds, Guide Vocals, Drone pads) fetched and decoded once per
 * URL, shared by preview playback and export.
 */
import { audioContext } from './context';

const pending = new Map<string, Promise<AudioBuffer | null>>();
const ready = new Map<string, AudioBuffer>();

/** The sample at `url`, decoded; null when it cannot be fetched or decoded. */
export function loadSample(url: string): Promise<AudioBuffer | null> {
  let sample = pending.get(url);
  if (!sample) {
    sample = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((bytes) => audioContext().decodeAudioData(bytes))
      .then((buffer) => (ready.set(url, buffer), buffer))
      .catch(() => null);
    pending.set(url, sample);
  }
  return sample;
}

/** The sample at `url` once it has loaded. */
export const loadedSample = (url: string): AudioBuffer | undefined => ready.get(url);
