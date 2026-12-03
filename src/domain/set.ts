/**
 * A Set is the document a user opens and saves: an ordered list of Songs played
 * back to back on one timeline, with a Gap before each Song, and the Tracks
 * that play over all of them (ADR 0005).
 *
 * Each Song keeps its own recording, Sections, Tempo Map, key, and
 * Arrangement. Tracks belong to the Set: a Click Track has a click kit, a Guide
 * Track a language, and every Track has its own name.
 */
import { MAX_BEATS, type MeterFields, meterFields, signatureText } from './meter';
import type { Arrangement, ArrangementItem } from './arrangement';
import type { Song } from './song';
import { unshareSections } from './sectionCopies';
import { MAX_BPM, MIN_BPM, type TempoMap, constantTempo } from './tempo';

export interface SongDoc {
  song: Song;
  arrangement: Arrangement;
}

/** Silence before a Song, in bars (at the previous Song's last tempo) or seconds. */
export interface Gap {
  unit: 'bars' | 'sec';
  value: number;
}

interface SetEntry {
  songId: string;
  /** Ignored for the first Song. */
  gapBefore: Gap;
}

export type TrackKind = 'audio' | 'metronome' | 'guide' | 'drone';

export type Track =
  | { id: string; kind: 'audio'; name: string }
  | {
      id: string;
      kind: 'metronome';
      name: string;
      clickKit: string;
      /** Click sounds for single Songs, by Song id; other Songs use `clickKit`. */
      songKits?: Readonly<Record<string, string>>;
    }
  | { id: string; kind: 'guide'; name: string; language: string }
  | { id: string; kind: 'drone'; name: string };

export type TrackPatch = Partial<{
  name: string;
  clickKit: string;
  language: string;
  /** A Click Track's sound for one Song; null goes back to the Track's sound. */
  songKit: { songId: string; kit: string | null };
}>;

/** The click sound a Click Track plays during a Song (or outside any Song, for null). */
export function clickKitFor(track: Extract<Track, { kind: 'metronome' }>, songId: string | null): string {
  return (songId && track.songKits?.[songId]) || track.clickKit;
}

/** The Set's own tempo and meter: the grid of an empty Set, and the start of every new Song without a recording. */
export interface SetTempo extends Pick<MeterFields, 'beatsPerBar' | 'beatUnit' | 'grouping' | 'accents'> {
  bpm: number;
}

export interface SetDoc {
  id: string;
  title: string;
  tempo: SetTempo;
  /** The Set's own key: the Drone of an empty Set, and the key every new Song starts in. */
  key: string | null;
  songs: Readonly<Record<string, SongDoc>>;
  order: readonly SetEntry[];
  tracks: readonly Track[];
}

export const NO_GAP: Gap = { unit: 'bars', value: 0 };
export const DEFAULT_SET_TEMPO: SetTempo = { bpm: 120, beatsPerBar: 4 };
export const MAX_GAP_BARS = 32;
export const MAX_GAP_SEC = 120;

const TRACK_LABELS: Record<TrackKind, string> = {
  audio: 'Audio',
  metronome: 'Click',
  guide: 'Guide Vocal',
  drone: 'Drone',
};

export function newTrack(id: string, kind: TrackKind, name = TRACK_LABELS[kind]): Track {
  switch (kind) {
    case 'audio':
      return { id, kind, name };
    case 'metronome':
      return { id, kind, name, clickKit: 'classic' };
    case 'guide':
      return { id, kind, name, language: 'en' };
    case 'drone':
      return { id, kind, name };
  }
}

/** A new Set with the standard Tracks: Audio, Click, Guide Vocal, Drone, named `trackNames` (the UI passes them in its language). */
export function createSet(id: string, title: string, makeId: () => string, trackNames: Record<TrackKind, string> = TRACK_LABELS): SetDoc {
  return {
    id,
    title: title.trim() || 'Untitled Set',
    tempo: DEFAULT_SET_TEMPO,
    key: null,
    songs: {},
    order: [],
    tracks: (['audio', 'metronome', 'guide', 'drone'] as const).map((kind) => newTrack(makeId(), kind, trackNames[kind])),
  };
}

export function updateTrack(track: Track, patch: TrackPatch): Track {
  const name = patch.name?.trim() || track.name;
  switch (track.kind) {
    case 'metronome': {
      const { songKit } = patch;
      if (!songKit) return { ...track, name, clickKit: patch.clickKit ?? track.clickKit };
      const { [songKit.songId]: _old, ...rest } = track.songKits ?? {};
      const songKits = songKit.kit && songKit.kit !== track.clickKit ? { ...rest, [songKit.songId]: songKit.kit } : rest;
      const { songKits: _drop, ...base } = track;
      return { ...base, name, clickKit: patch.clickKit ?? track.clickKit, ...(Object.keys(songKits).length ? { songKits } : {}) };
    }
    case 'guide':
      return { ...track, name, language: patch.language ?? track.language };
    default:
      return { ...track, name };
  }
}

export function clampGap(gap: Gap): Gap {
  const max = gap.unit === 'bars' ? MAX_GAP_BARS : MAX_GAP_SEC;
  const value = Math.min(max, Math.max(0, gap.unit === 'bars' ? Math.round(gap.value) : Math.round(gap.value * 10) / 10));
  return { unit: gap.unit, value };
}

/** Songs in Set order. */
export function songsInOrder(set: SetDoc): SongDoc[] {
  return set.order.flatMap((e) => {
    const doc = set.songs[e.songId];
    return doc ? [doc] : [];
  });
}

export function clampSetTempo(tempo: SetTempo): SetTempo {
  const plain = `${Math.min(MAX_BEATS, Math.max(1, Math.round(tempo.beatsPerBar)))}/4`;
  return {
    bpm: Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(tempo.bpm * 100) / 100)),
    ...(meterFields(signatureText(tempo), tempo.accents) ?? meterFields(plain)!),
  };
}

/** The Set tempo as a Tempo Map from beat 0. */
export function setTempoMap(tempo: SetTempo): TempoMap {
  const map = constantTempo(tempo.bpm, tempo.beatsPerBar);
  const { bpm: _, beatsPerBar: __, ...meter } = tempo;
  return { ...map, segments: [{ ...map.segments[0]!, ...meter }] };
}

/**
 * The Audio Track a Song's recording plays on: the item's own when given and
 * set, else the Song's, else the first Audio Track when those are gone.
 */
export function audioTrackOf(set: SetDoc, song: Song, item?: ArrangementItem): string | null {
  const audio = set.tracks.filter((t) => t.kind === 'audio');
  return (audio.find((t) => t.id === item?.audioTrackId) ?? audio.find((t) => t.id === song.audioTrackId) ?? audio[0])?.id ?? null;
}

/** Fills in fields added since a Set was saved, so older Sets open. */
export function normalizeSet(doc: SetDoc): SetDoc {
  const saved = doc as Partial<SetDoc>;
  const tempo = saved.tempo ?? DEFAULT_SET_TEMPO;
  const key = saved.key ?? null;
  // Songs without a recording no longer share bars between items (sectionCopies.ts).
  const songs = Object.fromEntries(
    Object.entries(doc.songs).map(([id, d]) => {
      let n = 0;
      return [id, unshareSections(d, () => `${id}.u${n++}`)];
    }),
  );
  const unchanged = Object.keys(songs).every((id) => songs[id] === doc.songs[id]);
  return tempo === doc.tempo && key === doc.key && unchanged ? doc : { ...doc, tempo, key, songs };
}

/** The recordings the Set's Songs use, each once (Songs split from one recording share it). */
export function audioIdsOf(doc: SetDoc): string[] {
  return [...new Set(Object.values(doc.songs).flatMap((d) => (d.song.audioId ? [d.song.audioId] : [])))];
}
