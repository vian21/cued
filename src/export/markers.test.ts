import { describe, expect, it } from 'vitest';
import { type History, type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import { idFactory } from '../domain/project';
import { createSet } from '../domain/set';
import { projectSet } from '../domain/setProjection';
import { type TempoMap, constantTempo } from '../domain/tempo';
import { exportMarkers } from './markers';

const run = (actions: HistoryAction[]): History => actions.reduce(historyReducer, initialHistory(createSet('set', 'Sunday', idFactory('t'))));

/** A Song of one Verse; a 1-bar pre-roll comes before it. */
const verseSong = (id: string, tempo: TempoMap, durationSec: number): HistoryAction[] => [
  { type: 'song/insert', songId: id, title: id, durationSec, tempo, source: { kind: 'demo' }, idSeed: id.toLowerCase() },
  { type: 'section/setType', songId: id, sectionId: `${id.toLowerCase()}.0`, sectionType: 'verse' },
];

const markersOf = (h: History) => exportMarkers(h.present, projectSet(h.present)).map((m) => [m.beat, m.name]);

describe('export markers', () => {
  it('marks each Song by title and each marked Section after its pre-roll', () => {
    // A: 1-bar pre-roll + 8 bars at 120 = 36 beats.
    expect(markersOf(run([...verseSong('A', constantTempo(120), 16), ...verseSong('B', constantTempo(60), 16)]))).toEqual([
      [0, 'A'],
      [4, 'Verse'],
      [36, 'B'],
      [40, 'Verse'],
    ]);
  });

  it('marks each item once, by Section Name, and leaves unmarked Sections out', () => {
    let h = run([
      ...verseSong('A', constantTempo(120), 16),
      { type: 'section/rename', songId: 'A', sectionId: 'a.0', name: 'Verse 1' },
      { type: 'song/insert', songId: 'B', title: 'B', durationSec: 8, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'b' },
    ]);
    const item = h.present.songs['A']!.arrangement.items[0]!.id;
    h = historyReducer(h, { type: 'item/update', songId: 'A', itemId: item, patch: { repeats: 2 } });
    // A: pre-roll + 2 × 8 bars = 68 beats.
    expect(markersOf(h)).toEqual([
      [0, 'A'],
      [4, 'Verse 1'],
      [68, 'B'],
    ]);
  });

  it('joins the Song and Section markers when a Song starts on its first Section', () => {
    expect(markersOf(run([...verseSong('A', constantTempo(120), 16), { type: 'arrangement/setDefaultCountIn', songId: 'A', bars: 0 }]))).toEqual([[0, 'A - Verse']]);
  });

  it('has none in an empty Set', () => {
    expect(markersOf(run([]))).toEqual([]);
  });
});
