import { describe, expect, it } from 'vitest';
import {
  addCut,
  createSong,
  moveCut,
  removeCut,
  renameSection,
  sectionEndBeat,
  setSectionType,
  setSongTempo,
} from './song';
import { constantTempo } from './tempo';
import { songWithSections } from './testing';

describe('song structure', () => {
  it('starts as one Section covering the whole Song', () => {
    const song = createSong({ id: 'x', title: 'x', durationSec: 63, tempo: constantTempo(120, 4, 1), firstSectionId: 'a' });
    expect(song.startBeat).toBe(-2); // half a bar of audio before bar 1
    expect(song.endBeat).toBe(124);
    expect(song.sections).toHaveLength(1);
    expect(song.sections[0]!.startBeat).toBe(-2);
  });

  it('splits at a cut, with the left half keeping its id', () => {
    const song = songWithSections([['verse', 8]]);
    const split = addCut(song, 16, 'new')!;
    expect(split.leftId).toBe('s0');
    expect(split.song.sections.map((s) => [s.id, s.startBeat])).toEqual([
      ['s0', 0],
      ['new', 16],
    ]);
    expect(split.song.sections[1]!.type).toBe('verse');
  });

  it('rejects cuts on an existing boundary or outside the Song', () => {
    const song = songWithSections([['verse', 4], ['chorus', 4]]);
    expect(addCut(song, 16, 'n')).toBeNull();
    expect(addCut(song, 0, 'n')).toBeNull();
    expect(addCut(song, 40, 'n')).toBeNull();
  });

  it('moves a cut but never across a neighbour', () => {
    const song = songWithSections([['verse', 4], ['chorus', 4], ['bridge', 4]]);
    expect(moveCut(song, 's1', 20).sections[1]!.startBeat).toBe(20);
    expect(moveCut(song, 's1', 999).sections[1]!.startBeat).toBe(31);
    expect(moveCut(song, 's1', -5).sections[1]!.startBeat).toBe(1);
    expect(moveCut(song, 's0', 3)).toBe(song); // Song start is fixed
  });

  it('merges into the previous Section when a cut is removed', () => {
    const song = songWithSections([['verse', 4], ['chorus', 4]]);
    const merge = removeCut(song, 's1')!;
    expect(merge.keptId).toBe('s0');
    expect(merge.song.sections).toHaveLength(1);
    expect(sectionEndBeat(merge.song, 0)).toBe(32);
    expect(removeCut(song, 's0')).toBeNull();
  });

  it('keeps a default name in step with the type, but not a custom one', () => {
    let song = songWithSections([['verse', 4]]);
    song = setSectionType(song, 's0', 'chorus');
    expect(song.sections[0]!.name).toBe('Chorus');
    song = renameSection(song, 's0', 'Chorus 2');
    song = setSectionType(song, 's0', 'bridge');
    expect(song.sections[0]!.name).toBe('Chorus 2');
    expect(renameSection(song, 's0', '  ').sections[0]!.name).toBe('Bridge');
  });

  it('keeps cuts at the same audio positions when the tempo is corrected', () => {
    const song = songWithSections([['verse', 4], ['chorus', 4]]); // cut at beat 16 = 8 s
    const { song: next, merges } = setSongTempo(song, constantTempo(60));
    expect(merges).toEqual([]);
    expect(next.sections[1]!.startBeat).toBe(8); // 8 s at 60 bpm
    expect(next.endBeat).toBe(16);
  });

  it('reports Sections merged away when a tempo change squeezes them out', () => {
    const song = addCut(songWithSections([['verse', 4]]), 1, 'tiny')!.song; // cut at beat 1 = 0.5 s
    expect(setSongTempo(song, constantTempo(60)).merges).toEqual([]); // 0.5 s → beat 0.5 → rounds to 1
    expect(setSongTempo(song, constantTempo(30)).merges).toEqual([{ keptId: 's0', removedId: 'tiny' }]); // → beat 0
  });
});
