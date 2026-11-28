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
import { type Arrangement, type CountInBars, type CueKind, type ItemId, cueKind, effectiveCountIn } from './arrangement';
import { type SectionId, type Song, getSection, sectionRange } from './song';
import { type Accent, accentsOf } from './meter';
import { type TempoMap, type TempoSegment, barLines, barStartAtOrBefore, beatUnitOf, segmentAt } from './tempo';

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

export interface ProjectedCue {
  id: string;
  itemId: ItemId;
  cue: string;
  kind: CueKind;
  outBeat: number;
}

export interface Projection {
  placements: Placement[];
  countIns: CountIn[];
  cues: ProjectedCue[];
  /** Output Tempo Map. Beat 0 is the start of the output, at 0 seconds. */
  tempo: TempoMap;
  totalBeats: number;
}

interface OutBar {
  length: number;
  nominal: number;
  bpm: number;
  unit: number;
  /** Set only when the source meter has its own grouping or accents, so plain meters project as before. */
  grouping?: readonly number[];
  accents?: readonly Accent[];
  /** The source meter's grouping, kept on a partial bar so it comes back when the bar rejoins. */
  sourceGrouping?: readonly number[];
}

/** An output bar playing `length` beats of a source bar from beat `from` of it. */
function outBar(seg: TempoSegment, length = seg.beatsPerBar, from = 0): OutBar {
  const bar: OutBar = { length, nominal: seg.beatsPerBar, bpm: seg.bpm, unit: beatUnitOf(seg) };
  if (!seg.grouping && !seg.accents) return bar;
  const whole = from === 0 && length === seg.beatsPerBar;
  return {
    ...bar,
    ...(seg.grouping ? (whole ? { grouping: seg.grouping } : { sourceGrouping: seg.grouping }) : {}),
    accents: accentsOf(seg).slice(from, from + length),
  };
}

const sameList = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function projectArrangement(song: Song, arrangement: Arrangement): Projection {
  const placements: Placement[] = [];
  const bars: OutBar[] = [];
  let cursor = 0;

  const resolved = arrangement.items.flatMap((item) => {
    const range = sectionRange(song, item.sectionId);
    return range ? [{ item, range, marked: getSection(song, item.sectionId)?.type != null }] : [];
  });
  // Unmarked Sections have nothing to announce, so they get no Count-In (and need no pre-roll).
  const countInOf = (r: (typeof resolved)[number]) => (r.marked ? effectiveCountIn(arrangement, r.item) : 0);

  // Pre-roll gives the first item room for its Count-In. If the first Section
  // starts with a pickup, the pickup plays inside the last pre-roll bar, so
  // the Section's first downbeat lands on a bar line, as in a DAW.
  const first = resolved[0];
  if (first) {
    const preRollBars = countInOf(first);
    const seg = segmentAt(song.tempo, first.range.startBeat);
    const pickup = pickupBeats(song.tempo, first.range.startBeat);
    let length = preRollBars * seg.beatsPerBar - pickup;
    if (length < 0) length += seg.beatsPerBar;
    if (length > 0) {
      placements.push(silent('pre-roll', null, null, 0, cursor, length));
      for (let i = 0; i < Math.floor(length / seg.beatsPerBar); i++) bars.push(outBar(seg));
      if (length % seg.beatsPerBar) bars.push(outBar(seg, length % seg.beatsPerBar));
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
      for (let i = 0; i < item.extensionBars; i++) bars.push(outBar(seg));
      cursor += extLength;
    }
  }

  // Cues sit at a beat inside their item (across repeats and extension), clamped to the item.
  const cues: ProjectedCue[] = [];
  for (const { item } of resolved) {
    const own = placements.filter((p) => p.itemId === item.id);
    const start = own[0]?.outStartBeat;
    if (start === undefined) continue;
    const end = own.reduce((e, p) => Math.max(e, p.outStartBeat + p.lengthBeats), start);
    const at = (beat: number) => Math.min(end - 1, Math.max(start, start + beat));
    for (const c of item.cues) cues.push({ id: c.id, itemId: item.id, cue: c.cue, kind: cueKind(c), outBeat: at(c.atBeat) });
  }

  const tempo = buildTempo(joinShortBars(bars), song.tempo);
  const countIns = resolved.flatMap((r): CountIn[] => {
    const { item } = r;
    const barsIn = countInOf(r);
    const start = placements.find((p) => p.itemId === item.id && p.kind === 'audio')?.outStartBeat;
    if (barsIn === 0 || start === undefined) return [];
    // Count to the item's first downbeat, so a pickup is counted through.
    const downbeat = barLines(tempo, start, start + 64).find((b) => b >= start) ?? start;
    const lines = barLines(tempo, 0, downbeat).filter((b) => b < downbeat);
    const countStart = lines[Math.max(0, lines.length - barsIn)] ?? 0;
    return [{ itemId: item.id, sectionId: item.sectionId, bars: barsIn, outStartBeat: countStart, lengthBeats: downbeat - countStart }];
  });

  return { placements, countIns, cues, tempo, totalBeats: cursor };
}

/** The placement playing at output beat `outBeat`, if any. */
export function placementAt(projection: Projection, outBeat: number): Placement | undefined {
  return projection.placements.find((p) => outBeat >= p.outStartBeat && outBeat < p.outStartBeat + p.lengthBeats);
}

/** The source beat heard at `outBeat`, or null during pre-roll, extensions, or after the end. */
export function sourceBeatAt(projection: Projection, outBeat: number): number | null {
  const p = placementAt(projection, outBeat);
  return p?.sourceStartBeat == null ? null : p.sourceStartBeat + (outBeat - p.outStartBeat);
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

/** Beats from `beat` to the next bar line; 0 when `beat` is on a bar line. */
function pickupBeats(tempo: TempoMap, beat: number): number {
  const next = barLines(tempo, beat, beat + 64).find((b) => b >= beat);
  return next === undefined ? 0 : next - beat;
}

/** The source bars covered by [start, end). The first and last may be short. */
function sourceBars(tempo: TempoMap, start: number, end: number): OutBar[] {
  const cuts = [start, ...barLines(tempo, start, end).filter((b) => b > start && b < end), end];
  const bars: OutBar[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]!;
    const seg = segmentAt(tempo, a);
    bars.push(outBar(seg, cuts[i + 1]! - a, a - barStartAtOrBefore(tempo, a)));
  }
  return bars;
}

function joinShortBars(bars: OutBar[]): OutBar[] {
  const out: OutBar[] = [];
  for (const bar of bars) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.length < prev.nominal &&
      bar.length < bar.nominal &&
      prev.bpm === bar.bpm &&
      prev.unit === bar.unit &&
      prev.length + bar.length === prev.nominal &&
      !!prev.accents === !!bar.accents
    ) {
      const { sourceGrouping, ...joined } = prev;
      out[out.length - 1] = {
        ...joined,
        length: prev.nominal,
        ...(prev.accents && bar.accents ? { accents: [...prev.accents, ...bar.accents] } : {}),
        ...(sourceGrouping && sameList(sourceGrouping, bar.sourceGrouping) ? { grouping: sourceGrouping } : {}),
      };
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
    if (
      !prev ||
      prev.bpm !== bar.bpm ||
      prev.beatsPerBar !== bar.length ||
      beatUnitOf(prev) !== bar.unit ||
      !sameList(prev.grouping, bar.grouping) ||
      !sameList(prev.accents, bar.accents)
    ) {
      segments.push({
        ...(bar.unit === 4 ? { startBeat: beat, bpm: bar.bpm, beatsPerBar: bar.length } : { startBeat: beat, bpm: bar.bpm, beatsPerBar: bar.length, beatUnit: bar.unit }),
        ...(bar.grouping ? { grouping: bar.grouping } : {}),
        ...(bar.accents ? { accents: bar.accents } : {}),
      });
    }
    beat += bar.length;
  }
  if (segments.length === 0) {
    segments.push({ ...fallback.segments[0]!, startBeat: 0 });
  }
  return { originSec: 0, segments };
}
