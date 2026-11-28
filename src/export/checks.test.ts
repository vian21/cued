import { describe, expect, it } from 'vitest';
import { type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import { idFactory } from '../domain/project';
import { createSet } from '../domain/set';
import { projectSet } from '../domain/setProjection';
import { constantTempo } from '../domain/tempo';
import { type GuideSamples, exportProblems, languageName, problemLabel } from './checks';

const setOf = (actions: HistoryAction[]) => actions.reduce(historyReducer, initialHistory(createSet('set', 'Sunday', idFactory('t')))).present;
const check = (actions: HistoryAction[], library: GuideSamples | null, ready = (_: string) => true) => {
  const set = setOf(actions);
  return exportProblems(set, projectSet(set), library, ready).map(problemLabel);
};

const library: GuideSamples = {
  guides: {
    en: { sections: { verse: 'en/verse.wav', chorus: 'en/chorus.wav', 'chorus-2': 'en/chorus-2.wav' } },
    fr: { label: 'Français', sections: { verse: 'fr/verse.wav' } },
  },
};

// A 120 bpm Song of 8 bars (2 s per bar) with one Section.
const insert = (songId: string, title: string, source: 'demo' | 'none' = 'demo'): HistoryAction => ({
  type: 'song/insert', songId, title, durationSec: 16, tempo: constantTempo(120), source: { kind: source }, idSeed: songId,
});
const mark = (songId: string, sectionType: 'verse' | 'chorus' | 'vamp'): HistoryAction => ({ type: 'section/setType', songId, sectionId: `${songId}.0`, sectionType });

describe('exportProblems', () => {
  it('finds nothing in a ready Set', () => {
    expect(check([insert('A', 'Song 1'), mark('A', 'verse')], library)).toEqual([]);
  });

  it('lists Songs with no marked Sections', () => {
    expect(check([insert('A', 'Song 1'), mark('A', 'verse'), insert('B', 'Song 2')], library)).toEqual(['Song 2 · No Sections']);
  });

  it('lists recordings that are not loaded', () => {
    expect(check([insert('A', 'Song 1'), mark('A', 'verse'), insert('B', 'Song 2', 'none'), mark('B', 'verse')], library, (id) => id !== 'A')).toEqual([
      'Song 1 · Missing Recording',
    ]);
  });

  it('lists Count-Ins with no sample in a Guide Track’s language, once per Section', () => {
    const actions: HistoryAction[] = [
      insert('A', 'Demo Song'),
      mark('A', 'vamp'),
      { type: 'item/duplicate', songId: 'A', itemId: 'A.1', toIndex: 1, idSeed: 'dup' },
    ];
    expect(projectSet(setOf(actions)).countIns).toHaveLength(2);
    expect(check(actions, library)).toEqual(['Demo Song · Vamp · No English Sample']);

    const withFrench: HistoryAction[] = [...actions, { type: 'track/add', kind: 'guide', idSeed: 'g' }];
    const set = setOf(withFrench);
    const fr = set.tracks.filter((t) => t.kind === 'guide')[1]!;
    const final = [...withFrench, { type: 'track/update', trackId: fr.id, patch: { language: 'fr' } } as HistoryAction];
    expect(check(final, library)).toEqual(['Demo Song · Vamp · No English Sample', 'Demo Song · Vamp · No Français Sample']);
  });

  it('matches by Section Name, then by type, like the plan', () => {
    const guide = setOf([]).tracks.find((t) => t.kind === 'guide')!;
    const french: HistoryAction = { type: 'track/update', trackId: guide.id, patch: { language: 'fr' } };
    const chorus2 = (lang: HistoryAction[]) => [insert('A', 'Song 1'), mark('A', 'chorus'), { type: 'section/rename', songId: 'A', sectionId: 'A.0', name: 'Chorus 2' } as HistoryAction, ...lang];
    expect(check(chorus2([]), library)).toEqual([]);
    expect(check(chorus2([french]), library)).toEqual(['Song 1 · Chorus 2 · No Français Sample']);
  });

  it('skips Guide Vocal samples until the library is loaded, and Count-Ins that are off', () => {
    expect(check([insert('A', 'Song 1'), mark('A', 'vamp')], null)).toEqual([]);
    expect(check([insert('A', 'Song 1'), mark('A', 'vamp'), { type: 'arrangement/setDefaultCountIn', songId: 'A', bars: 0 }], library)).toEqual([]);
  });

  it('names languages in English', () => {
    expect([languageName('fr'), languageName('en')]).toEqual(['French', 'English']);
  });
});
