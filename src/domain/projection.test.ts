import { describe, expect, it } from 'vitest';
import { emptyArrangement, insertItem, newItem, updateItem } from './arrangement';
import { projectArrangement } from './projection';
import { moveCut } from './song';
import { beatToSec, setTempoChange, constantTempo } from './tempo';
import { songWithSections } from './testing';

const song = songWithSections([['verse', 8], ['chorus', 8], ['verse', 8], ['bridge', 4]]);
const build = (...ids: string[]) => ids.reduce((a, s, i) => insertItem(a, newItem(`i${i}`, s)), emptyArrangement());

describe('arrangement projection', () => {
  it('expands repeats back to back after a pre-roll for the first Count-In', () => {
    let arrangement = build('s0', 's1', 's2', 's3', 's1');
    arrangement = updateItem(arrangement, 'i4', { repeats: 2 });
    const p = projectArrangement(song, arrangement);

    expect(p.placements.map((x) => [x.kind, x.sectionId, x.outStartBeat, x.lengthBeats])).toEqual([
      ['pre-roll', null, 0, 4],
      ['audio', 's0', 4, 32],
      ['audio', 's1', 36, 32],
      ['audio', 's2', 68, 32],
      ['audio', 's3', 100, 16],
      ['audio', 's1', 116, 32],
      ['audio', 's1', 148, 32],
    ]);
    expect(p.totalBeats).toBe(180);
    expect(p.tempo.segments).toEqual([{ startBeat: 0, bpm: 120, beatsPerBar: 4 }]);
  });

  it('adds a Section Extension after the last repeat, with no audio', () => {
    const arrangement = updateItem(build('s1'), 'i0', { repeats: 2, extensionBars: 8, countInBars: 0 });
    const p = projectArrangement(song, arrangement);
    expect(p.placements.map((x) => [x.kind, x.outStartBeat, x.lengthBeats, x.sourceStartBeat])).toEqual([
      ['audio', 0, 32, 32],
      ['audio', 32, 32, 32],
      ['extension', 64, 32, null],
    ]);
  });

  it('places Count-Ins in the bars just before each item', () => {
    let arrangement = build('s0', 's1');
    arrangement = updateItem(arrangement, 'i0', { countInBars: 2 });
    const p = projectArrangement(song, arrangement);
    expect(p.countIns.map((c) => [c.itemId, c.outStartBeat, c.lengthBeats])).toEqual([
      ['i0', 0, 8],
      ['i1', 36, 4],
    ]);
  });

  it('keeps bar lines with the music around a pickup cut', () => {
    // The Chorus starts one beat early (a pickup on beat 4).
    const pickup = moveCut(song, 's1', 31);
    const p = projectArrangement(pickup, { ...build('s1', 's0'), defaultCountInBars: 0 });
    // Chorus = a 1-beat pickup + 8 full bars. Verse = 7 full bars + 3 beats.
    expect(p.tempo.segments).toEqual([
      { startBeat: 0, bpm: 120, beatsPerBar: 1 },
      { startBeat: 1, bpm: 120, beatsPerBar: 4 },
      { startBeat: 61, bpm: 120, beatsPerBar: 3 },
    ]);
  });

  it('joins two short bars that add up to a full bar', () => {
    // Source order with a pickup: Verse ends after 3 beats of its last bar, Chorus starts with 1 beat.
    const pickup = moveCut(song, 's1', 31);
    const p = projectArrangement(pickup, { ...build('s0', 's1'), defaultCountInBars: 0 });
    expect(p.tempo.segments).toEqual([{ startBeat: 0, bpm: 120, beatsPerBar: 4 }]);
  });

  it('carries tempo changes from the source into the output', () => {
    const tempo = setTempoChange(constantTempo(120), 32, 90, 4);
    const s = songWithSections([['verse', 8], ['chorus', 8]], tempo);
    const p = projectArrangement(s, { ...build('s1', 's0'), defaultCountInBars: 0 });
    expect(p.tempo.segments.map((x) => [x.startBeat, x.bpm])).toEqual([
      [0, 90],
      [32, 120],
    ]);
    expect(beatToSec(p.tempo, 32)).toBeCloseTo((32 * 60) / 90);
  });

  it('is empty for an empty Arrangement', () => {
    const p = projectArrangement(song, emptyArrangement());
    expect(p.placements).toEqual([]);
    expect(p.totalBeats).toBe(0);
    expect(p.tempo.segments).toHaveLength(1);
  });
});
