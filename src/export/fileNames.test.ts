import { describe, expect, it } from 'vitest';
import { type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import { idFactory } from '../domain/project';
import { createSet } from '../domain/set';
import { constantTempo, setTempoChange } from '../domain/tempo';
import { DEFAULT_STEM_PATTERN, STEM_NAME_PRESETS, type SetNameValues, safeFileName, setNameValues, stemFileNames, stemsZipName } from './fileNames';

const setOf = (actions: HistoryAction[]) => actions.reduce(historyReducer, initialHistory(createSet('set', 'Sunday AM', idFactory('t')))).present;
const insert = (songId: string, bpm: number, key: string | null): HistoryAction[] => [
  { type: 'song/insert', songId, title: songId, durationSec: 16, tempo: constantTempo(bpm), source: { kind: 'demo' }, idSeed: songId },
  { type: 'song/setKey', songId, key },
];
const NOW = new Date(2026, 10, 29, 9, 5);
const values: SetNameValues = { Set: 'Sunday AM', Tempo: '72 bpm', Key: 'G', Date: '2026-11-29', Time: '09.05' };
const tracks = [
  { number: 1, name: 'Audio' },
  { number: 2, name: 'Click' },
];

describe('stem file names', () => {
  it('default to Track number and name', () => {
    expect(stemFileNames(DEFAULT_STEM_PATTERN, tracks, values)).toEqual(['01 Audio.wav', '02 Click.wav']);
  });

  it('fill in every token, in any case', () => {
    expect(stemFileNames('{date} {Time} {SET} {Number} {Track} {Tempo} {Key}', [tracks[1]!], values)).toEqual(['2026-11-29 09.05 Sunday AM 02 Click 72 bpm G.wav']);
  });

  it('keep unknown tokens as typed', () => {
    expect(stemFileNames('{Track} {Song}', [tracks[0]!], values)).toEqual(['Audio {Song}.wav']);
  });

  it('leave out empty tokens with their separators', () => {
    const none = { ...values, Tempo: '', Key: '' };
    const pattern = STEM_NAME_PRESETS.find((p) => p.pattern.includes('{Tempo}'))!.pattern;
    expect(stemFileNames(pattern, [tracks[1]!], none)).toEqual(['Sunday AM - 02 Click.wav']);
    expect(stemFileNames('{Tempo}_{Track}_{Key}', [tracks[1]!], none)).toEqual(['Click.wav']);
  });

  it('fall back to the Track name when the pattern comes out empty', () => {
    expect(stemFileNames('{Key}', [tracks[1]!], { ...values, Key: '' })).toEqual(['Click.wav']);
    expect(stemFileNames('', [{ number: 1, name: '' }], values)).toEqual(['Track.wav']);
  });

  it('are made safe', () => {
    expect(stemFileNames(DEFAULT_STEM_PATTERN, [{ number: 3, name: 'Guide: EN/FR' }], values)).toEqual(['03 Guide- EN-FR.wav']);
    expect(stemFileNames('{Set} {Track}', [tracks[0]!], { ...values, Set: 'Service 12/1 "AM"' })).toEqual(['Service 12-1 -AM- Audio.wav']);
  });

  it('are unique, also when only the case differs', () => {
    const same = [
      { number: 1, name: 'Click' },
      { number: 2, name: 'click' },
      { number: 3, name: 'Click' },
    ];
    expect(stemFileNames('{Track}', same, values)).toEqual(['Click.wav', 'click 2.wav', 'Click 3.wav']);
    expect(stemFileNames('{Set}', tracks, values)).toEqual(['Sunday AM.wav', 'Sunday AM 2.wav']);
  });

  it('number Tracks with as many digits as the largest number needs', () => {
    expect(stemFileNames('{Number}', [{ number: 7, name: 'A' }, { number: 120, name: 'B' }], values)).toEqual(['007.wav', '120.wav']);
  });
});

describe('Set values for file names', () => {
  it('take the tempo and key of a single Song', () => {
    expect(setNameValues(setOf(insert('A', 72, 'G')), NOW)).toEqual({ Set: 'Sunday AM', Tempo: '72 bpm', Key: 'G', Date: '2026-11-29', Time: '09.05' });
  });

  it('take the tempo and key only when every Song agrees', () => {
    expect(setNameValues(setOf([...insert('A', 72, 'G'), ...insert('B', 72, 'G')]), NOW)).toMatchObject({ Tempo: '72 bpm', Key: 'G' });
    expect(setNameValues(setOf([...insert('A', 72, 'G'), ...insert('B', 120, 'Bb')]), NOW)).toMatchObject({ Tempo: '', Key: '' });
    expect(setNameValues(setOf([...insert('A', 72, 'G'), ...insert('B', 72, null)]), NOW)).toMatchObject({ Key: '' });
  });

  it('leave out the tempo of a Song with a tempo change', () => {
    const changed = setTempoChange(constantTempo(72), 16, 80, 4);
    expect(setNameValues(setOf([...insert('A', 72, 'G'), { type: 'song/setTempo', songId: 'A', tempo: changed }]), NOW).Tempo).toBe('');
  });

  it('use the Set’s own tempo and key while it has no Songs', () => {
    expect(setNameValues(setOf([{ type: 'set/setKey', key: 'D' }]), NOW)).toMatchObject({ Tempo: '120 bpm', Key: 'D' });
  });
});

describe('safe file names', () => {
  it('replace characters that file systems reject', () => {
    expect(safeFileName('a\\b/c:d*e?f"g<h>i|j\u0001k', 'x')).toBe('a-b-c-d-e-f-g-h-i-j-k');
  });

  it('drop trailing dots and spaces, and collapse white space', () => {
    expect(safeFileName('  Mix \t one.. ', 'x')).toBe('Mix one');
  });

  it('avoid names Windows reserves', () => {
    expect(safeFileName('Aux', 'x')).toBe('Aux_');
    expect(safeFileName('com1', 'x')).toBe('com1_');
    expect(safeFileName('Aux Pad', 'x')).toBe('Aux Pad');
  });

  it('cut long names short and fall back when empty', () => {
    expect(safeFileName('é'.repeat(300), 'x')).toHaveLength(120);
    expect(safeFileName(' ... ', 'Untitled')).toBe('Untitled');
  });

  it('name the zip after the Set', () => {
    expect(stemsZipName('Sunday 12/1')).toBe('Sunday 12-1 Stems.zip');
  });
});
