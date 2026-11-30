import { describe, expect, it } from 'vitest';
import { type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import { idFactory } from '../domain/project';
import { createSet } from '../domain/set';
import { constantTempo } from '../domain/tempo';
import { problemText } from '../i18n/text';
import { exportProblems } from './checks';

const check = (actions: HistoryAction[], ready = (_: string) => true) => {
  const set = actions.reduce(historyReducer, initialHistory(createSet('set', 'Sunday', idFactory('t')))).present;
  return exportProblems(set, ready).map(problemText);
};

// A 120 bpm Song of 8 bars with one Section.
const insert = (songId: string, title: string, source: 'demo' | 'none' = 'demo'): HistoryAction => ({
  type: 'song/insert', songId, title, durationSec: 16, tempo: constantTempo(120), source: { kind: source }, idSeed: songId,
});
const mark = (songId: string): HistoryAction => ({ type: 'section/setType', songId, sectionId: `${songId}.0`, sectionType: 'verse' });

describe('exportProblems', () => {
  it('finds nothing in a ready Set', () => {
    expect(check([insert('A', 'Song 1'), mark('A')])).toEqual([]);
  });

  it('lists Songs with no marked Sections', () => {
    expect(check([insert('A', 'Song 1'), mark('A'), insert('B', 'Song 2')])).toEqual(['Song 2 · No Sections']);
  });

  it('lists recordings that are not loaded', () => {
    expect(check([insert('A', 'Song 1'), mark('A'), insert('B', 'Song 2', 'none'), mark('B')], (id) => id !== 'A')).toEqual(['Song 1 · Missing Recording']);
  });
});
