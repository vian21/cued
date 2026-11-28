/**
 * A stored (uncompressed) zip built from Blob parts. WAV barely compresses, and
 * storing lets each file stream in as it is rendered: the browser can keep the
 * parts on disk instead of in memory. No ZIP64, so the whole zip stays under
 * 4 GB (see MAX_ZIP_BYTES).
 */

export const MAX_ZIP_BYTES = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of a byte stream, fed in pieces: start with crc32(first), then crc32(next, previous). */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let c = ~previous >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

export interface ZipEntry {
  name: string;
  parts: BlobPart[];
  size: number;
  crc: number;
}

export function buildZip(entries: readonly ZipEntry[], date = new Date()): Blob {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts: BlobPart[] = [];
  const central: Array<Uint8Array<ArrayBuffer>> = [];
  let offset = 0;
  for (const entry of entries) {
    const name = new Uint8Array(new TextEncoder().encode(entry.name));
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(10, time, true);
    local.setUint16(12, day, true);
    local.setUint32(14, entry.crc, true);
    local.setUint32(18, entry.size, true);
    local.setUint32(22, entry.size, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, ...entry.parts);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(12, time, true);
    dir.setUint16(14, day, true);
    dir.setUint32(16, entry.crc, true);
    dir.setUint32(20, entry.size, true);
    dir.setUint32(24, entry.size, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + entry.size;
  }
  const dirSize = central.reduce((n, b) => n + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/** A zip entry for a Blob, with its CRC worked out. */
export async function blobEntry(name: string, blob: Blob): Promise<ZipEntry> {
  return { name, parts: [blob], size: blob.size, crc: crc32(new Uint8Array(await blob.arrayBuffer())) };
}

export interface ZipFile {
  name: string;
  /** The stored bytes, sliced from the zip without reading them. */
  data: Blob;
  crc: number;
}

const END_SIZE = 22;
const MAX_COMMENT = 0xffff;

async function bytesOf(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

/**
 * Lists the files of a stored zip, like the ones buildZip writes. Entries are
 * sliced from the Blob, so large recordings are not read into memory here.
 * Compressed entries, encryption, and ZIP64 are not supported.
 */
export async function readZip(zip: Blob): Promise<ZipFile[]> {
  const tailStart = Math.max(0, zip.size - END_SIZE - MAX_COMMENT);
  const tail = await bytesOf(zip, tailStart, zip.size);
  let end = -1;
  for (let i = tail.byteLength - END_SIZE; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not a zip file.');
  const count = tail.getUint16(end + 10, true);
  const dirSize = tail.getUint32(end + 12, true);
  const dirOffset = tail.getUint32(end + 16, true);
  if (count === 0xffff || dirOffset === 0xffffffff || dirOffset + dirSize > tailStart + end) throw new Error('This zip file is not supported.');

  const dir = await bytesOf(zip, dirOffset, dirOffset + dirSize);
  const files: ZipFile[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const flags = dir.getUint16(p + 8, true);
    const method = dir.getUint16(p + 10, true);
    const crc = dir.getUint32(p + 16, true);
    const compressed = dir.getUint32(p + 20, true);
    const size = dir.getUint32(p + 24, true);
    const nameLength = dir.getUint16(p + 28, true);
    const extraLength = dir.getUint16(p + 30, true);
    const commentLength = dir.getUint16(p + 32, true);
    const localOffset = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (flags & 1) throw new Error(`“${name}” is encrypted.`);
    if (method !== 0 || compressed !== size) throw new Error(`“${name}” is compressed; only stored zip files are supported.`);

    const local = await bytesOf(zip, localOffset, localOffset + 30);
    if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error('The zip file is damaged.');
    const start = localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (start + size > zip.size) throw new Error('The zip file is damaged.');
    files.push({ name, data: zip.slice(start, start + size), crc });
  }
  return files;
}

/** The bytes of a zip file, checked against its CRC. */
export async function readZipFile(file: ZipFile): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  if (crc32(bytes) !== file.crc) throw new Error(`“${file.name}” is damaged.`);
  return bytes;
}
