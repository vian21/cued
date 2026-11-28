/**
 * Voices: every sound a PlaybackPlan makes, as one buffer played from an
 * output time, with its fades. The preview engine and the stem renderer both
 * schedule these, so a stem sounds exactly like playback.
 *
 * Times are absolute output seconds. A window [from, to) of the output can be
 * scheduled on its own: a voice that crosses the window's start picks up
 * mid-envelope, so windows rendered one after another join without a seam.
 */
import type { PlanHit, PlaybackPlan } from './plan';

export type VoiceSource = { kind: 'recording'; audioId: string } | { kind: 'sample'; url: string };

export interface Voice {
  trackId: string;
  source: VoiceSource;
  atSec: number;
  /** Where in the buffer the voice starts. */
  offsetSec: number;
  durSec: number;
  fadeIn: number;
  fadeOut: number;
}

/** Short fade on every edge, so cuts never click. */
export const FADE = 0.004;
/** Drone pads are crossfade-looped from the middle of the 60 s excerpt. */
const DRONE_FROM = 8;
const DRONE_CHUNK = 40;
const DRONE_XFADE = 4;

/**
 * The plan's voices. `lengthOf` gives a source's length in seconds, or null
 * when it is not loaded (its voices are left out). `extraHits` are played as
 * well, such as Count-in clicks.
 */
export function planVoices(plan: PlaybackPlan, lengthOf: (source: VoiceSource) => number | null, extraHits: readonly PlanHit[] = []): Voice[] {
  const voices: Voice[] = [];

  for (const s of plan.slices) {
    const source: VoiceSource = { kind: 'recording', audioId: s.audioId };
    const length = lengthOf(source);
    if (length === null) continue;
    let at = s.startSec;
    let offset = s.sourceOffsetSec;
    let dur = s.durationSec;
    // Audio before the start of the recording is silence.
    if (offset < 0) {
      at -= offset;
      dur += offset;
      offset = 0;
    }
    dur = Math.min(dur, length - offset);
    if (dur > 0) voices.push({ trackId: s.trackId, source, atSec: at, offsetSec: offset, durSec: dur, fadeIn: FADE, fadeOut: FADE });
  }

  for (const h of [...plan.hits, ...extraHits]) {
    const source: VoiceSource = { kind: 'sample', url: h.url };
    const length = lengthOf(source);
    if (length) voices.push({ trackId: h.trackId, source, atSec: h.atSec, offsetSec: 0, durSec: length, fadeIn: FADE, fadeOut: FADE });
  }

  // Overlapping chunks of the pad with equal crossfades, so any length sounds continuous.
  for (const d of plan.drones) {
    const source: VoiceSource = { kind: 'sample', url: d.url };
    const length = lengthOf(source);
    const total = d.endSec - d.startSec;
    if (!length || total <= 0) continue;
    const from = length > DRONE_FROM + DRONE_XFADE * 2 ? DRONE_FROM : 0;
    const chunk = Math.min(DRONE_CHUNK, length - from);
    const step = chunk - DRONE_XFADE;
    if (step <= 0) {
      voices.push({ trackId: d.trackId, source, atSec: d.startSec, offsetSec: 0, durSec: Math.min(total, length), fadeIn: 0.5, fadeOut: Math.min(1.5, total / 2) });
      continue;
    }
    for (let k = 0; k * step < total; k++) {
      const dur = Math.min(chunk, total - k * step);
      const last = k * step + chunk >= total;
      voices.push({
        trackId: d.trackId,
        source,
        atSec: d.startSec + k * step,
        offsetSec: from,
        durSec: dur,
        fadeIn: k === 0 ? 0.5 : DRONE_XFADE,
        fadeOut: last ? Math.min(1.5, dur / 2) : DRONE_XFADE,
      });
    }
  }
  return voices;
}

/** The voice's gain at local time `t` (seconds from its start): fade in, hold, fade out. */
export function gainAt(voice: Voice, t: number): number {
  const d = voice.durSec;
  const fi = Math.min(voice.fadeIn, d / 2);
  const fo = Math.min(voice.fadeOut, d / 2);
  if (t <= 0 || t >= d) return 0;
  if (t < fi) return t / fi;
  if (t > d - fo) return (d - t) / fo;
  return 1;
}

/**
 * Gain breakpoints, in local time, for the part of a voice between `a` and `b`.
 * `edgeFade` adds a fade where the window cuts the voice (preview); 0 keeps the
 * envelope exact across windows (rendering).
 */
export function envelope(voice: Voice, a: number, b: number, edgeFade: number): Array<[number, number]> {
  const d = voice.durSec;
  const fi = Math.min(voice.fadeIn, d / 2);
  const fo = Math.min(voice.fadeOut, d / 2);
  const cutStart = edgeFade > 0 && a > 0;
  const cutEnd = edgeFade > 0 && b < d;
  const ef = Math.min(edgeFade, (b - a) / 2);
  const edge = (t: number) => (cutStart && t < a + ef ? (t - a) / ef : 1) * (cutEnd && t > b - ef ? (b - t) / ef : 1);
  const times = [a, b, fi, d - fo, ...(cutStart ? [a + ef] : []), ...(cutEnd ? [b - ef] : [])].filter((t) => t >= a && t <= b);
  const sorted = [...new Set(times)].sort((x, y) => x - y);
  // Exact ends: a voice starts and stops at 0 even where fadeIn/fadeOut are 0 width.
  return sorted.map((t) => [t, t === 0 || t === d ? 0 : gainAt(voice, t) * edge(t)]);
}

/**
 * Schedules the part of `voice` inside output window [from, to) on `ctx`,
 * where output time `from` plays at context time `at`.
 */
export function scheduleVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  voice: Voice,
  window: { from: number; to: number; at: number },
  edgeFade: number,
): AudioBufferSourceNode | null {
  const a = Math.max(0, window.from - voice.atSec);
  const b = Math.min(voice.durSec, window.to - voice.atSec, buffer.duration - voice.offsetSec);
  if (b - a <= 0) return null;
  const when = window.at + (voice.atSec + a - window.from);
  const source = ctx.createBufferSource();
  const env = ctx.createGain();
  source.buffer = buffer;
  const points = envelope(voice, a, b, edgeFade);
  env.gain.setValueAtTime(points[0]![1], when);
  for (const [t, v] of points.slice(1)) env.gain.linearRampToValueAtTime(v, when + (t - a));
  source.connect(env).connect(dest);
  source.start(when, voice.offsetSec + a, b - a);
  source.onended = () => env.disconnect();
  return source;
}

export const sourceKey = (source: VoiceSource): string => (source.kind === 'recording' ? `rec:${source.audioId}` : source.url);
