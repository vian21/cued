/**
 * Song structure: Sections cover the Song with no gaps or overlaps, split by
 * shared Cut Markers (ADR 0002).
 *
 * The partition is stored as an ordered list of Sections, each holding its
 * start beat. A Section ends where the next one starts; the last one ends at
 * `song.endBeat`. Cut Markers are therefore `sections[1..].startBeat`. Every
 * boundary sits on a whole beat: bars by default, beats when snapping is
 * overridden (for pickups).
 */
import { type DroneRegion, clampDroneRegions, copyDroneStretch, cutDroneRegions, refitDroneRegions, rippleDroneRegions } from './drone';
import { type SectionType, defaultSectionName } from './sectionTypes';
import { type TempoMap, type TempoSegment, beatAfterBars, beatToSec, secToBeat, segmentAt } from './tempo';
import { sameMeter } from './meter';

export type SectionId = string;

/**
 * A stretch of a Song. `type` null means unmarked: part of the Song nobody has
 * named yet. A new Song is one unmarked Section; the user marks Sections in it
 * (Intro, Verse, ...). Unmarked Sections have no marker and no Count-In.
 */
interface Section {
  id: SectionId;
  startBeat: number;
  type: SectionType | null;
  name: string;
}

export const isMarked = (section: Section): boolean => section.type !== null;

/** Where a Song's recording comes from, so a saved Set can load it again. `none`: a Song arranged without a recording. */
export type AudioSource = { kind: 'file'; fileName: string } | { kind: 'demo' } | { kind: 'none' };

export interface Song {
  id: string;
  title: string;
  source: AudioSource;
  /** Key of the recording in the audio store; null for a Song without one. Songs split from one recording share it. */
  audioId: string | null;
  /** The Audio Track the recording plays on. Missing (or deleted): the first Audio Track. */
  audioTrackId?: string;
  /** Length of the source audio in seconds. A Song without a recording ends where its end boundary is. */
  durationSec: number;
  tempo: TempoMap;
  /** Musical key, e.g. "G" or "Bm". null until detected or entered. */
  key: string | null;
  /** Song start boundary (whole beat, may be negative when audio starts before bar 1). */
  startBeat: number;
  /** Song end boundary (whole beat). */
  endBeat: number;
  sections: readonly Section[];
  /**
   * Drone spans in source beats. Missing: one pad over the whole Song in the
   * Song's key (never stored). Empty: the Song has no drone.
   */
  droneRegions?: readonly DroneRegion[];
}

const MIN_SECTION_BEATS = 1;
/** Longest Song without a recording: 999 bars of 16. */
export const MAX_SONG_BEATS = 999 * 16;

export const hasAudio = (song: Song): song is Song & { audioId: string } => song.audioId !== null;

function songBounds(tempo: TempoMap, durationSec: number): { startBeat: number; endBeat: number } {
  const startBeat = Math.floor(secToBeat(tempo, 0) + 1e-6);
  const endBeat = Math.max(startBeat + MIN_SECTION_BEATS, Math.ceil(secToBeat(tempo, durationSec) - 1e-6));
  return { startBeat, endBeat };
}

export function createSong(params: {
  id: string;
  title: string;
  durationSec: number;
  tempo: TempoMap;
  firstSectionId: SectionId;
  source?: AudioSource;
  audioId?: string;
}): Song {
  const { startBeat, endBeat } = songBounds(params.tempo, params.durationSec);
  return {
    id: params.id,
    title: params.title,
    source: params.source ?? { kind: 'file', fileName: params.title },
    audioId: params.source?.kind === 'none' ? null : (params.audioId ?? params.id),
    durationSec: params.durationSec,
    tempo: params.tempo,
    key: null,
    startBeat,
    endBeat,
    sections: [{ id: params.firstSectionId, startBeat, type: null, name: '' }],
  };
}

/** A Song without a recording: `bars` bars of the tempo's first meter from bar 1, unmarked. */
export function createBlankSong(params: { id: string; title: string; bars: number; tempo: TempoMap; firstSectionId: SectionId }): Song {
  const beatsPerBar = params.tempo.segments[0]?.beatsPerBar ?? 4;
  const endBeat = Math.min(MAX_SONG_BEATS, Math.max(1, Math.round(params.bars)) * beatsPerBar);
  const tempo = { ...params.tempo, originSec: 0 };
  return {
    id: params.id,
    title: params.title,
    source: { kind: 'none' },
    audioId: null,
    durationSec: beatToSec(tempo, endBeat),
    tempo,
    key: null,
    startBeat: 0,
    endBeat,
    sections: [{ id: params.firstSectionId, startBeat: 0, type: null, name: '' }],
  };
}

export function sectionIndex(song: Song, id: SectionId): number {
  return song.sections.findIndex((s) => s.id === id);
}

export function getSection(song: Song, id: SectionId): Section | undefined {
  return song.sections.find((s) => s.id === id);
}

export function sectionEndBeat(song: Song, index: number): number {
  return song.sections[index + 1]?.startBeat ?? song.endBeat;
}

export function sectionRange(song: Song, id: SectionId): { startBeat: number; endBeat: number } | undefined {
  const i = sectionIndex(song, id);
  if (i < 0) return undefined;
  return { startBeat: song.sections[i]!.startBeat, endBeat: sectionEndBeat(song, i) };
}

/** Index of the Section containing `beat`, or -1 outside the Song. */
export function sectionIndexAt(song: Song, beat: number): number {
  if (beat < song.startBeat || beat >= song.endBeat) return -1;
  let found = 0;
  song.sections.forEach((s, i) => {
    if (s.startBeat <= beat) found = i;
  });
  return found;
}

interface SplitResult {
  song: Song;
  /** The split Section keeps its id as the left half. */
  leftId: SectionId;
  rightId: SectionId;
}

/** Places a Cut Marker at `beat`, splitting the Section that contains it. Returns null if the cut is not possible. */
export function addCut(song: Song, beat: number, newSectionId: SectionId): SplitResult | null {
  const b = Math.round(beat);
  const i = sectionIndexAt(song, b);
  if (i < 0) return null;
  const target = song.sections[i]!;
  if (b - target.startBeat < MIN_SECTION_BEATS || sectionEndBeat(song, i) - b < MIN_SECTION_BEATS) return null;

  const right: Section = { id: newSectionId, startBeat: b, type: target.type, name: target.name };
  const sections = [...song.sections.slice(0, i + 1), right, ...song.sections.slice(i + 1)];
  return { song: { ...song, sections }, leftId: target.id, rightId: newSectionId };
}

/**
 * Moves the Cut Marker at the start of `sectionId`. The position is clamped so
 * neither neighbour shrinks below MIN_SECTION_BEATS. Section ids stay the same.
 */
export function moveCut(song: Song, sectionId: SectionId, beat: number): Song {
  const i = sectionIndex(song, sectionId);
  if (i <= 0) return song;
  const min = song.sections[i - 1]!.startBeat + MIN_SECTION_BEATS;
  const max = sectionEndBeat(song, i) - MIN_SECTION_BEATS;
  const clamped = Math.min(max, Math.max(min, Math.round(beat)));
  if (clamped === song.sections[i]!.startBeat) return song;
  const sections = song.sections.map((s, j) => (j === i ? { ...s, startBeat: clamped } : s));
  return { ...song, sections };
}

interface MergeResult {
  song: Song;
  /** The earlier Section survives and covers both ranges. */
  keptId: SectionId;
  removedId: SectionId;
}

/** Removes the Cut Marker at the start of `sectionId`, merging that Section into the previous one. */
export function removeCut(song: Song, sectionId: SectionId): MergeResult | null {
  const i = sectionIndex(song, sectionId);
  if (i <= 0) return null;
  const kept = song.sections[i - 1]!;
  const sections = song.sections.filter((_, j) => j !== i);
  return { song: { ...song, sections }, keptId: kept.id, removedId: sectionId };
}

export function renameSection(song: Song, sectionId: SectionId, name: string): Song {
  const trimmed = name.trim();
  return updateSection(song, sectionId, (s) => ({ ...s, name: trimmed || defaultSectionName(s.type) }));
}

/** Changes the Section Type (null unmarks it). A name that still matches the old type's default follows the new type. */
export function setSectionType(song: Song, sectionId: SectionId, type: SectionType | null): Song {
  return updateSection(song, sectionId, (s) => ({
    ...s,
    type,
    name: s.name === defaultSectionName(s.type) || type === null ? defaultSectionName(type) : s.name,
  }));
}

/**
 * Replaces the Tempo Map. Cut Markers keep their audio positions: each one is
 * converted to seconds with the old map, then back to the nearest whole beat
 * with the new one. A Section that would become too short is merged into the
 * previous one and reported in `merges`, so the Arrangement can be repaired.
 */
export function setSongTempo(song: Song, tempo: TempoMap): { song: Song; merges: Array<{ keptId: SectionId; removedId: SectionId }> } {
  // Without a recording there is no audio to stay with: Sections keep their bars.
  if (!hasAudio(song)) return { song: { ...song, tempo: { ...tempo, originSec: 0 }, durationSec: beatToSec(tempo, song.endBeat) }, merges: [] };
  // Song boundaries keep their audio position too. Untrimmed ones follow the recording's ends.
  const oldAudio = songBounds(song.tempo, song.durationSec);
  const audio = songBounds(tempo, song.durationSec);
  const remap = (beat: number) => Math.round(secToBeat(tempo, beatToSec(song.tempo, beat)));
  const startBeat = song.startBeat <= oldAudio.startBeat ? audio.startBeat : Math.max(audio.startBeat, remap(song.startBeat));
  const endBeat = song.endBeat >= oldAudio.endBeat ? audio.endBeat : Math.min(audio.endBeat, Math.max(startBeat + MIN_SECTION_BEATS, remap(song.endBeat)));
  const remapped: Section[] = [];
  const merges: Array<{ keptId: SectionId; removedId: SectionId }> = [];
  for (const [i, s] of song.sections.entries()) {
    const beat = i === 0 ? startBeat : remap(s.startBeat);
    const prev = remapped[remapped.length - 1];
    if (prev && (beat - prev.startBeat < MIN_SECTION_BEATS || endBeat - beat < MIN_SECTION_BEATS)) {
      merges.push({ keptId: prev.id, removedId: s.id });
      continue;
    }
    remapped.push({ ...s, startBeat: beat });
  }
  // Drone regions keep their audio positions too.
  const droneRegions =
    song.droneRegions === undefined
      ? undefined
      : clampDroneRegions(
          song.droneRegions.map((r) => ({ ...r, startBeat: remap(r.startBeat), endBeat: remap(r.endBeat) })),
          startBeat,
          endBeat,
        );
  return { song: { ...song, tempo, startBeat, endBeat, sections: remapped, ...(droneRegions ? { droneRegions } : {}) }, merges };
}

/** The whole-beat range Song boundaries must stay inside: the recording, or bar 1 to MAX_SONG_BEATS without one. */
function audioBounds(song: Song): { startBeat: number; endBeat: number } {
  return hasAudio(song) ? songBounds(song.tempo, song.durationSec) : { startBeat: 0, endBeat: MAX_SONG_BEATS };
}

/**
 * Moves the Song start or end boundary to a whole beat inside the recording.
 * Sections left outside are dropped and reported, so the Arrangement can drop
 * their items. The first Section stretches or shrinks to the new start.
 */
export function trimSong(song: Song, edge: 'start' | 'end', beat: number): { song: Song; removed: SectionId[] } | null {
  const audio = audioBounds(song);
  const b = Math.round(beat);
  if (edge === 'start') {
    const start = Math.max(audio.startBeat, Math.min(b, song.endBeat - MIN_SECTION_BEATS));
    if (start === song.startBeat) return null;
    const keepFrom = Math.max(0, sectionIndexAtOrBefore(song, start));
    const removed = song.sections.slice(0, keepFrom).map((s) => s.id);
    const sections = song.sections.slice(keepFrom).map((s, i) => (i === 0 ? { ...s, startBeat: start } : s));
    const droneRegions = song.droneRegions === undefined ? undefined : refitDroneRegions(song.droneRegions, song, start, song.endBeat);
    return { song: { ...song, startBeat: start, sections, ...(droneRegions !== undefined ? { droneRegions } : {}) }, removed };
  }
  const end = Math.min(audio.endBeat, Math.max(b, song.startBeat + MIN_SECTION_BEATS));
  if (end === song.endBeat) return null;
  const sections = song.sections.filter((s, i) => i === 0 || end - s.startBeat >= MIN_SECTION_BEATS);
  const removed = song.sections.filter((s) => !sections.includes(s)).map((s) => s.id);
  const durationSec = hasAudio(song) ? song.durationSec : beatToSec(song.tempo, end);
  const droneRegions = song.droneRegions === undefined ? undefined : refitDroneRegions(song.droneRegions, song, song.startBeat, end);
  return { song: { ...song, endBeat: end, durationSec, sections, ...(droneRegions !== undefined ? { droneRegions } : {}) }, removed };
}

/**
 * Splits a Song in two at a Cut Marker: the Sections from `atBeat` on become a
 * new Song over the same recording. Returns null unless a Section starts there.
 */
export function splitSong(song: Song, atBeat: number, newSongId: string, title: string): { left: Song; right: Song } | null {
  const i = song.sections.findIndex((s) => s.startBeat === atBeat);
  if (i <= 0) return null;
  // Source beats stay absolute; a region crossing the split is cut at it.
  const leftDrones = song.droneRegions === undefined ? undefined : cutDroneRegions(song.droneRegions, song.startBeat, atBeat);
  const rightDrones = song.droneRegions === undefined ? undefined : cutDroneRegions(song.droneRegions, atBeat, song.endBeat);
  return {
    left: { ...song, endBeat: atBeat, sections: song.sections.slice(0, i), ...(leftDrones !== undefined ? { droneRegions: leftDrones } : {}) },
    right: { ...song, id: newSongId, title, startBeat: atBeat, sections: song.sections.slice(i), ...(rightDrones !== undefined ? { droneRegions: rightDrones } : {}) },
  };
}

/**
 * Moves the end of a Section in a Song without a recording, pushing (or
 * pulling) every later Section, tempo change, and the Song end by the same
 * amount, the way resizing a Logic arrangement marker moves the ones after it.
 * Later Sections keep their length and tempo. Returns the Song unchanged if it
 * has a recording.
 */
export function rippleSectionEnd(song: Song, sectionId: SectionId, beat: number): Song {
  const i = sectionIndex(song, sectionId);
  if (i < 0 || hasAudio(song)) return song;
  const start = song.sections[i]!.startBeat;
  const oldEnd = sectionEndBeat(song, i);
  const end = Math.min(Math.max(start + MIN_SECTION_BEATS, Math.round(beat)), oldEnd + MAX_SONG_BEATS - song.endBeat);
  const delta = end - oldEnd;
  if (delta === 0) return song;
  // Pin the tempo in effect after the edge, drop changes inside a removed stretch, then shift the rest.
  const atEdge: TempoSegment = { ...segmentAt(song.tempo, oldEnd), startBeat: oldEnd };
  const shifted = [...song.tempo.segments.filter((s) => s.startBeat !== oldEnd), atEdge]
    .filter((s) => s.startBeat < Math.min(end, oldEnd) || s.startBeat >= oldEnd || s === song.tempo.segments[0])
    .map((s) => (s.startBeat >= oldEnd ? { ...s, startBeat: s.startBeat + delta } : s))
    .sort((a, b) => a.startBeat - b.startBeat);
  const segments = shifted.filter((s, k) => {
    const prev = shifted[k - 1];
    return !prev || prev.bpm !== s.bpm || !sameMeter(prev, s);
  });
  const tempo = { ...song.tempo, segments };
  const endBeat = song.endBeat + delta;
  const sections = song.sections.map((s, j) => (j > i ? { ...s, startBeat: s.startBeat + delta } : s));
  const drones = song.droneRegions && { droneRegions: rippleDroneRegions(song.droneRegions, oldEnd, delta) };
  return { ...song, tempo, endBeat, durationSec: beatToSec(tempo, endBeat), sections, ...drones };
}

/**
 * Inserts a copy of a Section of a Song without a recording at source beat
 * `at` (a Section boundary; right after the original by default): a new
 * Section with the same type, name, length, and tempo, sharing nothing with
 * the original. Sections, tempo changes, and the Song end after `at` move
 * later. The Drone is not tied to Sections: by default it gets bars inserted
 * at `at` (the region playing there stretches over the copy, and later regions
 * move later); `copyDrone` copies the original's Drone right after it instead,
 * so the Song sounds as it did when shared Sections are unlinked. Null for a
 * Song with a recording, an `at` that is not a boundary, or a Song that would
 * get too long.
 */
export function insertSectionCopy(song: Song, sectionId: SectionId, newSectionId: SectionId, options: { at?: number; copyDrone?: boolean } = {}): Song | null {
  const i = sectionIndex(song, sectionId);
  if (i < 0 || hasAudio(song)) return null;
  const section = song.sections[i]!;
  const start = section.startBeat;
  const end = sectionEndBeat(song, i);
  const at = options.at ?? end;
  const length = end - start;
  const boundary = at === song.endBeat || song.sections.some((s) => s.startBeat === at);
  if (!boundary || song.endBeat + length > MAX_SONG_BEATS) return null;
  const segs = song.tempo.segments;
  // The copy plays the original's tempo changes; the tempo after it carries on as before.
  const copied = [{ ...segmentAt(song.tempo, start), startBeat: at }, ...segs.filter((s) => s.startBeat > start && s.startBeat < end).map((s) => ({ ...s, startBeat: s.startBeat - start + at }))];
  const after = [{ ...segmentAt(song.tempo, at), startBeat: at + length }, ...segs.filter((s) => s.startBeat > at).map((s) => ({ ...s, startBeat: s.startBeat + length }))];
  const all = [...segs.filter((s) => s.startBeat < at), ...copied, ...after];
  const segments = all.filter((s, k) => {
    const prev = all[k - 1];
    return !prev || prev.bpm !== s.bpm || !sameMeter(prev, s);
  });
  const tempo = { ...song.tempo, segments };
  const sections = [
    ...song.sections.filter((s) => s.startBeat < at),
    { ...section, id: newSectionId, startBeat: at },
    ...song.sections.filter((s) => s.startBeat >= at).map((s) => ({ ...s, startBeat: s.startBeat + length })),
  ];
  let n = 0;
  const droneRegions =
    song.droneRegions &&
    (options.copyDrone && at === end
      ? copyDroneStretch(song.droneRegions, start, end, () => `${newSectionId}.d${n++}`)
      : rippleDroneRegions(song.droneRegions, at, length, at === song.startBeat));
  const drones = droneRegions && { droneRegions };
  const endBeat = song.endBeat + length;
  return { ...song, tempo, sections, endBeat, durationSec: beatToSec(tempo, endBeat), ...drones };
}

/**
 * Adds `bars` bars after the end of a Song without a recording, as a new
 * unmarked Section, so the Sections before keep their length. Returns the Song
 * unchanged if it has a recording or is already as long as it can be.
 */
export function appendUnmarked(song: Song, bars: number, newSectionId: SectionId): Song {
  const end = Math.min(MAX_SONG_BEATS, beatAfterBars(song.tempo, song.endBeat, Math.round(bars)));
  if (hasAudio(song) || end - song.endBeat < MIN_SECTION_BEATS) return song;
  const sections = [...song.sections, { id: newSectionId, startBeat: song.endBeat, type: null, name: '' }];
  return { ...song, endBeat: end, durationSec: beatToSec(song.tempo, end), sections };
}

function sectionIndexAtOrBefore(song: Song, beat: number): number {
  let found = -1;
  song.sections.forEach((s, i) => {
    if (s.startBeat <= beat) found = i;
  });
  return found;
}

function updateSection(song: Song, sectionId: SectionId, fn: (s: Section) => Section): Song {
  if (sectionIndex(song, sectionId) < 0) return song;
  return { ...song, sections: song.sections.map((s) => (s.id === sectionId ? fn(s) : s)) };
}
