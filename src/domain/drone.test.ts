import { describe, expect, it } from 'vitest';
import { type Arrangement, emptyArrangement, insertItem, newItem, updateItem } from './arrangement';
import {
  DEFAULT_DRONE_REGION_ID,
  addDroneRegion,
  copyDroneStretch,
  droneRegionsOf,
  projectDroneRegions,
  removeDroneRegion,
  rippleDroneRegions,
  updateDroneRegion,
} from './drone';
import { projectArrangement } from './projection';
import { type Song, setSongTempo, splitSong, trimSong } from './song';
import { constantTempo } from './tempo';
import { songWithSections } from './testing';

// 120 bpm, 4/4: Verse source 0..8, Chorus source 8..16.
const song = songWithSections([['verse', 2], ['chorus', 2]]);

/** An Arrangement of the given Sections, with no Count-In unless a test asks for one. */
function arrange(...sectionIds: string[]): Arrangement {
  const arrangement = sectionIds.reduce((a, id, i) => insertItem(a, newItem(`i${i}`, id)), emptyArrangement());
  return { ...arrangement, defaultCountInBars: 0 };
}

/** Output Drone spans as [start, end, root]. */
function spans(s: Song, arrangement: Arrangement): Array<[number, number, string]> {
  return projectDroneRegions(s, projectArrangement(s, arrangement)).map((p) => [p.startBeat, p.endBeat, p.root]);
}

const withKeys = (regions: Array<{ startBeat: number; endBeat: number; key: string | null }>): Song => ({
  ...song,
  key: 'G',
  droneRegions: regions.map((r, i) => ({ id: `d${i}`, ...r })),
});

describe('Drone regions in the Song', () => {
  it('has one whole-Song pad in the Song key before the first edit', () => {
    expect(droneRegionsOf(song)).toEqual([{ id: DEFAULT_DRONE_REGION_ID, startBeat: 0, endBeat: 16, key: null }]);
    expect(spans({ ...song, key: 'G' }, arrange('s0', 's1'))).toEqual([[0, 16, 'G']]);
    expect(spans(song, arrange('s0', 's1'))).toEqual([]);
  });

  it('plays two keys, and an explicit key keeps its key when the Song changes', () => {
    const s = withKeys([
      { startBeat: 0, endBeat: 8, key: 'Bb' },
      { startBeat: 8, endBeat: 16, key: null },
    ]);
    expect(spans(s, arrange('s0', 's1'))).toEqual([
      [0, 8, 'A#'],
      [8, 16, 'G'],
    ]);
    expect(spans({ ...s, key: 'C' }, arrange('s0', 's1'))).toEqual([
      [0, 8, 'A#'],
      [8, 16, 'C'],
    ]);
  });

  it('leaves empty bars silent, and an empty list is a Song with no Drone', () => {
    expect(spans(withKeys([{ startBeat: 0, endBeat: 8, key: null }]), arrange('s0', 's1'))).toEqual([[0, 8, 'G']]);
    expect(spans(withKeys([]), arrange('s0', 's1'))).toEqual([]);
  });

  it('follows repeats: the same key change on every repeat', () => {
    const s = withKeys([
      { startBeat: 0, endBeat: 4, key: 'G' },
      { startBeat: 4, endBeat: 8, key: 'Bb' },
    ]);
    const repeated = updateItem(arrange('s0'), 'i0', { repeats: 2 });
    expect(spans(s, repeated)).toEqual([
      [0, 4, 'G'],
      [4, 8, 'A#'],
      [8, 12, 'G'],
      [12, 16, 'A#'],
    ]);
  });

  it('follows reordered items and an omitted Section', () => {
    const s = withKeys([
      { startBeat: 0, endBeat: 8, key: 'G' },
      { startBeat: 8, endBeat: 16, key: 'Bb' },
    ]);
    expect(spans(s, arrange('s1', 's0'))).toEqual([
      [0, 8, 'A#'],
      [8, 16, 'G'],
    ]);
    expect(spans(s, arrange('s1'))).toEqual([[0, 8, 'A#']]);
  });

  it('keeps playing through a Section Extension when the pad reaches the end of the audio', () => {
    const s = withKeys([{ startBeat: 0, endBeat: 8, key: null }]);
    const extended = updateItem(arrange('s0'), 'i0', { extensionBars: 2 });
    expect(spans(s, extended)).toEqual([[0, 16, 'G']]);
    // A pad that ends before the audio does not enter the extension.
    expect(spans(withKeys([{ startBeat: 0, endBeat: 4, key: null }]), extended)).toEqual([[0, 4, 'G']]);
  });

  it('drones through the pre-roll when the pad covers the first placed Section', () => {
    const withPreRoll = { ...arrange('s1'), defaultCountInBars: 1 as const };
    // Pre-roll 0..4, Chorus source 8..16 at 4..12.
    expect(spans({ ...song, key: 'G' }, withPreRoll)).toEqual([[0, 12, 'G']]);
    const s = withKeys([{ startBeat: 8, endBeat: 16, key: 'Bb' }]);
    expect(spans(s, withPreRoll)).toEqual([[0, 12, 'A#']]);
    // The first pad is elsewhere: no pre-roll, and the placed Section has none either.
    expect(spans(withKeys([{ startBeat: 0, endBeat: 4, key: null }]), withPreRoll)).toEqual([]);
  });
});

describe('editing Drone regions', () => {
  it('fills from where a key is dropped to the next Drone, whatever the Sections', () => {
    // Inside the whole-Song pad, mid-Section: a key change from there to the end.
    const added = addDroneRegion({ ...song, key: 'G' }, 'new', 6, 'D');
    expect(added.droneRegions).toEqual([
      { id: DEFAULT_DRONE_REGION_ID, startBeat: 0, endBeat: 6, key: null },
      { id: 'new', startBeat: 6, endBeat: 16, key: 'D' },
    ]);
    // Before it: fills up to the D, no further.
    expect(addDroneRegion(added, 'e', 2, 'E').droneRegions?.map((r) => [r.startBeat, r.endBeat, r.key])).toEqual([
      [0, 2, null],
      [2, 6, 'E'],
      [6, 16, 'D'],
    ]);
    // In a Song with no key nothing drones, so the bars count as empty: it fills to the end.
    const noKey = addDroneRegion(song, 'd', 12, 'D');
    expect(addDroneRegion(noKey, 'e', 4, 'E').droneRegions?.map((r) => [r.startBeat, r.endBeat, r.key])).toEqual([
      [0, 4, null],
      [4, 12, 'E'],
      [12, 16, 'D'],
    ]);
  });

  it('clamps a moved edge to the Song, and keeps a region a beat long', () => {
    const added = addDroneRegion({ ...song, key: 'G' }, 'new', 10, null);
    const moved = updateDroneRegion(added, 'new', { startBeat: 12, endBeat: 99 });
    expect(moved.droneRegions?.[1]).toEqual({ id: 'new', startBeat: 12, endBeat: 16, key: null });
    // It stays at least one beat long.
    expect(updateDroneRegion(moved, 'new', { endBeat: -10 }).droneRegions?.[1]).toMatchObject({ startBeat: 12, endBeat: 13 });
  });

  it('trims a neighbour an edge is moved into, and removes one it covers', () => {
    const two = addDroneRegion({ ...song, key: 'G' }, 'new', 8, 'D');
    // The boundary between them moves both ways.
    expect(updateDroneRegion(two, 'new', { startBeat: 6 }).droneRegions).toMatchObject([{ startBeat: 0, endBeat: 6 }, { startBeat: 6, endBeat: 16 }]);
    expect(updateDroneRegion(two, DEFAULT_DRONE_REGION_ID, { endBeat: 10 }).droneRegions).toMatchObject([{ startBeat: 0, endBeat: 10 }, { startBeat: 10, endBeat: 16 }]);
    expect(updateDroneRegion(two, 'new', { startBeat: -10 }).droneRegions).toEqual([{ id: 'new', startBeat: 0, endBeat: 16, key: 'D' }]);
  });

  it('moves with a resized stretch, and copies with a copied one', () => {
    const regions = [
      { id: 'a', startBeat: 0, endBeat: 4, key: 'C' },
      { id: 'b', startBeat: 4, endBeat: 8, key: 'D' },
      { id: 'c', startBeat: 8, endBeat: 16, key: 'C' },
    ];
    // The stretch ending at 8 grows by 4: the region over its end grows, the rest move later.
    expect(rippleDroneRegions(regions, 8, 4).map((r) => [r.id, r.startBeat, r.endBeat])).toEqual([['a', 0, 4], ['b', 4, 12], ['c', 12, 20]]);
    // It shrinks by 6: what was removed goes.
    expect(rippleDroneRegions(regions, 8, -6).map((r) => [r.id, r.startBeat, r.endBeat])).toEqual([['a', 0, 2], ['c', 2, 10]]);
    // A copy of 0..8 inserted at 8 drones C then D, with regions of its own.
    let n = 0;
    const copied = copyDroneStretch(regions, 0, 8, () => `x${n++}`);
    expect(copied.map((r) => [r.startBeat, r.endBeat, r.key])).toEqual([[0, 4, 'C'], [4, 8, 'D'], [8, 12, 'C'], [12, 16, 'D'], [16, 24, 'C']]);
    expect(new Set(copied.map((r) => r.id)).size).toBe(copied.length);
  });

  it('deleting the last region leaves an explicit empty list', () => {
    const gone = removeDroneRegion({ ...song, key: 'G' }, DEFAULT_DRONE_REGION_ID);
    expect(gone.droneRegions).toEqual([]);
    expect(projectDroneRegions(gone, projectArrangement(gone, arrange('s0', 's1')))).toEqual([]);
    expect(removeDroneRegion(gone, 'missing')).toBe(gone);
  });

  it('trims regions to the new Song window, dropping those outside', () => {
    const s = withKeys([
      { startBeat: 0, endBeat: 4, key: null },
      { startBeat: 4, endBeat: 12, key: 'Bb' },
      { startBeat: 12, endBeat: 16, key: null },
    ]);
    expect(trimSong(s, 'start', 8)!.song.droneRegions).toEqual([
      { id: 'd1', startBeat: 8, endBeat: 12, key: 'Bb' },
      { id: 'd2', startBeat: 12, endBeat: 16, key: null },
    ]);
    expect(trimSong(s, 'start', 12)!.song.droneRegions).toEqual([{ id: 'd2', startBeat: 12, endBeat: 16, key: null }]);
    expect(trimSong(s, 'end', 8)!.song.droneRegions).toEqual([
      { id: 'd0', startBeat: 0, endBeat: 4, key: null },
      { id: 'd1', startBeat: 4, endBeat: 8, key: 'Bb' },
    ]);
    // A pad that reached the Song end follows it when the Song gets longer; one that stopped short does not.
    const short = trimSong(s, 'end', 8)!.song;
    expect(trimSong(short, 'end', 12)!.song.droneRegions).toEqual([
      { id: 'd0', startBeat: 0, endBeat: 4, key: null },
      { id: 'd1', startBeat: 4, endBeat: 12, key: 'Bb' },
    ]);
    const gap = withKeys([{ startBeat: 0, endBeat: 4, key: null }]);
    expect(trimSong(trimSong(gap, 'end', 8)!.song, 'end', 16)!.song.droneRegions).toEqual([{ id: 'd0', startBeat: 0, endBeat: 4, key: null }]);
    // No explicit list: the Song keeps its untouched default.
    expect(trimSong(song, 'start', 8)!.song.droneRegions).toBeUndefined();
  });

  it('splits regions with the Song, cutting a crossing region at the split', () => {
    const s = withKeys([{ startBeat: 4, endBeat: 12, key: 'Bb' }]);
    const parts = splitSong(s, 8, 'right', 'Right')!;
    expect(parts.left.droneRegions).toEqual([{ id: 'd0', startBeat: 4, endBeat: 8, key: 'Bb' }]);
    expect(parts.right.droneRegions).toEqual([{ id: 'd0', startBeat: 8, endBeat: 12, key: 'Bb' }]);
    // Each side keeps the default when the Song had no explicit list.
    const defaults = splitSong(song, 8, 'right', 'Right')!;
    expect([defaults.left.droneRegions, defaults.right.droneRegions]).toEqual([undefined, undefined]);
  });

  it('remaps regions with the tempo, keeping their audio positions', () => {
    const s = withKeys([
      { startBeat: 0, endBeat: 8, key: 'G' },
      { startBeat: 8, endBeat: 16, key: 'Bb' },
    ]);
    // Beat 8 at 120 is 4 s; at 60 it is beat 4. Beat 16 (8 s) is beat 8.
    const { song: slowed } = setSongTempo(s, constantTempo(60));
    expect(slowed.droneRegions).toEqual([
      { id: 'd0', startBeat: 0, endBeat: 4, key: 'G' },
      { id: 'd1', startBeat: 4, endBeat: 8, key: 'Bb' },
    ]);
    expect(slowed.endBeat).toBe(8);
  });
});
