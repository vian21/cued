/**
 * Set projection: every Song's Arrangement projection laid end to end on one
 * output timeline, with each Song's Gap before it. Like projection.ts, this is
 * the only place the Set timeline is computed; views, playback, guides, and
 * exporters all read it.
 *
 * The output Tempo Map joins the Songs' output maps. A Gap in bars runs at the
 * previous Song's last tempo; a Gap in seconds is one bar long, with the tempo
 * that makes that bar last exactly the Gap.
 */
import { type CountIn, type Placement, type ProjectedCue, type Projection, projectArrangement } from './projection';
import { type SetDoc, setTempoMap } from './set';
import { type TempoMap, type TempoSegment, beatUnitOf, segmentAt } from './tempo';

export interface SongSpan {
  songId: string;
  /** Output beat where the Gap before this Song starts; equals `startBeat` when there is none. */
  gapStartBeat: number;
  /** Output beat where the Song's pre-roll starts. */
  startBeat: number;
  endBeat: number;
  /** The Song's own projection, in beats from `startBeat`. */
  local: Projection;
}

export type SetPlacement = Placement & { songId: string };
export type SetCountIn = CountIn & { songId: string };
export type SetCue = ProjectedCue & { songId: string };

export interface SetProjection {
  songs: SongSpan[];
  placements: SetPlacement[];
  countIns: SetCountIn[];
  cues: SetCue[];
  /** Output Tempo Map. Beat 0 is the start of the Set, at 0 seconds. */
  tempo: TempoMap;
  totalBeats: number;
}

export function projectSet(set: SetDoc): SetProjection {
  const songs: SongSpan[] = [];
  const placements: SetPlacement[] = [];
  const countIns: SetCountIn[] = [];
  const cues: SetCue[] = [];
  const segments: TempoSegment[] = [];
  let cursor = 0;
  let lastSeg: TempoSegment | null = null;

  const push = (seg: TempoSegment) => {
    const prev = segments[segments.length - 1];
    if (prev && prev.bpm === seg.bpm && prev.beatsPerBar === seg.beatsPerBar && beatUnitOf(prev) === beatUnitOf(seg)) return;
    segments.push(seg);
  };

  for (const entry of set.order) {
    const doc = set.songs[entry.songId];
    if (!doc) continue;
    const local = projectArrangement(doc.song, doc.arrangement);
    if (local.totalBeats <= 0) continue;

    const gapStartBeat = cursor;
    const gap = entry.gapBefore;
    if (lastSeg && gap.value > 0) {
      const { beatsPerBar } = lastSeg;
      if (gap.unit === 'bars') {
        push({ ...lastSeg, startBeat: cursor });
        cursor += gap.value * beatsPerBar;
      } else {
        push({ ...lastSeg, startBeat: cursor, bpm: (beatsPerBar * 60) / gap.value });
        cursor += beatsPerBar;
      }
    }

    const offset = cursor;
    for (const seg of local.tempo.segments) push({ ...seg, startBeat: seg.startBeat + offset });
    const songId = doc.song.id;
    for (const p of local.placements) placements.push({ ...p, songId, outStartBeat: p.outStartBeat + offset });
    for (const c of local.countIns) countIns.push({ ...c, songId, outStartBeat: c.outStartBeat + offset });
    for (const c of local.cues) cues.push({ ...c, songId, outBeat: c.outBeat + offset });
    songs.push({ songId, gapStartBeat, startBeat: offset, endBeat: offset + local.totalBeats, local });

    cursor += local.totalBeats;
    lastSeg = segmentAt(doc.song.tempo, doc.song.endBeat - 1);
  }

  return {
    songs,
    placements,
    countIns,
    cues,
    tempo: { originSec: 0, segments: segments.length ? segments : setTempoMap(set.tempo).segments },
    totalBeats: cursor,
  };
}

/** The Song at an output beat: the one whose Gap or body holds it, or the last one past the end. */
export function songAt(sp: SetProjection, outBeat: number): SongSpan | null {
  return sp.songs.find((s) => outBeat >= s.gapStartBeat && outBeat < s.endBeat) ?? (outBeat >= sp.totalBeats ? (sp.songs[sp.songs.length - 1] ?? null) : null);
}

export function songSpan(sp: SetProjection, songId: string): SongSpan | null {
  return sp.songs.find((s) => s.songId === songId) ?? null;
}

/** The placement playing at an output beat, if any. */
export function placementAt(sp: SetProjection, outBeat: number): SetPlacement | undefined {
  return sp.placements.find((p) => outBeat >= p.outStartBeat && outBeat < p.outStartBeat + p.lengthBeats);
}

/** The item at an output beat and the beat offset inside it, for placing cues. Past the end, the last item. */
export function itemAt(sp: SetProjection, outBeat: number): { songId: string; itemId: string; atBeat: number } | null {
  const p = placementAt(sp, outBeat) ?? (outBeat >= sp.totalBeats ? sp.placements[sp.placements.length - 1] : undefined);
  if (!p?.itemId) return null;
  const first = sp.placements.find((q) => q.itemId === p.itemId)!;
  return { songId: p.songId, itemId: p.itemId, atBeat: outBeat - first.outStartBeat };
}

/** Output span [start, end) of an item, across its repeats and extension. */
export function itemSpan(sp: SetProjection, itemId: string): { startBeat: number; endBeat: number } | null {
  const own = sp.placements.filter((p) => p.itemId === itemId);
  if (own.length === 0) return null;
  return { startBeat: own[0]!.outStartBeat, endBeat: own.reduce((e, p) => Math.max(e, p.outStartBeat + p.lengthBeats), 0) };
}

/** The recording beat heard at an output beat, or null in a pre-roll, extension, Gap, or past the end. */
export function sourceAt(sp: SetProjection, outBeat: number): { songId: string; sourceBeat: number } | null {
  const p = placementAt(sp, outBeat);
  if (p?.sourceStartBeat == null) return null;
  return { songId: p.songId, sourceBeat: p.sourceStartBeat + (outBeat - p.outStartBeat) };
}

/**
 * Like sourceAt, but silent spans resolve to the nearest audio of the same Song:
 * a pre-roll or Gap to the Song's first audio, an extension to the audio before
 * it. Used to place tempo and meter edits made over silence.
 */
export function sourceNear(sp: SetProjection, outBeat: number): { songId: string; sourceBeat: number } | null {
  const direct = sourceAt(sp, outBeat);
  if (direct) return direct;
  const span = songAt(sp, outBeat);
  if (!span) return null;
  const audio = sp.placements.filter((p) => p.songId === span.songId && p.sourceStartBeat !== null);
  const before = [...audio].reverse().find((p) => p.outStartBeat < outBeat);
  if (before && outBeat >= span.startBeat) return { songId: span.songId, sourceBeat: before.sourceStartBeat! + before.lengthBeats - 1 };
  const first = audio[0];
  return first ? { songId: span.songId, sourceBeat: first.sourceStartBeat! } : null;
}
