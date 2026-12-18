/**
 * Zip files, written and read with zip.js (https://gildas-lormeau.github.io/zip.js/).
 * Entries are stored, not compressed: WAV and audio files barely shrink, and
 * storing keeps export fast. Zips are read lazily from the Blob, and ZIP64 is
 * used once a zip passes 4 GB.
 */
import { BlobReader, ZipReader, ZipWriter, configure } from '@zip.js/zip.js';

configure({ useWebWorkers: false });

export interface ZipInput {
  name: string;
  data: Blob;
}

/**
 * Collects the zip's chunks into a Blob. zip.js's BlobWriter reads its body
 * through `Response.blob()`, which rejects with "Failed to fetch" on large
 * archives in Chromium (seen in Electron 44 / Chrome 152), and the rejection
 * reaches the caller as `undefined`.
 */
interface BlobSink {
  writable: WritableStream<Uint8Array<ArrayBuffer>>;
  size: number;
  getData(): Blob;
}

function blobSink(type = ''): BlobSink {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const writable = new WritableStream<Uint8Array<ArrayBuffer>>({
    write(chunk) {
      parts.push(chunk);
    },
  });
  return { writable, size: 0, getData: () => new Blob(parts, { type }) };
}

export async function buildZip(entries: readonly ZipInput[], date = new Date()): Promise<Blob> {
  const writer = new ZipWriter<Blob>(blobSink('application/zip'), { level: 0, lastModDate: date });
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
    entry.directory ? [] : [{ name: entry.filename, read: () => entry.getData<Blob>(blobSink(), { checkSignature: true }) }],
  );
}
