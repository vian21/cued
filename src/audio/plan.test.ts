import { describe, expect, it } from 'vitest';
import { emptyArrangement, insertItem, newItem } from '../domain/arrangement';
import { setGuideSchedule } from '../domain/guides';
import { type SetDoc, createSet, updateTrack } from '../domain/set';
import { projectSet } from '../domain/setProjection';
import { songWithSections } from '../domain/testing';
import { idFactory } from '../domain/project';
import { COUNT_IN_CHANNEL, type SampleLibrary, buildPlan, countInHits } from './plan';

const library: SampleLibrary = {
  guides: {
    en: { sections: { verse: 'v.wav', chorus: 'c.wav' }, counts: { 2: '2.wav', 3: '3.wav', 4: '4.wav' }, cues: { 'all-in': { label: 'All In', file: 'all.wav' } } },
    fr: { sections: { verse: 'fr-v.wav' }, counts: {}, cues: {} },
  },
  clicks: { classic: { accents: 'acc.wav', quarter: 'q.wav' }, digital: { accents: 'd-acc.wav', sixteenth: 'd-16.wav' } },
  drones: { G: 'g.m4a', 'A#': 'bb.m4a' },
};

describe('playback plan', () => {
  const song = { ...songWithSections([['verse', 2], ['chorus', 2]]), key: 'G' };
  const arrangement = ['s1', 's0'].reduce((a, s, i) => insertItem(a, newItem(`i${i}`, s)), emptyArrangement());
  const base = createSet('set', 'Set', idFactory('t'));
  const set: SetDoc = { ...base, songs: { song: { song, arrangement } }, order: [{ songId: 'song', gapBefore: { unit: 'bars', value: 0 } }] };
  const [audio, click, guide, drone] = set.tracks.map((t) => t.id);
  const sp = projectSet(set);
  const plan = buildPlan(set, sp, setGuideSchedule(set, sp), library, '/s/');

  it('slices the source audio in Arrangement order after the pre-roll', () => {
    // 120 bpm: 2 s per bar. Pre-roll 2 s, Chorus (source 4 s) 2..6, Verse (source 0 s) 6..10.
    expect(plan.slices).toEqual([
      { trackId: audio, audioId: 'song', startSec: 2, durationSec: 4, sourceOffsetSec: 4 },
      { trackId: audio, audioId: 'song', startSec: 6, durationSec: 4, sourceOffsetSec: 0 },
    ]);
    expect(plan.durationSec).toBe(10);
  });

  it('routes each guide to its Track and silently skips missing samples', () => {
    const on = (track: string | undefined) => plan.hits.filter((h) => h.trackId === track).map((h) => [h.atSec, h.url]);
    expect(on(guide)).toEqual([
      [0, '/s/c.wav'], [0.5, '/s/2.wav'], [1, '/s/3.wav'], [1.5, '/s/4.wav'],
      [4, '/s/v.wav'], [4.5, '/s/2.wav'], [5, '/s/3.wav'], [5.5, '/s/4.wav'],
    ]);
    expect(on(click)).toHaveLength(20);
    expect(plan.drones).toEqual([{ trackId: drone, startSec: 0, endSec: 10, url: '/s/g.m4a' }]);
  });

  it('plays two Drone pads where the Song changes key', () => {
    const twoKeys: SetDoc = {
      ...set,
      songs: {
        song: {
          song: {
            ...song,
            droneRegions: [
              { id: 'd0', startBeat: 0, endBeat: 8, key: 'G' },
              { id: 'd1', startBeat: 8, endBeat: 16, key: 'Bb' },
            ],
          },
          arrangement,
        },
      },
    };
    const ksp = projectSet(twoKeys);
    const plan = buildPlan(twoKeys, ksp, setGuideSchedule(twoKeys, ksp), library, '/s/');
    // Pre-roll and the Chorus (source 8..16, key Bb) at 0..6 s, then the Verse (source 0..8, key G) at 6..10 s.
    expect(plan.drones).toEqual([
      { trackId: drone, startSec: 0, endSec: 6, url: '/s/bb.m4a' },
      { trackId: drone, startSec: 6, endSec: 10, url: '/s/g.m4a' },
    ]);
  });

  it('gives a second Guide Track its own language', () => {
    const withFrench: SetDoc = { ...set, tracks: [...set.tracks, { id: 'fr', kind: 'guide', name: 'Guide FR', language: 'fr' }] };
    const fr = buildPlan(withFrench, sp, setGuideSchedule(withFrench, sp), library, '/s/').hits.filter((h) => h.trackId === 'fr');
    expect(fr.map((h) => [h.atSec, h.url])).toEqual([[4, '/s/fr-v.wav']]);
  });

  it('builds Count-in clicks in the first Click Track sound, on their own channel, ending exactly at the start position', () => {
    const hits = countInHits(sp, set, library, 6, 1, '/s/');
    expect(hits.map((h) => [h.trackId, h.atSec, h.url])).toEqual([
      [COUNT_IN_CHANNEL, -2, '/s/acc.wav'],
      [COUNT_IN_CHANNEL, -1.5, '/s/q.wav'],
      [COUNT_IN_CHANNEL, -1, '/s/q.wav'],
      [COUNT_IN_CHANNEL, -0.5, '/s/q.wav'],
    ]);
  });

  it('clicks with kits that have no quarter-note sample', () => {
    const digital: SetDoc = { ...set, tracks: set.tracks.map((t) => (t.kind === 'metronome' ? { ...t, clickKit: 'digital' } : t)) };
    const hits = buildPlan(digital, sp, setGuideSchedule(digital, sp), library, '/s/').hits.filter((h) => h.trackId === click);
    expect(hits.slice(0, 2).map((h) => h.url)).toEqual(['/s/d-acc.wav', '/s/d-16.wav']);
  });

  it('gives a Song its own click sound on one Click Track, and the Count-in follows it', () => {
    const tracks = set.tracks.map((t) => (t.kind === 'metronome' ? updateTrack(t, { songKit: { songId: 'song', kit: 'digital' } }) : t));
    const own: SetDoc = { ...set, tracks };
    const hits = buildPlan(own, sp, setGuideSchedule(own, sp), library, '/s/').hits.filter((h) => h.trackId === click);
    expect(hits.slice(0, 2).map((h) => h.url)).toEqual(['/s/d-acc.wav', '/s/d-16.wav']);
    expect(countInHits(sp, own, library, 6, 1, '/s/')[0]?.url).toBe('/s/d-acc.wav');
    // Back to the Track's sound.
    const back = updateTrack(tracks[1]!, { songKit: { songId: 'song', kit: null } });
    expect(back).toEqual(set.tracks[1]);
  });

  it('clicks through an empty Set up to the end it is given', () => {
    const empty = createSet('e', 'Empty', idFactory('e'));
    const esp = projectSet(empty);
    const p = buildPlan(empty, esp, setGuideSchedule(empty, esp, 8), library, '/s/', 8);
    expect(p.hits.filter((h) => h.trackId === empty.tracks[1]!.id)).toHaveLength(8);
    expect(p.durationSec).toBe(4);
  });

  it('plays each recording on its own Audio Track, and nothing for a Song without one', () => {
    const second = { id: 'a2', kind: 'audio' as const, name: 'Audio 2' };
    const moved: SetDoc = { ...set, tracks: [...set.tracks, second], songs: { song: { song: { ...song, audioTrackId: 'a2' }, arrangement } } };
    expect(buildPlan(moved, sp, [], library, '/s/').slices.map((x) => x.trackId)).toEqual(['a2', 'a2']);
    // Its track deleted, the recording falls back to the first Audio Track.
    const orphan: SetDoc = { ...moved, tracks: set.tracks };
    expect(buildPlan(orphan, sp, [], library, '/s/').slices.map((x) => x.trackId)).toEqual([audio, audio]);
    const silent: SetDoc = { ...set, songs: { song: { song: { ...song, audioId: null, source: { kind: 'none' } }, arrangement } } };
    expect(buildPlan(silent, sp, [], library, '/s/').slices).toEqual([]);
  });

  it('plays placed Section names, counts, and Dynamic Cues', () => {
    const cues = { ...arrangement, items: arrangement.items.map((it, i) => (i === 0 ? { ...it, cues: [{ id: 'c1', cue: 'verse', kind: 'name' as const, atBeat: 1 }, { id: 'c2', cue: '3', kind: 'count' as const, atBeat: 2 }, { id: 'c3', cue: 'all-in', atBeat: 3 }] } : it)) };
    const withCues: SetDoc = { ...set, songs: { song: { song, arrangement: cues } } };
    const csp = projectSet(withCues);
    const urls = buildPlan(withCues, csp, setGuideSchedule(withCues, csp), library, '/s/').hits.filter((h) => h.trackId === guide && h.atSec >= 2 && h.atSec < 4);
    expect(urls.map((h) => [h.atSec, h.url])).toEqual([[2.5, '/s/v.wav'], [3, '/s/3.wav'], [3.5, '/s/all.wav']]);
  });
});
