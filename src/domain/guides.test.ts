import { describe, expect, it } from 'vitest';
import { emptyArrangement, insertItem, newItem, updateItem } from './arrangement';
import { type GuideEvent, guideSchedule } from './guides';
import { droneRoot } from './keys';
import { projectArrangement } from './projection';
import { renameSection } from './song';
import { songWithSections } from './testing';

const base = songWithSections([['verse', 2], ['chorus', 2]]);
const song = renameSection(base, 's1', 'Chorus 2');
const arrangement = ['s0', 's1'].reduce((a, s, i) => insertItem(a, newItem(`i${i}`, s)), emptyArrangement());
const guide = (events: GuideEvent[]) =>
  events.flatMap((e) => (e.lane === 'guide' ? [[e.outBeat, e.sample.kind === 'section' ? e.sample.name : e.sample.kind === 'count' ? e.sample.n : e.sample.kind === 'name' ? e.sample.key : e.sample.cue]] : []));

describe('guide schedule', () => {
  it('counts into each Section: name on beat 1, then 2, 3, 4', () => {
    const events = guideSchedule(song, projectArrangement(song, arrangement));
    // pre-roll 0..4, Verse 4..12, Chorus 2 at 12 with its Count-In over beats 8..12.
    expect(guide(events)).toEqual([
      [0, 'Verse'], [1, 2], [2, 3], [3, 4],
      [8, 'Chorus 2'], [9, 2], [10, 3], [11, 4],
    ]);
  });

  it('says the name a bar early for a 2-bar Count-In', () => {
    const twoBar = updateItem(arrangement, 'i0', { countInBars: 2 });
    const events = guideSchedule(song, projectArrangement(song, { ...twoBar, defaultCountInBars: 0 }));
    expect(guide(events)).toEqual([[0, 'Verse'], [4, 1], [5, 2], [6, 3], [7, 4]]);
  });

  it('clicks every beat with an accent on each bar, and adds Dynamic Cues', () => {
    const withCue = { ...arrangement, items: arrangement.items.map((i, k) => (k === 1 ? { ...i, cues: [{ id: 'c', cue: 'all-in', atBeat: 4 }] } : i)) };
    const events = guideSchedule(song, projectArrangement(song, withCue));
    const clicks = events.filter((e) => e.lane === 'metronome');
    expect(clicks).toHaveLength(20);
    expect(clicks.filter((e) => e.lane === 'metronome' && e.accent).map((e) => (e as { outBeat: number }).outBeat)).toEqual([0, 4, 8, 12, 16]);
    expect(guide(events)).toContainEqual([16, 'all-in']);
  });

  it('holds a Drone in the Song key for the whole arrangement', () => {
    const events = guideSchedule({ ...song, key: 'Bbm' }, projectArrangement(song, arrangement));
    expect(events.find((e) => e.lane === 'drone')).toEqual({ lane: 'drone', startBeat: 0, endBeat: 20, root: 'A#' });
    expect(guideSchedule(song, projectArrangement(song, arrangement)).some((e) => e.lane === 'drone')).toBe(false);
  });

  it('reads key names in sharps, flats, and minor', () => {
    expect([droneRoot('G'), droneRoot('Db'), droneRoot('F#m'), droneRoot('H'), droneRoot(null)]).toEqual(['G', 'C#', 'F#', null, null]);
  });
});
