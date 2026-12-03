import { describe, expect, it } from 'vitest';
import { type History, type HistoryAction, historyReducer, initialHistory } from './history';
import { projectDroneRegions } from './drone';
import { idFactory } from './project';
import { projectArrangement } from './projection';
import { type SetDoc, type SongDoc, createSet, normalizeSet } from './set';
import { constantTempo } from './tempo';

const run = (actions: HistoryAction[], h: History = initialHistory(createSet('set', 'Sunday', idFactory('t')))) => actions.reduce(historyReducer, h);

// A Song without a recording: a 4-bar Chorus (beats 0..16), then 4 unmarked bars.
const blank = run([
  { type: 'song/create', songId: 'N', title: 'New', bars: 8, tempo: constantTempo(100), key: 'C', idSeed: 'n' },
  { type: 'section/mark', songId: 'N', beat: 0, bars: 4, sectionType: 'chorus', idSeed: 'm' },
]);
const doc = (h: History) => h.present.songs['N']!;
const chorusItem = doc(blank).arrangement.items[0]!;
const sections = (h: History) => doc(h).song.sections.map((s) => [s.type, s.startBeat]);
const itemSections = (h: History) => doc(h).arrangement.items.map((i) => i.sectionId);

describe('copies in a Song without a recording', () => {
  it('plays a duplicate from a new Section after the original', () => {
    const h = run([{ type: 'item/duplicate', songId: 'N', itemId: chorusItem.id, toIndex: 1, idSeed: 'd' }], blank);
    expect(sections(h)).toEqual([['chorus', 0], ['chorus', 16], [null, 32]]);
    expect(new Set(itemSections(h)).size).toBe(3);
    expect(doc(h).song.endBeat).toBe(48);
  });

  it('keeps the copy separate: resizing it leaves the original alone', () => {
    const h = run([{ type: 'item/duplicate', songId: 'N', itemId: chorusItem.id, toIndex: 1, idSeed: 'd' }], blank);
    const copy = doc(h).arrangement.items[1]!.sectionId;
    const edited = run([{ type: 'section/edit', songId: 'N', sectionId: copy, name: 'Chorus (key up)', sectionType: 'chorus', bars: 6, idSeed: 'e' }], h);
    expect(doc(edited).song.sections.map((s) => [s.name, s.startBeat])).toEqual([['Chorus', 0], ['Chorus (key up)', 16], ['', 40]]);
  });

  it('inserts the copy into the Drone: what plays there stretches over it, and later Drones move later', () => {
    const keys = (x: History) => doc(x).song.droneRegions!.map((r) => [r.startBeat, r.endBeat, r.key]);
    const repeat = (x: History) => run([{ type: 'item/duplicate', songId: 'N', itemId: chorusItem.id, toIndex: 1, idSeed: 'd' }], x);
    // A key change right after the Chorus (beat 16): the copy plays the Chorus's Drone, and the change follows it.
    const after = run([{ type: 'song/addDroneRegion', songId: 'N', beat: 16, key: 'Eb', idSeed: 'r' }], blank);
    expect(keys(repeat(after))).toEqual([[0, 32, null], [32, 48, 'Eb']]);
    // A key change inside the Chorus (beat 12): nothing is copied, so no slivers; Eb plays on over the copy.
    const inside = run([{ type: 'song/addDroneRegion', songId: 'N', beat: 12, key: 'Eb', idSeed: 'r' }], blank);
    expect(keys(repeat(inside))).toEqual([[0, 12, null], [12, 48, 'Eb']]);
  });

  it('puts the bars of a copy where its item goes, taking the Drone playing there', () => {
    // Eb over the unmarked bars after the Chorus.
    const eb = run([{ type: 'song/addDroneRegion', songId: 'N', beat: 16, key: 'Eb', idSeed: 'r' }], blank);
    const keys = (x: History) => doc(x).song.droneRegions!.map((r) => [r.startBeat, r.endBeat, r.key]);
    const order = (x: History) => doc(x).arrangement.items.map((i) => doc(x).song.sections.find((s) => s.id === i.sectionId)!.startBeat);
    // A Chorus added at the end plays the last bars, in Eb; the Chorus at the start keeps its Drone.
    const atEnd = run([{ type: 'item/insert', songId: 'N', sectionId: chorusItem.sectionId, index: 2, idSeed: 'i' }], eb);
    expect(order(atEnd)).toEqual([0, 16, 32]);
    expect(keys(atEnd)).toEqual([[0, 16, null], [16, 48, 'Eb']]);
    // Copied to the start: its bars come first, in the first Drone.
    const atStart = run([{ type: 'item/duplicate', songId: 'N', itemId: chorusItem.id, toIndex: 0, idSeed: 'd' }], eb);
    expect(order(atStart)).toEqual([0, 16, 32]);
    expect(keys(atStart)).toEqual([[0, 32, null], [32, 48, 'Eb']]);
  });

  it('repeats with a copy, and plays an already played Section from a copy', () => {
    const inserted = run([{ type: 'item/insert', songId: 'N', sectionId: chorusItem.sectionId, index: 1, idSeed: 'i' }], blank);
    expect(new Set(itemSections(inserted)).size).toBe(3);
    // Repeat counts do not apply: items play once.
    const repeated = run([{ type: 'item/update', songId: 'N', itemId: chorusItem.id, patch: { repeats: 3 } }], blank);
    expect(doc(repeated).arrangement.items[0]!.repeats).toBe(1);
  });
});

describe('copies in a Song with a recording', () => {
  it('replay the same Section', () => {
    const h = run([
      { type: 'song/insert', songId: 'A', title: 'A', durationSec: 16, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'a' },
      { type: 'item/duplicate', songId: 'A', itemId: 'a.1', toIndex: 1, idSeed: 'd' },
      { type: 'item/update', songId: 'A', itemId: 'a.1', patch: { repeats: 2 } },
    ]);
    const a = h.present.songs['A']!;
    expect(a.song.sections).toHaveLength(1);
    expect(a.arrangement.items.map((i) => [i.sectionId, i.repeats])).toEqual([['a.0', 2], ['a.0', 1]]);
  });
});

describe('opening a Set whose Song without a recording shares bars', () => {
  // As saved before: the Chorus played by two items, the second twice, with a cue in its second pass.
  const saved: SongDoc = {
    ...doc(blank),
    song: { ...doc(blank).song, droneRegions: [{ id: 'r', startBeat: 0, endBeat: 8, key: 'D' }] },
    arrangement: {
      ...doc(blank).arrangement,
      items: [
        { ...chorusItem, id: 'x' },
        { ...chorusItem, id: 'y', repeats: 2, cues: [{ id: 'k', cue: 'key-change-up', atBeat: 20 }] },
      ],
    },
  };
  const set: SetDoc = { ...blank.present, songs: { N: saved } };
  const opened = normalizeSet(set).songs['N']!;
  const drones = (d: SongDoc) => projectDroneRegions(d.song, projectArrangement(d.song, d.arrangement)).map((s) => [s.startBeat, s.endBeat, s.root]);

  it('gives each play bars of its own, one item per pass', () => {
    expect(opened.arrangement.items.map((i) => i.repeats)).toEqual([1, 1, 1]);
    expect(new Set(opened.arrangement.items.map((i) => i.sectionId)).size).toBe(3);
    // The cue in the second pass moves to that pass's item.
    expect(opened.arrangement.items.map((i) => i.cues.map((c) => c.atBeat))).toEqual([[], [], [4]]);
  });

  it('sounds the same', () => {
    expect(projectArrangement(opened.song, opened.arrangement).totalBeats).toBe(projectArrangement(saved.song, saved.arrangement).totalBeats);
    expect(drones(opened)).toEqual(drones(saved));
  });

  it('leaves Songs that share nothing as they are', () => {
    expect(normalizeSet(blank.present)).toBe(blank.present);
  });
});
