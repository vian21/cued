/**
 * Tempo Map: maps musical beats to seconds and back.
 *
 * Beats use one quarter-note-style counting unit per beat. Beat 0 is the first
 * downbeat of bar 1. Every segment starts on a bar line, so the bar grid is just
 * `segment.startBeat + k * segment.beatsPerBar`.
 */

export interface TempoSegment {
  /** Beat where this segment starts. Always a bar line. The first segment starts at 0. */
  startBeat: number;
  bpm: number;
  beatsPerBar: number;
}

export interface TempoMap {
  /** Audio time (seconds) of beat 0. */
  originSec: number;
  /** Sorted by startBeat. The first segment also governs beats before 0. */
  segments: readonly TempoSegment[];
}

export function constantTempo(bpm: number, beatsPerBar = 4, originSec = 0): TempoMap {
  return { originSec, segments: [{ startBeat: 0, bpm, beatsPerBar }] };
}

function firstSegment(map: TempoMap): TempoSegment {
  const first = map.segments[0];
  if (!first) throw new Error('TempoMap has no segments');
  return first;
}

/** The segment in effect at `beat`. */
export function segmentAt(map: TempoMap, beat: number): TempoSegment {
  let current = firstSegment(map);
  for (const seg of map.segments) {
    if (seg.startBeat > beat) break;
    current = seg;
  }
  return current;
}

const secPerBeat = (seg: TempoSegment) => 60 / seg.bpm;

export function beatToSec(map: TempoMap, beat: number): number {
  const segs = map.segments;
  const first = firstSegment(map);
  if (beat <= first.startBeat) return map.originSec + (beat - first.startBeat) * secPerBeat(first);

  let sec = map.originSec;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const nextStart = segs[i + 1]?.startBeat ?? Infinity;
    if (beat <= nextStart) return sec + (beat - seg.startBeat) * secPerBeat(seg);
    sec += (nextStart - seg.startBeat) * secPerBeat(seg);
  }
  /* c8 ignore next */
  throw new Error('unreachable');
}

export function secToBeat(map: TempoMap, sec: number): number {
  const segs = map.segments;
  const first = firstSegment(map);
  if (sec <= map.originSec) return first.startBeat + (sec - map.originSec) / secPerBeat(first);

  let segStartSec = map.originSec;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const next = segs[i + 1];
    const segEndSec = next ? segStartSec + (next.startBeat - seg.startBeat) * secPerBeat(seg) : Infinity;
    if (sec <= segEndSec) return seg.startBeat + (sec - segStartSec) / secPerBeat(seg);
    segStartSec = segEndSec;
  }
  /* c8 ignore next */
  throw new Error('unreachable');
}

/** Bar-line beats in [fromBeat, toBeat], ascending. */
export function barLines(map: TempoMap, fromBeat: number, toBeat: number): number[] {
  const lines: number[] = [];
  const segs = map.segments;
  const first = firstSegment(map);

  // Bars before the first segment count backwards from its start.
  for (let b = first.startBeat - first.beatsPerBar; b >= fromBeat; b -= first.beatsPerBar) lines.unshift(b);

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const end = segs[i + 1]?.startBeat ?? Infinity;
    const k0 = Math.max(0, Math.ceil((fromBeat - seg.startBeat) / seg.beatsPerBar));
    for (let b = seg.startBeat + k0 * seg.beatsPerBar; b < end && b <= toBeat; b += seg.beatsPerBar) {
      if (b >= fromBeat) lines.push(b);
    }
    if (end > toBeat) break;
  }
  return lines;
}

/** The bar line before or at `beat`. */
export function barStartAtOrBefore(map: TempoMap, beat: number): number {
  const seg = segmentAt(map, beat);
  return seg.startBeat + Math.floor((beat - seg.startBeat) / seg.beatsPerBar) * seg.beatsPerBar;
}

/** Nearest bar line to `beat`. Ties go to the later bar line. */
export function nearestBarLine(map: TempoMap, beat: number): number {
  const before = barStartAtOrBefore(map, beat);
  const after = before + segmentAt(map, before).beatsPerBar;
  const nextSeg = map.segments.find((s) => s.startBeat > before && s.startBeat < after);
  const candidate = nextSeg ? nextSeg.startBeat : after;
  return beat - before < candidate - beat ? before : candidate;
}

/** 1-based display bar number and 1-based beat within the bar. */
export function barBeatAt(map: TempoMap, beat: number): { bar: number; beat: number } {
  const first = firstSegment(map);
  if (beat < first.startBeat) {
    const barsBack = Math.ceil((first.startBeat - beat) / first.beatsPerBar);
    const barStart = first.startBeat - barsBack * first.beatsPerBar;
    return { bar: 1 - barsBack, beat: Math.floor(beat - barStart) + 1 };
  }
  let bar = 1;
  for (let i = 0; i < map.segments.length; i++) {
    const seg = map.segments[i]!;
    const next = map.segments[i + 1];
    if (next && beat >= next.startBeat) {
      bar += Math.ceil((next.startBeat - seg.startBeat) / seg.beatsPerBar);
      continue;
    }
    const offset = beat - seg.startBeat;
    return { bar: bar + Math.floor(offset / seg.beatsPerBar), beat: Math.floor(offset % seg.beatsPerBar) + 1 };
  }
  /* c8 ignore next */
  throw new Error('unreachable');
}

/**
 * Adds or replaces a tempo change at a bar line. Beats keep their positions, so
 * later bars stay at the same beat numbers while their seconds shift.
 */
export function setTempoChange(map: TempoMap, atBeat: number, bpm: number, beatsPerBar: number): TempoMap {
  const others = map.segments.filter((s) => s.startBeat !== atBeat);
  const segments = [...others, { startBeat: atBeat, bpm, beatsPerBar }].sort((a, b) => a.startBeat - b.startBeat);
  return { ...map, segments };
}

export function removeTempoChange(map: TempoMap, atBeat: number): TempoMap {
  if (atBeat === firstSegment(map).startBeat) return map;
  return { ...map, segments: map.segments.filter((s) => s.startBeat !== atBeat) };
}
