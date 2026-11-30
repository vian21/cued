import { describe, expect, it } from 'vitest';
import { stemFileName } from './stems';
import { encodePcm, wavHeader } from './wav';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { buildZip, readZip } from './zip';

describe('wav', () => {
  it('writes a PCM header for the frames that follow', () => {
    const h = new DataView(wavHeader(10, 2, 48000, 24).buffer);
    expect(String.fromCharCode(...new Uint8Array(h.buffer, 0, 4))).toBe('RIFF');
    expect([h.getUint32(4, true), h.getUint16(22, true), h.getUint32(24, true), h.getUint16(34, true), h.getUint32(40, true)]).toEqual([36 + 60, 2, 48000, 24, 60]);
  });

  it('interleaves channels and clips to full scale', () => {
    expect([...encodePcm([new Float32Array([1, -1]), new Float32Array([0.5, 2])], 16)]).toEqual([0xff, 0x7f, 0x00, 0x40, 0x00, 0x80, 0xff, 0x7f]);
    expect([...encodePcm([new Float32Array([-1])], 24)]).toEqual([0x00, 0x00, 0x80]);
  });
});

describe('zip', () => {
  const zipOf = (files: Record<string, string>) => buildZip(Object.entries(files).map(([name, text]) => ({ name, data: new Blob([text]) })));

  it('reads back what it stores, names and empty files included', async () => {
    const files = await readZip(await zipOf({ '01 Click.wav': 'hello', 'a/é.txt': 'ünï', empty: '' }));
    expect(await Promise.all(files.map(async (f) => [f.name, await (await f.read()).text()]))).toEqual([
      ['01 Click.wav', 'hello'],
      ['a/é.txt', 'ünï'],
      ['empty', ''],
    ]);
  });

  it('reads zips that other tools compressed', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 9 });
    await writer.add('notes.txt', new TextReader('la '.repeat(1000)));
    const [file] = await readZip(await writer.close());
    expect(await file!.read().then((b) => b.text())).toBe('la '.repeat(1000));
  });

  it('notices damaged data', async () => {
    const zip = new Uint8Array(await (await zipOf({ x: 'hello' })).arrayBuffer());
    const at = zip.findIndex((_, i) => new TextDecoder().decode(zip.slice(i, i + 5)) === 'hello');
    zip[at] = 0;
    const [file] = await readZip(new Blob([zip]));
    await expect(file!.read()).rejects.toThrow();
  });

  it('rejects what is not a zip', async () => {
    await expect(readZip(new Blob(['not a zip']))).rejects.toThrow();
  });

  it('names stems by Track order', () => {
    expect(stemFileName(1, 'Guide: EN/FR')).toBe('02 Guide- EN-FR.wav');
  });
});
