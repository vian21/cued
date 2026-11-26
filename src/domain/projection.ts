/**
 * Arrangement projection: the only place where repeats are expanded and Section
 * Extensions are placed. Views, preview playback, guide scheduling, and every
 * exporter read this output. None of them recompute it.
 *
 * The output timeline has its own Tempo Map, built from the source bars each
 * placement plays. Its bar lines follow the music. When a Section begins or
 * ends partway through a bar (a pickup), the leftover becomes a short bar (for
 * example 1/4). Two short bars in a row are joined back into one full bar when
 * together they make one.
 */
import { type Arrangement, type CountInBars, type ItemId, effectiveCountIn } from './arrangement';
import { type SectionId, type Song, sectionRange } from './song';
import { type TempoMap, type TempoSegment, barLines, segmentAt } from './tempo';

export type PlacementKind = 'pre-roll' | 'audio' | 'extension';

export interface Placement {
  kind: PlacementKind;
  itemId: ItemId | null;
  sectionId: SectionId | null;
  /** Which repeat of the item this is, starting at 0. */
  repeatIndex: number;
  outStartBeat: number;
  lengthBeats: number;
  /** Source beat where the audio starts. null when the placement is silent. */
  sourceStartBeat: number | null;
}

export interface CountIn {
  itemId: ItemId;
  sectionId: SectionId;
  bars: CountInBars;
  outStartBeat: number;
  /** The Count-In ends where the item starts. */
  lengthBeats: number;
}

export interface Projection {
  placements: Placement[];
  countIns: CountIn[];
  /** Output Tempo Map. Beat 0 is the start of the output, at 0 seconds. */
  tempo: TempoMap;
  totalBeats: number;
}

interface OutBar {
  length: number;
  nominal: number;
  bpm: number;
}

export function projectArrangement(song: Song, arrangement: Arrangement): Projection {
  const placements: Placement[] = [];
  const bars: OutBar[] = [];
  let cursor = 0;

  const resolved = arrangement.items.flatMap((item) => {
    const range = sectionRange(song, item.sectionId);
    return range ? [{ item, range }] : [];
  });

  const first = resolved[0];
  if (first) {
    const preRollBars = effectiveCountIn(arrangement, first.item);
    if (preRollBars > 0) {
      const seg = segmentAt(song.tempo, first.range.startBeat);
      const length = preRollBars * seg.beatsPerBar;
      placements.push(silent('pre-roll', null, null, 0, cursor, length));
      for (let i = 0; i < preRollBars; i++) bars.push({ length: seg.beatsPerBar, nominal: seg.beatsPerBar, bpm: seg.bpm });
      cursor += length;
    }
  }

  for (const { item, range } of resolved) {
    const length = range.endBeat - range.startBeat;
    for (let r = 0; r < item.repeats; r++) {
      placements.push({
        kind: 'audio',
        itemId: item.id,
        sectionId: item.sectionId,
        repeatIndex: r,
        outStartBeat: cursor,
        lengthBeats: length,
        sourceStartBeat: range.startBeat,
      });
      bars.push(...sourceBars(song.tempo, range.startBeat, range.endBeat));
      cursor += length;
    }
    if (item.extensionBars > 0) {
      const seg = segmentAt(song.tempo, range.endBeat - 1);
      const extLength = item.extensionBars * seg.beatsPerBar;
      placements.push(silent('extension', item.id, item.sectionId, item.repeats - 1, cursor, extLength));
      for (let i = 0; i < item.extensionBars; i++) bars.push({ length: seg.beatsPerBar, nominal: seg.beatsPerBar, bpm: seg.bpm });
      cursor += extLength;
    }
  }

  const tempo = buildTempo(joinShortBars(bars), song.tempo);
  const countIns = resolved.flatMap(({ item }): CountIn[] => {
    const barsIn = effectiveCountIn(arrangement, item);
    const start = placements.find((p) => p.itemId === item.id && p.kind === 'audio')?.outStartBeat;
    if (barsIn === 0 || start === undefined) return [];
    const lines = barLines(tempo, 0, start).filter((b) => b < start);
    const countStart = lines[Math.max(0, lines.length - barsIn)] ?? 0;
    return [{ itemId: item.id, sectionId: item.sectionId, bars: barsIn, outStartBeat: countStart, lengthBeats: start - countStart }];
  });

  return { placements, countIns, tempo, totalBeats: cursor };
}

function silent(
  kind: PlacementKind,
  itemId: ItemId | null,
  sectionId: SectionId | null,
  repeatIndex: number,
  outStartBeat: number,
  lengthBeats: number,
): Placement {
  return { kind, itemId, sectionId, repeatIndex, outStartBeat, lengthBeats, sourceStartBeat: null };
}

/** The source bars covered by [start, end). The first and last may be short. */
function sourceBars(tempo: TempoMap, start: number, end: number): OutBar[] {
  const cuts = [start, ...barLines(tempo, start, end).filter((b) => b > start && b < end), end];
  const bars: OutBar[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]!;
    const seg = segmentAt(tempo, a);
    bars.push({ length: cuts[i + 1]! - a, nominal: seg.beatsPerBar, bpm: seg.bpm });
  }
  return bars;
}

function joinShortBars(bars: OutBar[]): OutBar[] {
  const out: OutBar[] = [];
  for (const bar of bars) {
    const prev = out[out.length - 1];
    if (prev && prev.length < prev.nominal && bar.length < bar.nominal && prev.bpm === bar.bpm && prev.length + bar.length === prev.nominal) {
      out[out.length - 1] = { ...prev, length: prev.nominal };
      continue;
    }
    out.push(bar);
  }
  return out;
}

function buildTempo(bars: OutBar[], fallback: TempoMap): TempoMap {
  const segments: TempoSegment[] = [];
  let beat = 0;
  for (const bar of bars) {
    const prev = segments[segments.length - 1];
    if (!prev || prev.bpm !== bar.bpm || prev.beatsPerBar !== bar.length) {
      segments.push({ startBeat: beat, bpm: bar.bpm, beatsPerBar: bar.length });
    }
    beat += bar.length;
  }
  if (segments.length === 0) {
    const seg = fallback.segments[0]!;
    segments.push({ startBeat: 0, bpm: seg.bpm, beatsPerBar: seg.beatsPerBar });
  }
  return { originSec: 0, segments };
}
