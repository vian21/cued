/** Musical keys offered for a Song, and the Drone root for each. */

export const PITCHES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export type Pitch = (typeof PITCHES)[number];

/** Display names, using the spelling worship charts usually use. */
const NAMES: Record<Pitch, string> = { C: 'C', 'C#': 'Db', D: 'D', 'D#': 'Eb', E: 'E', F: 'F', 'F#': 'F#', G: 'G', 'G#': 'Ab', A: 'A', 'A#': 'Bb', B: 'B' };
const FLAT_TO_SHARP: Record<string, Pitch> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E' };

export const SONG_KEYS: readonly string[] = PITCHES.flatMap((p) => [NAMES[p], `${NAMES[p]}m`]);

/** The Drone root for a key name such as "G", "Bb", or "F#m". */
export function droneRoot(key: string | null): Pitch | null {
  if (!key) return null;
  const match = key.trim().match(/^([A-G])([#b]?)/);
  if (!match) return null;
  const name = match[1]! + match[2]!;
  if ((PITCHES as readonly string[]).includes(name)) return name as Pitch;
  return FLAT_TO_SHARP[name] ?? null;
}
