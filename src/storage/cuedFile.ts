/**
 * .cued files carry a Set between browsers and computers (ADR 0001: no server).
 * A .cued file is a stored zip:
 *
 * - cued.json        { format: 'cued', version }
 * - set.json         the SetDoc
 * - view.json        the saved window state (zoom, mix, panels), when there is one
 * - audio/<audioId>  each recording the Set's Songs use, as the original file
 *
 * Opening one always makes a new Set (asNewSet) so it never replaces a Set
 * already on this computer.
 */
import { type SetDoc, audioIdsOf, normalizeSet } from '../domain/set';
import { type ZipFile, buildZip, readZip } from '../export/zip';

export const CUED_EXTENSION = '.cued';
export const CUED_VERSION = 1;
const AUDIO_DIR = 'audio/';

export interface CuedContents {
  doc: SetDoc;
  /** The saved view, or null. */
  view: unknown;
  /** Recordings by audio id. A recording that was not on this computer is left out. */
  audio: ReadonlyMap<string, Blob>;
}

export function isCuedFile(file: File): boolean {
  return file.name.toLowerCase().endsWith(CUED_EXTENSION);
}

/** Packs a Set; only the recordings its Songs use are included. */
export async function packSet({ doc, view, audio }: CuedContents, date = new Date()): Promise<Blob> {
  const json = (value: unknown) => new Blob([JSON.stringify(value)], { type: 'application/json' });
  const entries = [
    { name: 'cued.json', data: json({ format: 'cued', version: CUED_VERSION }) },
    { name: 'set.json', data: json(doc) },
    ...(view === null ? [] : [{ name: 'view.json', data: json(view) }]),
  ];
  for (const audioId of audioIdsOf(doc)) {
    const blob = audio.get(audioId);
    if (blob) entries.push({ name: AUDIO_DIR + audioId, data: blob });
  }
  return buildZip(entries, date);
}

const NOT_CUED = 'This is not a Cued file.';

export async function unpackSet(file: Blob): Promise<CuedContents> {
  let files: ZipFile[];
  try {
    files = await readZip(file);
  } catch {
    throw new Error(NOT_CUED);
  }
  const byName = new Map(files.map((f) => [f.name, f]));
  const readJson = async (name: string): Promise<unknown> => {
    const entry = byName.get(name);
    if (!entry) return undefined;
    try {
      return JSON.parse(await (await entry.read()).text()) as unknown;
    } catch {
      throw new Error(`“${name}” is damaged.`);
    }
  };

  const header = await readJson('cued.json');
  if (!isRecord(header) || header['format'] !== 'cued' || typeof header['version'] !== 'number') throw new Error(NOT_CUED);
  if (header['version'] > CUED_VERSION) throw new Error('This file was saved by a newer version of Cued.');
  const doc = await readJson('set.json');
  if (!isSetDoc(doc)) throw new Error('“set.json” is damaged.');
  const view = await readJson('view.json');

  const audio = new Map<string, Blob>();
  for (const audioId of audioIdsOf(doc)) {
    const entry = byName.get(AUDIO_DIR + audioId);
    if (!entry) continue;
    audio.set(audioId, await readChecked(entry));
  }
  return { doc: normalizeSet(doc), view: isRecord(view) ? view : null, audio };
}

/**
 * The same Set under new ids: a new Set id, and a new id for each recording
 * (stored audio is keyed by audio id across all Sets). Songs that shared a
 * recording still share one.
 */
export function asNewSet({ doc, view, audio }: CuedContents, makeId: () => string): CuedContents {
  const ids = new Map(audioIdsOf(doc).map((id) => [id, makeId()]));
  const songs = Object.fromEntries(
    Object.entries(doc.songs).map(([songId, d]) => [songId, d.song.audioId ? { ...d, song: { ...d.song, audioId: ids.get(d.song.audioId)! } } : d]),
  );
  const remapped = new Map([...audio].flatMap(([id, blob]) => (ids.has(id) ? [[ids.get(id)!, blob] as const] : [])));
  return { doc: { ...doc, id: makeId(), songs }, view, audio: remapped };
}

/** A file name for the Set: its title without characters that file systems reject. */
export function cuedFileName(title: string): string {
  return `${title.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Untitled Set'}${CUED_EXTENSION}`;
}

/** A file's bytes; a CRC mismatch means the file is damaged. */
async function readChecked(entry: ZipFile): Promise<Blob> {
  try {
    return await entry.read();
  } catch {
    throw new Error(`“${entry.name}” is damaged.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSetDoc(value: unknown): value is SetDoc {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['title'] !== 'string') return false;
  const { songs, order, tracks } = value;
  return (
    isRecord(songs) &&
    Object.values(songs).every((d) => isRecord(d) && isRecord(d['song']) && isRecord(d['arrangement'])) &&
    Array.isArray(order) &&
    order.every((e) => isRecord(e) && typeof e['songId'] === 'string' && e['songId'] in songs) &&
    Array.isArray(tracks)
  );
}
