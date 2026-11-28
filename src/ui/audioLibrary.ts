/**
 * Decoded recordings by audio id, kept outside Set state because AudioBuffers
 * are not serializable. Components subscribe with useAudioLibrary(); loading a
 * Set fills it in the background, so the window opens before audio is ready.
 */
import { useSyncExternalStore } from 'react';
import { channelsOf, decodeAudioFile } from '../audio/context';
import { renderDemoSong } from '../audio/demoSong';
import { type Peaks, computePeaks } from '../audio/peaks';
import type { Song } from '../domain/song';
import { getAudio } from '../storage/db';

export type AudioEntry =
  | { status: 'loading' }
  | { status: 'ready'; buffer: AudioBuffer; peaks: Peaks }
  | { status: 'missing'; message: string };

let entries: ReadonlyMap<string, AudioEntry> = new Map();
const listeners = new Set<() => void>();

function set(audioId: string, entry: AudioEntry): void {
  entries = new Map(entries).set(audioId, entry);
  for (const l of listeners) l();
}

export function addAudio(audioId: string, buffer: AudioBuffer): void {
  set(audioId, { status: 'ready', buffer, peaks: computePeaks(channelsOf(buffer), buffer.sampleRate) });
}

/** Loads a Song's recording from local storage (or renders the demo), once. Songs without one have nothing to load. */
export async function ensureAudio(song: Song): Promise<void> {
  const { audioId, source } = song;
  if (!audioId || source.kind === 'none' || entries.has(audioId)) return;
  set(audioId, { status: 'loading' });
  try {
    if (source.kind === 'demo') return addAudio(audioId, await renderDemoSong());
    const blob = await getAudio(audioId);
    if (!blob) return set(audioId, { status: 'missing', message: `“${source.fileName}” is not on this computer.` });
    addAudio(audioId, await decodeAudioFile(blob));
  } catch (e) {
    set(audioId, { status: 'missing', message: e instanceof Error ? e.message : String(e) });
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useAudioLibrary(): ReadonlyMap<string, AudioEntry> {
  return useSyncExternalStore(subscribe, () => entries);
}
