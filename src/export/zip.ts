/**
 * Zip files, written and read with zip.js (https://gildas-lormeau.github.io/zip.js/).
 * Entries are stored, not compressed: WAV and audio files barely shrink, and
 * storing keeps export fast. Zips are read lazily from the Blob, and ZIP64 is
 * used once a zip passes 4 GB.
 */
import { BlobReader, BlobWriter, ZipReader, ZipWriter, configure } from '@zip.js/zip.js';

configure({ useWebWorkers: false });

export interface ZipInput {
  name: string;
  data: Blob;
}

export async function buildZip(entries: readonly ZipInput[], date = new Date()): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0, lastModDate: date });
  for (const entry of entries) await writer.add(entry.name, new BlobReader(entry.data));
  return writer.close();
}

export interface ZipFile {
  name: string;
  /** The file's bytes, checked against its CRC; rejects when they do not match. */
  read: () => Promise<Blob>;
}

/** The files in a zip. Rejects when the Blob is not a zip. */
export async function readZip(zip: Blob): Promise<ZipFile[]> {
  const entries = await new ZipReader(new BlobReader(zip)).getEntries();
  return entries.flatMap((entry) =>
    entry.directory ? [] : [{ name: entry.filename, read: () => entry.getData(new BlobWriter(), { checkSignature: true }) }],
  );
}
