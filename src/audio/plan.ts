/**
 * Playback plan: the Set projection and guide schedule turned into seconds,
 * sample URLs, and Track ids. Pure, so it can be tested without Web Audio. The
 * preview engine plays it and the stem renderer renders it, both through the
 * same voices (voices.ts).
 */
import { resolveSectionSample } from '../domain/guideVocal';
import type { GuideEvent } from '../domain/guides';
import type { Pitch } from '../domain/keys';
import { type SetDoc, type Track, audioTrackOf, clickKitFor } from '../domain/set';
import { type SetProjection, songAt } from '../domain/setProjection';
import { barPulses, meterOf } from '../domain/meter';
import { barStartAtOrBefore, beatToSec, secToBeat, segmentAt } from '../domain/tempo';

export interface SampleLibrary {
  guides: Record<string, { sections: Record<string, string>; counts: Record<string, string>; cues: Record<string, { label: string; file: string }> }>;
  clicks: Record<string, { accents?: string; quarter?: string; eighth?: string; sixteenth?: string }>;
  drones: Partial<Record<Pitch, string>>;
}

/** A stretch of one Song's recording on its Audio Track. */
export interface PlanSlice {
  trackId: string;
  /** Recording to play, as stored in the audio library. */
  audioId: string;
  startSec: number;
  durationSec: number;
  sourceOffsetSec: number;
}
export interface PlanHit {
  trackId: string;
  atSec: number;
  url: string;
}
export interface PlanDrone {
  trackId: string;
  startSec: number;
  endSec: number;
  url: string;
}
export interface PlaybackPlan {
  slices: PlanSlice[];
  hits: PlanHit[];
  drones: PlanDrone[];
  durationSec: number;
}

/** Count-in clicks play on their own channel, so they sound even with the Click Track muted. */
export const COUNT_IN_CHANNEL = 'count-in';

/** A click sound's accent and beat samples. Kits without a quarter-note sample use their next-shortest one. */
function kitOf(library: SampleLibrary | null, kitId: string): { accent: string; beat: string } | null {
  const kit = library?.clicks[kitId] ?? library?.clicks['classic'];
  const beat = kit?.quarter ?? kit?.eighth ?? kit?.sixteenth ?? kit?.accents;
  return kit && beat ? { accent: kit.accents ?? beat, beat } : null;
}

/** The plan plays until `endBeat` (the end of the Set by default). */

export function buildPlan(
  set: SetDoc,
  sp: SetProjection,
  events: readonly GuideEvent[],
  library: SampleLibrary | null,
  baseUrl = '/samples/',
  endBeat = sp.totalBeats,
): PlaybackPlan {
  const out = (beat: number) => beatToSec(sp.tempo, beat);
  const url = (rel: string | undefined) => (rel ? baseUrl + rel : null);
  const slices: PlanSlice[] = [];
  const hits: PlanHit[] = [];
  const drones: PlanDrone[] = [];

  for (const track of set.tracks) {
    switch (track.kind) {
      case 'audio':
        for (const p of sp.placements) {
          const doc = set.songs[p.songId];
          const song = doc?.song;
          const item = doc?.arrangement.items.find((i) => i.id === p.itemId);
          if (p.sourceStartBeat === null || !song?.audioId || audioTrackOf(set, song, item) !== track.id) continue;
          const startSec = out(p.outStartBeat);
          slices.push({
            trackId: track.id,
            audioId: song.audioId,
            startSec,
            durationSec: out(p.outStartBeat + p.lengthBeats) - startSec,
            sourceOffsetSec: beatToSec(song.tempo, p.sourceStartBeat),
          });
        }
        break;
      case 'metronome': {
        // Each Song may have its own sound; Gaps and the space after the Set use the Song they belong to.
        const kits = new Map<string, ReturnType<typeof kitOf>>();
        const kitAt = (beat: number) => {
          const id = clickKitFor(track, songAt(sp, beat)?.songId ?? null);
          if (!kits.has(id)) kits.set(id, kitOf(library, id));
          return kits.get(id)!;
        };
        for (const e of events) {
          if (e.lane !== 'metronome') continue;
          const kit = kitAt(e.outBeat);
          const u = url(e.accent ? kit?.accent : kit?.beat);
          if (u) hits.push({ trackId: track.id, atSec: out(e.outBeat), url: u });
        }
        break;
      }
      case 'guide': {
        const lang = library?.guides[track.language] ?? library?.guides['en'];
        const available = new Set(Object.keys(lang?.sections ?? {}));
        for (const e of events) {
          if (e.lane !== 'guide') continue;
          let rel: string | undefined;
          if (e.sample.kind === 'section') {
            const match = resolveSectionSample(e.sample.name, e.sample.type, available);
            rel = match ? lang?.sections[match.key] : undefined;
          } else if (e.sample.kind === 'name') rel = lang?.sections[e.sample.key];
          else if (e.sample.kind === 'count') rel = lang?.counts[String(e.sample.n)];
          else rel = lang?.cues[e.sample.cue]?.file;
          const u = url(rel);
          if (u) hits.push({ trackId: track.id, atSec: out(e.outBeat), url: u });
        }
        break;
      }
      case 'drone':
        for (const e of events) {
          if (e.lane !== 'drone') continue;
          const u = url(library?.drones[e.root]);
          if (u) drones.push({ trackId: track.id, startSec: out(e.startBeat), endSec: out(e.endBeat), url: u });
        }
        break;
    }
  }

  hits.sort((a, b) => a.atSec - b.atSec);
  return { slices, hits, drones, durationSec: out(endBeat) };
}

/**
 * Clicks for the Count-in before playback starts at `fromSec`: whole bars at the
 * tempo there, in the first Click Track's sound, as offsets in seconds before
 * the start (negative). They play on COUNT_IN_CHANNEL.
 */
export function countInHits(sp: SetProjection, set: SetDoc, library: SampleLibrary | null, fromSec: number, bars: number, baseUrl = '/samples/'): PlanHit[] {
  const track = set.tracks.find((t): t is Extract<Track, { kind: 'metronome' }> => t.kind === 'metronome');
  const beat = secToBeat(sp.tempo, fromSec);
  const kit = track && kitOf(library, clickKitFor(track, songAt(sp, beat)?.songId ?? null));
  if (!track || !kit || bars <= 0) return [];
  // Whole bars of the meter there, from its bar line (a partial bar counts in as the whole bar).
  const { phase: _, ...at } = segmentAt(sp.tempo, barStartAtOrBefore(sp.tempo, beat));
  const seg = { ...at, beatsPerBar: meterOf(at).beats };
  const beatSec = 60 / seg.bpm;
  const pulses = barPulses(seg);
  const total = bars * seg.beatsPerBar;
  return Array.from({ length: bars }, (_, bar) => pulses.map((p) => ({ ...p, at: bar * seg.beatsPerBar + p.at })))
    .flat()
    .filter(({ accent }) => accent !== 'off')
    .map(({ at, accent }) => ({ trackId: COUNT_IN_CHANNEL, atSec: -(total - at) * beatSec, url: baseUrl + (accent === 'strong' ? kit.accent : kit.beat) }));
}
