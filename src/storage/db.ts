/**
 * Local persistence in IndexedDB (ADR 0001: everything stays on this computer).
 *
 * - sets:  one record per Set, holding the SetDoc.
 * - audio: the original recording files, keyed by audio id, tagged with their Set.
 * - views: per-Set window state (zoom, mix, panels), so a Set reopens as it was left.
 */
import { type SetDoc, normalizeSet } from '../domain/set';

const DB_NAME = 'cued';
const VERSION = 1;

export interface SetSummary {
  id: string;
  title: string;
  updatedAt: number;
  songCount: number;
}

interface SetRecord extends SetSummary {
  doc: SetDoc;
}

interface AudioRecord {
  setId: string;
  blob: Blob;
}

let opening: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('sets')) d.createObjectStore('sets', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('audio')) d.createObjectStore('audio');
      if (!d.objectStoreNames.contains('views')) d.createObjectStore('views');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open local storage'));
  });
  return opening;
}

type StoreName = 'sets' | 'audio' | 'views';

async function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
    tx.onerror = () => reject(tx.error ?? new Error('Local storage failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Local storage was aborted (is the disk full?)'));
  });
}

export async function listSets(): Promise<SetSummary[]> {
  const records = await run<SetRecord[]>('sets', 'readonly', (s) => s.getAll());
  return records.map(({ id, title, updatedAt, songCount }) => ({ id, title, updatedAt, songCount })).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadSet(id: string): Promise<SetDoc | null> {
  const record = await run<SetRecord | undefined>('sets', 'readonly', (s) => s.get(id));
  return record ? normalizeSet(record.doc) : null;
}

export async function saveSet(doc: SetDoc): Promise<void> {
  const record: SetRecord = { id: doc.id, title: doc.title, updatedAt: Date.now(), songCount: doc.order.length, doc };
  await run('sets', 'readwrite', (s) => s.put(record));
}

export async function deleteSet(id: string): Promise<void> {
  await run('sets', 'readwrite', (s) => s.delete(id));
  await deleteAudioWhere((r) => r.setId === id);
  await run('views', 'readwrite', (s) => s.delete(id));
}

export async function putAudio(setId: string, audioId: string, blob: Blob): Promise<void> {
  const record: AudioRecord = { setId, blob };
  await run('audio', 'readwrite', (s) => s.put(record, audioId));
}

export async function getAudio(audioId: string): Promise<Blob | null> {
  const record = await run<AudioRecord | undefined>('audio', 'readonly', (s) => s.get(audioId));
  return record?.blob ?? null;
}

/** Removes recordings of a Set that no Song uses any more (kept until then so Undo can bring a Song back). */
export async function pruneAudio(doc: SetDoc): Promise<void> {
  const used = new Set(Object.values(doc.songs).flatMap((d) => (d.song.audioId ? [d.song.audioId] : [])));
  await deleteAudioWhere((r, key) => r.setId === doc.id && !used.has(key));
}

async function deleteAudioWhere(test: (record: AudioRecord, key: string) => boolean): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('audio', 'readwrite');
    const req = tx.objectStore('audio').openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (test(cursor.value as AudioRecord, String(cursor.key))) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Local storage failed'));
  });
}

export async function loadView<T>(setId: string): Promise<T | null> {
  return (await run<T | undefined>('views', 'readonly', (s) => s.get(setId))) ?? null;
}

export async function saveView<T>(setId: string, view: T): Promise<void> {
  await run('views', 'readwrite', (s) => s.put(view, setId));
}
