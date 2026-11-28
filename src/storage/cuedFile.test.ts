import { describe, expect, it } from 'vitest';
import { type Action, idFactory, reduce } from '../domain/project';
import { type SetDoc, createSet } from '../domain/set';
import { constantTempo } from '../domain/tempo';
import { blobEntry, buildZip, crc32, readZip, readZipFile } from '../export/zip';
import { asNewSet, cuedFileName, packSet, unpackSet } from './cuedFile';

/** A Set with a recording split into two Songs (one shared audio id), a Song without a recording, and a demo Song. */
function sundaySet(): SetDoc {
  let set = createSet('set1', 'Sunday', idFactory('t'));
  const actions: Action[] = [
    { type: 'song/insert', songId: 'rec', title: 'Medley', durationSec: 32, tempo: constantTempo(120), source: { kind: 'file', fileName: 'medley.wav' }, idSeed: 'a' },
    { type: 'song/split', songId: 'rec', beat: 32, newSongId: 'rec2', idSeed: 'b' },
    { type: 'song/create', songId: 'blank', title: 'Sing Along', bars: 8, tempo: constantTempo(90), key: 'G', idSeed: 'c' },
    { type: 'song/insert', songId: 'demo', title: 'Demo', durationSec: 16, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'd' },
    { type: 'song/setGap', songId: 'blank', gap: { unit: 'sec', value: 3 } },
  ];
  for (const a of actions) set = reduce(set, a).state;
  return set;
}

const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const view = { pxPerBeat: 12, mix: { t1: { volume: 0.5, pan: 0, mute: true, solo: false } } };

describe('.cued files', () => {
  it('has the fixture this suite relies on', () => {
    const set = sundaySet();
    expect(set.songs['rec']!.song.audioId).toBe('rec');
    expect(set.songs['rec2']!.song.audioId).toBe('rec');
    expect(set.songs['blank']!.song.audioId).toBeNull();
  });

  it('round-trips the Set, its view, and each recording once', async () => {
    const doc = sundaySet();
    const recording = new Blob([new Uint8Array([1, 2, 3, 4, 5])]);
    const file = await packSet({ doc, view, audio: new Map([['rec', recording], ['unused', new Blob(['x'])]]) });

    expect((await readZip(file)).map((f) => f.name)).toEqual(['cued.json', 'set.json', 'view.json', 'audio/rec']);
    const back = await unpackSet(file);
    expect(back.doc).toEqual(doc);
    expect(back.view).toEqual(view);
    expect([...back.audio.keys()]).toEqual(['rec']);
    expect(await bytes(back.audio.get('rec')!)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });

  it('leaves out a view that was never saved and a recording that is not on this computer', async () => {
    const doc = sundaySet();
    const back = await unpackSet(await packSet({ doc, view: null, audio: new Map() }));
    expect(back.view).toBeNull();
    expect(back.audio.size).toBe(0);
    expect(back.doc).toEqual(doc);
  });

  it('opens as a new Set with new audio ids, still shared by split Songs', async () => {
    const doc = sundaySet();
    const packed = await unpackSet(await packSet({ doc, view, audio: new Map([['rec', new Blob(['abc'])]]) }));
    let n = 0;
    const copy = asNewSet(packed, () => `new${n++}`);
    expect(copy.doc.id).toBe('new2');
    expect(copy.doc.title).toBe('Sunday');
    expect(copy.doc.songs['rec']!.song.audioId).toBe('new0');
    expect(copy.doc.songs['rec2']!.song.audioId).toBe('new0');
    expect(copy.doc.songs['blank']!.song.audioId).toBeNull();
    expect(copy.doc.songs['demo']!.song.audioId).toBe('new1');
    expect([...copy.audio.keys()]).toEqual(['new0']);
    expect(copy.doc.order).toEqual(doc.order);
    expect(copy.doc.tracks).toEqual(doc.tracks);
    expect(copy.view).toEqual(view);
  });

  it('rejects files that are not .cued files', async () => {
    await expect(unpackSet(new Blob(['not a zip']))).rejects.toThrow('This is not a Cued file.');
    const other = buildZip([await blobEntry('readme.txt', new Blob(['hi']))]);
    await expect(unpackSet(other)).rejects.toThrow('This is not a Cued file.');
  });

  it('rejects files from a newer version', async () => {
    const zip = buildZip([await blobEntry('cued.json', new Blob([JSON.stringify({ format: 'cued', version: 99 })]))]);
    await expect(unpackSet(zip)).rejects.toThrow('newer version');
  });

  it('names the file after the Set', () => {
    expect(cuedFileName('Sunday 12/1: AM')).toBe('Sunday 12-1- AM.cued');
    expect(cuedFileName('  ')).toBe('Untitled Set.cued');
  });
});

describe('zip reader', () => {
  it('reads back what buildZip stores', async () => {
    const data = new TextEncoder().encode('hello');
    const files = await readZip(buildZip([await blobEntry('a/é.txt', new Blob([data])), await blobEntry('empty', new Blob([]))]));
    expect(files.map((f) => [f.name, f.data.size, f.crc])).toEqual([['a/é.txt', 5, crc32(data)], ['empty', 0, 0]]);
    expect(await readZipFile(files[0]!)).toEqual(data);
  });

  it('rejects compressed entries', async () => {
    const zip = await bytes(buildZip([await blobEntry('x', new Blob(['hello']))]));
    const dir = zip.length - 22 - 46 - 1;
    new DataView(zip.buffer).setUint16(dir + 10, 8, true); // deflate
    await expect(readZip(new Blob([zip]))).rejects.toThrow('compressed');
  });

  it('notices damaged data', async () => {
    const zip = await bytes(buildZip([await blobEntry('x', new Blob(['hello']))]));
    zip[30 + 1] = 0;
    const [file] = await readZip(new Blob([zip]));
    await expect(readZipFile(file!)).rejects.toThrow('damaged');
  });
});
