/**
 * The guide schedule: every Metronome click, Guide Vocal sample, and Drone span,
 * placed on the output timeline. Preview playback and export both read it, so
 * they always agree on timing (plan.md, "Guide Tracks").
 *
 * Count-In pattern: a 1-bar Count-In says "[Section]… 2, 3, 4". A 2-bar
 * Count-In says the name in the first bar, then "1, 2, 3, 4" in the second.
 * A Key Change Up or Down Dynamic Cue counts in like a 2-bar Count-In: the
 * name in its bar, then "1, 2, 3, 4" in the next. The name is longer than a
 * beat at most tempos, so it gets a bar to itself.
 */
import { projectDroneRegions } from './drone';
import type { SectionType } from './sectionTypes';
import { type Pitch, droneRoot } from './keys';
import type { Projection } from './projection';
import type { CueKind } from './arrangement';
import type { SetDoc } from './set';
import type { SetProjection } from './setProjection';
import { type Song, getSection } from './song';
import { barPulses } from './meter';
import { type TempoMap, barLines, barStartAtOrBefore, segmentAt } from './tempo';

type GuideSample =
  | { kind: 'section'; name: string; type: SectionType }
  /** A Section name sample by its library key, placed by hand. */
  | { kind: 'name'; key: string }
  | { kind: 'count'; n: number }
  | { kind: 'cue'; cue: string };

export type GuideEvent =
  | { lane: 'metronome'; outBeat: number; accent: boolean }
  | { lane: 'guide'; outBeat: number; sample: GuideSample }
  | { lane: 'drone'; startBeat: number; endBeat: number; root: Pitch };

export function guideSchedule(song: Song, projection: Projection): GuideEvent[] {
  const events: GuideEvent[] = [];
  const { tempo, totalBeats } = projection;
  if (totalBeats <= 0) return events;

  const bars = new Set(barLines(tempo, 0, totalBeats));
  for (const c of clicksIn(tempo, 0, totalBeats)) events.push({ lane: 'metronome', ...c });

  for (const c of projection.countIns) {
    const section = getSection(song, c.sectionId);
    if (!section?.type) continue;
    const lines = [...bars].filter((b) => b >= c.outStartBeat && b < c.outStartBeat + c.lengthBeats).sort((a, b) => a - b);
    const nameBar = lines[0] ?? c.outStartBeat;
    events.push({ lane: 'guide', outBeat: nameBar, sample: { kind: 'section', name: section.name, type: section.type } });
    const countBar = lines[lines.length - 1] ?? nameBar;
    const beatsInBar = Math.min(segmentAt(tempo, countBar).beatsPerBar, c.outStartBeat + c.lengthBeats - countBar);
    // In a 1-bar Count-In the name takes beat 1, so counting starts at 2.
    for (let n = countBar === nameBar ? 2 : 1; n <= beatsInBar; n++) {
      events.push({ lane: 'guide', outBeat: countBar + n - 1, sample: { kind: 'count', n } });
    }
  }

  for (const cue of projection.cues) {
    events.push({ lane: 'guide', outBeat: cue.outBeat, sample: cueSample(cue.kind, cue.cue) });
    if (cue.kind !== 'cue' || !countsIn(cue.cue)) continue;
    const bar = countBarAfter(tempo, cue.outBeat);
    const beatsInBar = Math.min(segmentAt(tempo, bar).beatsPerBar, totalBeats - bar);
    for (let n = 1; n <= beatsInBar; n++) {
      events.push({ lane: 'guide', outBeat: bar + n - 1, sample: { kind: 'count', n } });
    }
  }

  // Back-to-back regions in the same root play as one pad, so it does not restart between them.
  let pad: Extract<GuideEvent, { lane: 'drone' }> | null = null;
  for (const span of projectDroneRegions(song, projection)) {
    if (pad && pad.endBeat === span.startBeat && pad.root === span.root) {
      pad.endBeat = span.endBeat;
      continue;
    }
    pad = { lane: 'drone', startBeat: span.startBeat, endBeat: span.endBeat, root: span.root };
    events.push(pad);
  }

  return events.sort((a, b) => startOf(a) - startOf(b));
}

/** The bar a counting Dynamic Cue at `outBeat` counts in: the one after its own. */
export function countBarAfter(tempo: TempoMap, outBeat: number): number {
  const bar = barStartAtOrBefore(tempo, outBeat);
  return bar + segmentAt(tempo, bar).beatsPerBar;
}

/** The Dynamic Cues that count in the next bar, like a 2-bar Count-In. */
const COUNTING_CUES: ReadonlySet<string> = new Set(['key-change-up', 'key-change-down']);

export function countsIn(cue: string): boolean {
  return COUNTING_CUES.has(cue);
}

function cueSample(kind: CueKind, key: string): GuideSample {
  if (kind === 'name') return { kind: 'name', key };
  if (kind === 'count') return { kind: 'count', n: Number(key) };
  return { kind: 'cue', cue: key };
}

/**
 * The clicks in [from, to): every pulse of every bar (tuplet pulses included),
 * accented or plain by the meter there; silent pulses have none.
 */
function clicksIn(tempo: TempoMap, from: number, to: number): { outBeat: number; accent: boolean }[] {
  const clicks: { outBeat: number; accent: boolean }[] = [];
  for (const bar of barLines(tempo, barStartAtOrBefore(tempo, from), to)) {
    for (const p of barPulses(segmentAt(tempo, bar))) {
      const outBeat = bar + p.at;
      if (outBeat >= from && outBeat < to && p.accent !== 'off') clicks.push({ outBeat, accent: p.accent === 'strong' });
    }
  }
  return clicks;
}

const startOf = (e: GuideEvent) => (e.lane === 'drone' ? e.startBeat : e.outBeat);

/**
 * The guide schedule for a whole Set: each Song's guides at its place on the
 * Set timeline, and the Metronome on every beat up to `endBeat`, through Gaps
 * in bars and past the last Song. A Gap in seconds is a pause, so it has no click.
 */
export function setGuideSchedule(set: SetDoc, sp: SetProjection, endBeat = sp.totalBeats): GuideEvent[] {
  const songEvents = sp.songs.flatMap((span) => {
    const doc = set.songs[span.songId];
    if (!doc) return [];
    const by = span.startBeat;
    return guideSchedule(doc.song, span.local).flatMap((e): GuideEvent[] => {
      if (e.lane === 'metronome') return [];
      return [e.lane === 'drone' ? { ...e, startBeat: e.startBeat + by, endBeat: e.endBeat + by } : { ...e, outBeat: e.outBeat + by }];
    });
  });

  const pauses = sp.songs.flatMap((span) => {
    const gap = set.order.find((e) => e.songId === span.songId)?.gapBefore;
    return gap?.unit === 'sec' && span.startBeat > span.gapStartBeat ? [[span.gapStartBeat, span.startBeat] as const] : [];
  });
  const clicks: GuideEvent[] = clicksIn(sp.tempo, 0, endBeat)
    .filter((c) => !pauses.some(([from, to]) => c.outBeat >= from && c.outBeat < to))
    .map((c) => ({ lane: 'metronome', ...c }));
  // An empty Set drones in the Set's key for as long as it plays.
  const root = sp.songs.length === 0 ? droneRoot(set.key) : null;
  const drone: GuideEvent[] = root && endBeat > 0 ? [{ lane: 'drone', startBeat: 0, endBeat, root }] : [];
  return [...clicks, ...drone, ...songEvents].sort((a, b) => startOf(a) - startOf(b));
}
