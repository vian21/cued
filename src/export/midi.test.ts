import { describe, expect, it } from 'vitest';
import { type History, type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import { idFactory } from '../domain/project';
import { createSet } from '../domain/set';
import { projectSet } from '../domain/setProjection';
import { type TempoMap, constantTempo } from '../domain/tempo';
import { PPQ, midiFileName, midiMeter, writeMidi } from './midi';

const run = (actions: HistoryAction[]): History => actions.reduce(historyReducer, initialHistory(createSet('set', 'Sunday', idFactory('t'))));

const sixEight: TempoMap = { originSec: 0, segments: [{ startBeat: 0, bpm: 180, beatsPerBar: 6, beatUnit: 8 }] };

/** A Song of one Verse; a 1-bar pre-roll comes before it. */
const verseSong = (id: string, tempo: TempoMap, durationSec: number): HistoryAction[] => [
  { type: 'song/insert', songId: id, title: id, durationSec, tempo, source: { kind: 'demo' }, idSeed: id.toLowerCase() },
  { type: 'section/setType', songId: id, sectionId: `${id.toLowerCase()}.0`, sectionType: 'verse' },
];

interface Parsed {
  format: number;
  tracks: number;
  ppq: number;
  events: Array<{ tick: number; type: number; data: number[] }>;
}

function readVlq(bytes: Uint8Array, at: number): [number, number] {
  let value = 0;
  let i = at;
  for (;;) {
    const b = bytes[i++]!;
    value = (value << 7) | (b & 0x7f);
    if (!(b & 0x80)) return [value, i];
  }
}

/** Parses the meta events of a one-track Standard MIDI File. */
function parse(bytes: Uint8Array): Parsed {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
  expect(ascii(0)).toBe('MThd');
  expect(ascii(14)).toBe('MTrk');
  const end = 22 + view.getUint32(18);
  expect(end).toBe(bytes.length);
  const events: Parsed['events'] = [];
  let i = 22;
  let tick = 0;
  while (i < end) {
    const [delta, a] = readVlq(bytes, i);
    tick += delta;
    expect(bytes[a]).toBe(0xff);
    const type = bytes[a + 1]!;
    const [length, b] = readVlq(bytes, a + 2);
    events.push({ tick, type, data: [...bytes.slice(b, b + length)] });
    i = b + length;
  }
  return { format: view.getUint16(8), tracks: view.getUint16(10), ppq: view.getUint16(12), events };
}

const of = (p: Parsed, type: number) => p.events.filter((e) => e.type === type);
const tempos = (p: Parsed) => of(p, 0x51).map((e) => [e.tick, (e.data[0]! << 16) | (e.data[1]! << 8) | e.data[2]!]);
const meters = (p: Parsed) => of(p, 0x58).map((e) => [e.tick, `${e.data[0]}/${2 ** e.data[1]!}`, e.data[2]]);
const markers = (p: Parsed) => of(p, 0x06).map((e) => [e.tick, new TextDecoder().decode(new Uint8Array(e.data))]);

describe('MIDI export', () => {
  it('writes the tempo, meter, and a marker per Song and Section at 120 bpm 4/4', () => {
    // A: 1-bar pre-roll + 8 bars at 120 = 36 beats. B: 1-bar pre-roll + 4 bars at 60 = 20 beats.
    const set = run([...verseSong('A', constantTempo(120), 16), ...verseSong('B', constantTempo(60), 16)]).present;
    const p = parse(writeMidi(set, projectSet(set)));
    expect([p.format, p.tracks, p.ppq]).toEqual([1, 1, 480]);
    expect(of(p, 0x03).map((e) => new TextDecoder().decode(new Uint8Array(e.data)))).toEqual(['Sunday']);
    expect(tempos(p)).toEqual([[0, 500_000], [36 * PPQ, 1_000_000]]);
    expect(meters(p)).toEqual([[0, '4/4', 24]]);
    expect(markers(p)).toEqual([[0, 'A'], [4 * PPQ, 'Verse'], [36 * PPQ, 'B'], [40 * PPQ, 'Verse']]);
    expect(of(p, 0x2f)).toEqual([{ tick: 56 * PPQ, type: 0x2f, data: [] }]);
  });

  it('counts eighth-note beats as half quarters in 6/8 and changes meter at the next Song', () => {
    // A in 6/8 at 180 eighths (2 s per bar): 6-beat pre-roll + 4 bars = 30 eighths = 15 quarters.
    const set = run([...verseSong('A', sixEight, 8), ...verseSong('B', constantTempo(120), 16)]).present;
    const p = parse(writeMidi(set, projectSet(set)));
    expect(tempos(p)).toEqual([[0, 666_667], [15 * PPQ, 500_000]]);
    expect(meters(p)).toEqual([[0, '6/8', 12], [15 * PPQ, '4/4', 24]]);
    expect(markers(p)).toEqual([[0, 'A'], [3 * PPQ, 'Verse'], [15 * PPQ, 'B'], [19 * PPQ, 'Verse']]);
  });

  it('writes a Gap in seconds as one bar at its own tempo', () => {
    const set = run([
      ...verseSong('A', constantTempo(120), 16),
      ...verseSong('B', constantTempo(120), 16),
      { type: 'song/setGap', songId: 'B', gap: { unit: 'sec', value: 4 } },
    ]).present;
    const p = parse(writeMidi(set, projectSet(set)));
    expect(tempos(p)).toEqual([[0, 500_000], [36 * PPQ, 1_000_000], [40 * PPQ, 500_000]]);
    expect(markers(p).slice(2)).toEqual([[40 * PPQ, 'B'], [44 * PPQ, 'Verse']]);
  });

  it('marks each item once, by Section Name, and leaves unmarked Sections out', () => {
    let h = run([
      ...verseSong('A', constantTempo(120), 16),
      { type: 'section/rename', songId: 'A', sectionId: 'a.0', name: 'Verse 1' },
      { type: 'song/insert', songId: 'B', title: 'B', durationSec: 8, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'b' },
    ]);
    const item = h.present.songs['A']!.arrangement.items[0]!.id;
    h = historyReducer(h, { type: 'item/update', songId: 'A', itemId: item, patch: { repeats: 2 } });
    const p = parse(writeMidi(h.present, projectSet(h.present)));
    // A: pre-roll + 2 × 8 bars = 68 beats.
    expect(markers(p)).toEqual([[0, 'A'], [4 * PPQ, 'Verse 1'], [68 * PPQ, 'B']]);
  });

  it('joins the Song and Section markers when a Song starts on its first Section', () => {
    const set = run([...verseSong('A', constantTempo(120), 16), { type: 'arrangement/setDefaultCountIn', songId: 'A', bars: 0 }]).present;
    expect(markers(parse(writeMidi(set, projectSet(set))))).toEqual([[0, 'A - Verse']]);
  });

  it('writes an empty Set at the Set tempo', () => {
    const set = createSet('s', 'Empty', idFactory('t'));
    const p = parse(writeMidi(set, projectSet(set)));
    expect([tempos(p), meters(p), markers(p)]).toEqual([[[0, 500_000]], [[0, '4/4', 24]], []]);
  });

  it('writes a fractional short bar in a finer note value', () => {
    expect(midiMeter({ startBeat: 0, bpm: 120, beatsPerBar: 1.5 })).toEqual({ numerator: 3, denominator: 8 });
    expect(midiMeter({ startBeat: 0, bpm: 120, beatsPerBar: 2, beatUnit: 8 })).toEqual({ numerator: 2, denominator: 8 });
  });

  it('names the file after the Set', () => {
    expect(midiFileName('Sunday: 9am')).toBe('Sunday- 9am.mid');
  });
});
