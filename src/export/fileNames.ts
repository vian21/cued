/**
 * Names of exported files. Stems are named from a pattern of tokens, the way
 * DAWs name rendered files (REAPER's $project/$track/$tracknumber wildcards,
 * Logic's naming pattern in Export All Tracks as Audio Files): "{Number}
 * {Track}" gives "01 Click.wav". Every name is safe on macOS, Windows, and
 * Linux.
 *
 * A Set holds several Songs, each with its own tempo and key, while stems
 * cover the whole Set. So {Tempo} and {Key} are filled in only when every Song
 * agrees (a Set of one Song, or Songs all at 72 bpm), and left out otherwise.
 * An empty Set uses its own tempo and key.
 */
import { type SetDoc, songsInOrder } from '../domain/set';

export const STEM_NAME_TOKENS = ['Number', 'Track', 'Set', 'Tempo', 'Key', 'Date', 'Time'] as const;
export type StemNameToken = (typeof STEM_NAME_TOKENS)[number];

export const DEFAULT_STEM_PATTERN = '{Number} {Track}';

/** The choices of the File Names menu in the export sheet; "Custom" is any other pattern. */
export const STEM_NAME_PRESETS: ReadonlyArray<{ label: string; pattern: string }> = [
  { label: 'Track Number and Name', pattern: DEFAULT_STEM_PATTERN },
  { label: 'Track Name', pattern: '{Track}' },
  { label: 'Set, Track Number and Name', pattern: '{Set} - {Number} {Track}' },
  { label: 'Set, Tempo, Key, Track Number and Name', pattern: '{Set} - {Tempo} - {Key} - {Number} {Track}' },
  { label: 'Date, Time, Set, Track Number and Name', pattern: '{Date} {Time} - {Set} - {Number} {Track}' },
];

/** The values that are the same for every stem of one export. */
export type SetNameValues = Record<Exclude<StemNameToken, 'Number' | 'Track'>, string>;

/** A Track to name: its position in the Set's Track list (1 for the first) and its name. */
export interface NamedTrack {
  number: number;
  name: string;
}

/** The Set-wide values: title, the tempo and key every Song shares (else empty), and the local date and time of `now`. */
export function setNameValues(set: SetDoc, now: Date): SetNameValues {
  const songs = songsInOrder(set).map((d) => d.song);
  const bpms = songs.length ? songs.flatMap((s) => s.tempo.segments.map((seg) => seg.bpm)) : [set.tempo.bpm];
  const tempo = agreed(bpms.map((bpm) => Math.round(bpm * 10) / 10));
  const keys = songs.length ? songs.map((s) => s.key) : [set.key];
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    Set: set.title,
    Tempo: tempo === null ? '' : `${tempo} bpm`,
    Key: agreed(keys) ?? '',
    Date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    Time: `${pad(now.getHours())}.${pad(now.getMinutes())}`,
  };
}

function agreed<T>(values: readonly T[]): T | null {
  const [first] = values;
  return first !== undefined && values.every((v) => v === first) ? first : null;
}

/**
 * One file name per Track, in the order given: the pattern with its tokens
 * filled in (case does not matter; unknown tokens stay as typed), made safe,
 * with ".wav". Names that would clash (on a case-insensitive file system too)
 * get " 2", " 3"… A name that comes out empty falls back to the Track name.
 */
export function stemFileNames(pattern: string, tracks: readonly NamedTrack[], values: SetNameValues): string[] {
  const digits = Math.max(2, String(Math.max(0, ...tracks.map((t) => t.number))).length);
  const used = new Set<string>();
  return tracks.map((track) => {
    const all: Record<StemNameToken, string> = { ...values, Number: String(track.number).padStart(digits, '0'), Track: track.name };
    const filled = pattern.replace(/\{([^{}]*)\}/g, (whole, name: string) => {
      const token = STEM_NAME_TOKENS.find((t) => t.toLowerCase() === name.trim().toLowerCase());
      return token ? all[token] : whole;
    });
    const base = safeFileName(tidySeparators(filled), safeFileName(track.name, 'Track'));
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return `${name}.wav`;
  });
}

/** The name of the zip of stems. */
export function stemsZipName(title: string): string {
  return `${safeFileName(title, 'Untitled Set')} Stems.zip`;
}

/** Separators left over around a token that came out empty: "Set -  - 01 Click" becomes "Set - 01 Click". */
function tidySeparators(name: string): string {
  return name
    .replace(/(\s*[-_,·]\s*)(?:[-_,·]\s*)+/g, '$1')
    .replace(/^[\s\-_,·]+|[\s\-_,·]+$/g, '');
}

const MAX_NAME_LENGTH = 120;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * A file name (without extension) that every common file system accepts:
 * characters that Windows or macOS reject become "-", runs of white space
 * become one space, trailing dots go, a name Windows reserves (CON, AUX…) gets
 * "_" after it, and a long name is cut short. `fallback` stands in for a name
 * that comes out empty.
 */
export function safeFileName(name: string, fallback: string): string {
  let safe = name
    .replace(/\s+/g, ' ')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-')
    .trim();
  safe = Array.from(safe).slice(0, MAX_NAME_LENGTH).join('').replace(/[\s.]+$/, '');
  if (!safe) return fallback;
  return WINDOWS_RESERVED.test(safe.split('.')[0]!) ? `${safe}_` : safe;
}
