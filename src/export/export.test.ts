import { describe, expect, it } from 'vitest';
import { renderStems, stemFileName } from './stems';
import { encodePcm, wavHeader } from './wav';
import { buildZip, crc32, fileEntry } from './zip';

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
  it('computes CRC-32 in pieces', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
    expect(crc32(bytes.slice(4), crc32(bytes.slice(0, 4)))).toBe(0xcbf43926);
  });

  it('stores files with a central directory', async () => {
    const data = new TextEncoder().encode('hello');
    const zip = new Uint8Array(await buildZip([{ name: '01 Click.wav', parts: [data], size: 5, crc: crc32(data) }]).arrayBuffer());
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(new TextDecoder().decode(zip.slice(30 + 12, 30 + 12 + 5))).toBe('hello');
    const end = zip.length - 22;
    expect([view.getUint32(end, true), view.getUint16(end + 10, true), view.getUint32(end + 16, true)]).toEqual([0x06054b50, 1, 30 + 12 + 5]);
  });

  it('names stems by Track order', () => {
    expect(stemFileName(1, 'Guide: EN/FR')).toBe('02 Guide- EN-FR.wav');
  });

  it('zips extra files after the stems', async () => {
    const mid = new TextEncoder().encode('MThd');
    const zip = await renderStems({
      plan: { slices: [], hits: [], drones: [], durationSec: 0 },
      tracks: [],
      recordings: new Map(),
      loadSample: async () => null,
      options: { sampleRate: 44100, bitDepth: 16 },
      extras: [fileEntry('Sunday.mid', mid)],
    });
    const bytes = new Uint8Array(await zip.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(30, 30 + 10 + 4))).toBe('Sunday.midMThd');
  });
});
