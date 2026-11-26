/**
 * Decoded audio for each Song, kept outside project state because AudioBuffers
 * are not serializable. IndexedDB persistence comes later (plan.md, iteration 6).
 */
import { channelsOf } from '../audio/context';
import { type Peaks, computePeaks } from '../audio/peaks';

export interface SongAudio {
  buffer: AudioBuffer;
  peaks: Peaks;
}

const library = new Map<string, SongAudio>();

export function registerSongAudio(songId: string, buffer: AudioBuffer): SongAudio {
  const entry = { buffer, peaks: computePeaks(channelsOf(buffer), buffer.sampleRate) };
  library.set(songId, entry);
  return entry;
}

export function getSongAudio(songId: string): SongAudio | undefined {
  return library.get(songId);
}
