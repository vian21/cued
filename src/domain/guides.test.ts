import { describe, expect, it } from 'vitest';
import { emptyArrangement, insertItem, newItem, updateItem } from './arrangement';
import { type GuideEvent, guideSchedule, setGuideSchedule } from './guides';
import { droneRoot } from './keys';
import { projectArrangement } from './projection';
import { parseAccents } from './meter';
import { idFactory } from './project';
import { createSet } from './set';
import { projectSet } from './setProjection';
import { addCut, createSong, renameSection, setSectionType } from './song';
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

  it('counts every beat of the bar in 3/4 and 6/8', () => {
    const counts = (beatsPerBar: number, beatUnit?: number) => {
      const tempo = { originSec: 0, segments: [{ startBeat: 0, bpm: 120, beatsPerBar, ...(beatUnit ? { beatUnit } : {}) }] };
      const s = songWithSections([['verse', 2], ['chorus', 2]], tempo);
      return guide(guideSchedule(s, projectArrangement(s, arrangement)));
    };
    expect(counts(3).slice(0, 3)).toEqual([[0, 'Verse'], [1, 2], [2, 3]]);
    expect(counts(6, 8).slice(0, 6)).toEqual([[0, 'Verse'], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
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

  it('says a Key Change Dynamic Cue in its bar, then counts 1, 2, 3, 4 in the next', () => {
    const at = (cue: string, atBeat: number) => ({
      ...arrangement,
      items: arrangement.items.map((i, k) => (k === 1 ? { ...i, cues: [{ id: 'c', cue, atBeat }] } : i)),
    });
    const after = (a: typeof arrangement) => guide(guideSchedule(song, projectArrangement(song, a))).filter(([beat]) => (beat as number) >= 12);
    // Chorus 2 plays 12..20.
    expect(after(at('key-change-up', 0))).toEqual([[12, 'key-change-up'], [16, 1], [17, 2], [18, 3], [19, 4]]);
    // Placed mid-bar, it still counts the whole next bar.
    expect(after(at('key-change-down', 2))).toEqual([[14, 'key-change-down'], [16, 1], [17, 2], [18, 3], [19, 4]]);
    // Other Dynamic Cues do not count.
    expect(after(at('all-in', 0))).toEqual([[12, 'all-in']]);
  });

  it('holds a Drone in the Song key for the whole arrangement', () => {
    const events = guideSchedule({ ...song, key: 'Bbm' }, projectArrangement(song, arrangement));
    expect(events.find((e) => e.lane === 'drone')).toEqual({ lane: 'drone', startBeat: 0, endBeat: 20, root: 'A#' });
    expect(guideSchedule(song, projectArrangement(song, arrangement)).some((e) => e.lane === 'drone')).toBe(false);
  });

  it('changes Drone key where a region says so', () => {
    const twoKeys = {
      ...song,
      key: 'G',
      droneRegions: [
        { id: 'a', startBeat: 0, endBeat: 8, key: 'G' },
        { id: 'b', startBeat: 8, endBeat: 16, key: 'Bb' },
      ],
    };
    const drones = guideSchedule(twoKeys, projectArrangement(twoKeys, arrangement)).filter((e) => e.lane === 'drone');
    expect(drones).toEqual([
      { lane: 'drone', startBeat: 0, endBeat: 12, root: 'G' },
      { lane: 'drone', startBeat: 12, endBeat: 20, root: 'A#' },
    ]);
  });

  it('plays back-to-back regions in the same key as one pad', () => {
    const sameKey = {
      ...song,
      key: 'G',
      droneRegions: [
        { id: 'a', startBeat: 0, endBeat: 8, key: null },
        { id: 'b', startBeat: 8, endBeat: 16, key: 'G' },
      ],
    };
    const drones = guideSchedule(sameKey, projectArrangement(sameKey, arrangement)).filter((e) => e.lane === 'drone');
    expect(drones).toEqual([{ lane: 'drone', startBeat: 0, endBeat: 20, root: 'G' }]);
  });

  it('reads key names in sharps, flats, and minor', () => {
    expect([droneRoot('G'), droneRoot('Db'), droneRoot('F#m'), droneRoot('H'), droneRoot(null)]).toEqual(['G', 'C#', 'F#', null, null]);
  });
});

describe('meter accents', () => {
  const clicks = (events: GuideEvent[], to = 8) => events.flatMap((e) => (e.lane === 'metronome' && e.outBeat < to ? [[e.outBeat, e.accent ? 'x' : '.']] : []));

  it('clicks an empty Set in 7/8 as 2+2+3', () => {
    const set = { ...createSet('s', 'Set', idFactory('t')), tempo: { bpm: 120, beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' } };
    const sp = projectSet(set);
    expect(sp.tempo.segments[0]).toMatchObject({ beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' });
    expect(clicks(setGuideSchedule(set, sp, 14), 7).map(([, a]) => a).join('')).toBe('x.x.x..');
  });

  it('carries custom accents through the projection, pickups included, and silences off beats', () => {
    const accents = parseAccents('x.-.');
    const tempo = { originSec: 0, segments: [{ startBeat: 0, bpm: 120, beatsPerBar: 4, accents }] };
    // A Verse that starts on beat 3 of bar 2 (a two-beat pickup into bar 3).
    let s = createSong({ id: 'song', title: 'Pickup', durationSec: 8, tempo, firstSectionId: 's0' });
    s = addCut(s, 6, 's1')!.song;
    s = setSectionType(s, 's1', 'verse');
    const p = projectArrangement(s, insertItem(emptyArrangement(), newItem('i0', 's1')));
    // The pre-roll's half bar and the pickup join back into one bar with the source accents.
    expect(p.tempo.segments).toEqual([{ startBeat: 0, bpm: 120, beatsPerBar: 4, accents }]);
    expect(clicks(guideSchedule(s, p))).toEqual([[0, 'x'], [1, '.'], [3, '.'], [4, 'x'], [5, '.'], [7, '.']]);
  });

  it('keeps the grouping of a bar that a pickup splits and the projection joins back', () => {
    const tempo = { originSec: 0, segments: [{ startBeat: 0, bpm: 120, beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' }] };
    // A Verse that starts on beat 4 of bar 2 (a four-beat pickup into bar 3).
    let s = createSong({ id: 'song', title: 'Pickup', durationSec: 14, tempo, firstSectionId: 's0' });
    s = addCut(s, 10, 's1')!.song;
    s = setSectionType(s, 's1', 'verse');
    const p = projectArrangement(s, insertItem(emptyArrangement(), newItem('i0', 's1')));
    expect(p.tempo.segments.map((g) => [g.beatsPerBar, g.grouping])).toEqual([[7, '2+2+3']]);
  });

  it('clicks every pulse of a tuplet, through a pickup that splits it', () => {
    // 3:2+2 is a bar of 4 beats: a triplet over beats 1-2, then beats 3 and 4.
    const tempo = { originSec: 0, segments: [{ startBeat: 0, bpm: 120, beatsPerBar: 4, grouping: '3:2+2' }] };
    // A Verse that starts on beat 2 of bar 2, inside the triplet (a three-beat pickup).
    let s = createSong({ id: 'song', title: 'Tuplet', durationSec: 8, tempo, firstSectionId: 's0' });
    s = addCut(s, 5, 's1')!.song;
    s = setSectionType(s, 's1', 'verse');
    const p = projectArrangement(s, insertItem(emptyArrangement(), newItem('i0', 's1')));
    expect(p.tempo.segments).toEqual([{ startBeat: 0, bpm: 120, beatsPerBar: 4, grouping: '3:2+2' }]);
    const bar = clicks(guideSchedule(s, p), 4).map(([b, a]) => [Math.round(Number(b) * 1000) / 1000, a]);
    expect(bar).toEqual([[0, 'x'], [0.667, '.'], [1.333, '.'], [2, 'x'], [3, '.']]);
  });
});
