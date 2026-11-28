/**
 * The guide schedule: every Metronome click, Guide Vocal sample, and Drone span,
 * placed on the output timeline. Preview playback and export both read it, so
 * they always agree on timing (plan.md, "Guide Tracks").
 *
 * Count-In pattern: a 1-bar Count-In says "[Section]… 2, 3, 4". A 2-bar
 * Count-In says the name in the first bar, then "1, 2, 3, 4" in the second.
 */
import type { SectionType } from './sectionTypes';
import { type Pitch, droneRoot } from './keys';
import type { Projection } from './projection';
import type { CueKind } from './arrangement';
import type { SetDoc } from './set';
import type { SetProjection } from './setProjection';
import { type Song, getSection } from './song';
import { accentsOf } from './meter';
import { type TempoMap, barLines, barStartAtOrBefore, segmentAt } from './tempo';

export type GuideSample =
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
  for (let b = 0; b < totalBeats; b++) {
    const accent = clickAt(tempo, b);
    if (accent !== null) events.push({ lane: 'metronome', outBeat: b, accent });
  }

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

  for (const cue of projection.cues) events.push({ lane: 'guide', outBeat: cue.outBeat, sample: cueSample(cue.kind, cue.cue) });

  const root = droneRoot(song.key);
  if (root) events.push({ lane: 'drone', startBeat: 0, endBeat: totalBeats, root });

  return events.sort((a, b) => startOf(a) - startOf(b));
}

function cueSample(kind: CueKind, key: string): GuideSample {
  if (kind === 'name') return { kind: 'name', key };
  if (kind === 'count') return { kind: 'count', n: Number(key) };
  return { kind: 'cue', cue: key };
}

/**
 * The click on output beat `b`: accented (true), plain (false), or none (null),
 * from the accents of the meter there (the downbeat alone by default).
 */
export function clickAt(tempo: TempoMap, b: number): boolean | null {
  const seg = segmentAt(tempo, b);
  const accent = accentsOf(seg)[Math.round(b - barStartAtOrBefore(tempo, b))] ?? 'normal';
  return accent === 'off' ? null : accent === 'strong';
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
  const clicks: GuideEvent[] = [];
  for (let b = 0; b < endBeat; b++) {
    if (pauses.some(([from, to]) => b >= from && b < to)) continue;
    const accent = clickAt(sp.tempo, b);
    if (accent !== null) clicks.push({ lane: 'metronome', outBeat: b, accent });
  }
  // An empty Set drones in the Set's key for as long as it plays.
  const root = sp.songs.length === 0 ? droneRoot(set.key) : null;
  const drone: GuideEvent[] = root && endBeat > 0 ? [{ lane: 'drone', startBeat: 0, endBeat, root }] : [];
  return [...clicks, ...drone, ...songEvents].sort((a, b) => startOf(a) - startOf(b));
}
