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
import { type SectionType, sectionTypeLabel } from './sectionTypes';
import { type TempoMap, beatToSec, secToBeat } from './tempo';

export type SectionId = string;

export interface Section {
  id: SectionId;
  startBeat: number;
  type: SectionType;
  name: string;
}

export interface Song {
  id: string;
  title: string;
  /** Length of the source audio in seconds. */
  durationSec: number;
  tempo: TempoMap;
  /** Fixed Song start boundary (whole beat, may be negative when audio starts before bar 1). */
  startBeat: number;
  /** Fixed Song end boundary (whole beat). */
  endBeat: number;
  sections: readonly Section[];
}

export const MIN_SECTION_BEATS = 1;

export function songBounds(tempo: TempoMap, durationSec: number): { startBeat: number; endBeat: number } {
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
}): Song {
  const { startBeat, endBeat } = songBounds(params.tempo, params.durationSec);
  return {
    id: params.id,
    title: params.title,
    durationSec: params.durationSec,
    tempo: params.tempo,
    startBeat,
    endBeat,
    sections: [{ id: params.firstSectionId, startBeat, type: 'intro', name: sectionTypeLabel('intro') }],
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

export interface SplitResult {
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

export interface MergeResult {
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
  return updateSection(song, sectionId, (s) => ({ ...s, name: trimmed || sectionTypeLabel(s.type) }));
}

/** Changes the Section Type. A name that still matches the old type's default follows the new type. */
export function setSectionType(song: Song, sectionId: SectionId, type: SectionType): Song {
  return updateSection(song, sectionId, (s) => ({
    ...s,
    type,
    name: s.name === sectionTypeLabel(s.type) ? sectionTypeLabel(type) : s.name,
  }));
}

/**
 * Replaces the Tempo Map. Cut Markers keep their audio positions: each one is
 * converted to seconds with the old map, then back to the nearest whole beat
 * with the new one. A Section that would become too short is merged into the
 * previous one and reported in `merges`, so the Arrangement can be repaired.
 */
export function setSongTempo(song: Song, tempo: TempoMap): { song: Song; merges: Array<{ keptId: SectionId; removedId: SectionId }> } {
  const { startBeat, endBeat } = songBounds(tempo, song.durationSec);
  const remapped: Section[] = [];
  const merges: Array<{ keptId: SectionId; removedId: SectionId }> = [];
  for (const [i, s] of song.sections.entries()) {
    const beat = i === 0 ? startBeat : Math.round(secToBeat(tempo, beatToSec(song.tempo, s.startBeat)));
    const prev = remapped[remapped.length - 1];
    if (prev && (beat - prev.startBeat < MIN_SECTION_BEATS || endBeat - beat < MIN_SECTION_BEATS)) {
      merges.push({ keptId: prev.id, removedId: s.id });
      continue;
    }
    remapped.push({ ...s, startBeat: beat });
  }
  return { song: { ...song, tempo, startBeat, endBeat, sections: remapped }, merges };
}

function updateSection(song: Song, sectionId: SectionId, fn: (s: Section) => Section): Song {
  if (sectionIndex(song, sectionId) < 0) return song;
  return { ...song, sections: song.sections.map((s) => (s.id === sectionId ? fn(s) : s)) };
}
