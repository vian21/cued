/**
 * Drone regions: the stretches of a Song that drone, and in which key.
 *
 * A region is in source (recording) beats, so it follows the Arrangement: a
 * region is heard wherever its source range plays, through repeats, reorders,
 * and omitted Sections. A region with `key: null` follows the Song's key; an
 * explicit key keeps it, so a Song can change drone key without changing its
 * home key (the recording is not transposed; see Transposition).
 *
 * `song.droneRegions` missing means the Song was never edited: one pad over
 * the whole Song, in the Song's key. An empty list means the user deleted
 * every region: the Song has no drone.
 */
import { type Pitch, droneRoot } from './keys';
import type { Projection } from './projection';
import type { Song } from './song';

export interface DroneRegion {
  id: string;
  /** Source beat, whole beats. */
  startBeat: number;
  /** Source beat, exclusive. */
  endBeat: number;
  /** The region's key; null follows the Song's key. */
  key: string | null;
}

export type DroneRegionPatch = Partial<Pick<DroneRegion, 'startBeat' | 'endBeat' | 'key'>>;

/** The id of the whole-Song pad a Song has before its first Drone edit. */
export const DEFAULT_DRONE_REGION_ID = 'drone';

/** A source-beat span heard on the output timeline, in a Drone root. */
interface DroneSpan {
  regionId: string;
  startBeat: number;
  endBeat: number;
  root: Pitch;
}

/** The regions the Song plays, materializing the default whole-Song pad (but never storing it). */
export function droneRegionsOf(song: Song): readonly DroneRegion[] {
  return song.droneRegions ?? [{ id: DEFAULT_DRONE_REGION_ID, startBeat: song.startBeat, endBeat: song.endBeat, key: null }];
}

/** The key a region drones in: its own, or the Song's when it follows it. */
export function droneRegionKey(song: Song, region: DroneRegion): string | null {
  return region.key ?? song.key;
}

/**
 * Clips regions to [start, end), drops empty ones, sorts them, and resolves
 * overlaps by trimming the later region, so neighbouring regions never share a
 * beat and each one is at least one beat long.
 */
export function clampDroneRegions(regions: readonly DroneRegion[], start: number, end: number): DroneRegion[] {
  const out: DroneRegion[] = [];
  const sorted = [...regions].sort((a, b) => a.startBeat - b.startBeat || a.endBeat - b.endBeat);
  for (const r of sorted) {
    const from = Math.min(end - 1, Math.max(start, Math.round(r.startBeat)));
    let to = Math.min(end, Math.max(from + 1, Math.round(r.endBeat)));
    const prev = out[out.length - 1];
    const at = prev ? Math.max(from, prev.endBeat) : from;
    if (at >= end) continue;
    if (to <= at) to = Math.min(end, at + 1);
    if (to <= at) continue;
    out.push({ ...r, startBeat: at, endBeat: to });
  }
  return out;
}

/** Replaces the explicit regions; `undefined` still means the untouched default. */
function withRegions(song: Song, regions: readonly DroneRegion[]): Song {
  return { ...song, droneRegions: clampDroneRegions(regions, song.startBeat, song.endBeat) };
}

/**
 * Adds a region where a key is dropped, at source beat `beat`: it fills the
 * Song from there to the next region that drones, or the Song end. A region
 * playing there ends at that point, so this is also how a key change starts.
 * Regions that drone nothing (no key of their own in a Song with no key) count
 * as empty bars and are filled over.
 */
export function addDroneRegion(song: Song, id: string, beat: number, key: string | null): Song {
  const start = Math.min(song.endBeat - 1, Math.max(song.startBeat, Math.round(beat)));
  const heard = (r: DroneRegion) => droneRegionKey(song, r) !== null;
  const end = droneRegionsOf(song)
    .filter((r) => heard(r) && r.startBeat > start)
    .reduce((earliest, r) => Math.min(earliest, r.startBeat), song.endBeat);
  const regions = droneRegionsOf(song).flatMap((r): DroneRegion[] => {
    if (r.endBeat <= start || r.startBeat >= end) return [r];
    const before = r.startBeat < start ? [{ ...r, endBeat: start }] : [];
    const after = r.endBeat > end ? [{ ...r, id: before.length ? `${id}.after` : r.id, startBeat: end }] : [];
    return [...before, ...after];
  });
  return withRegions(song, [...regions, { id, startBeat: start, endBeat: end, key }]);
}

/**
 * Moves a region's edges or changes its key, inside the Song window. An edge
 * moved into a neighbour trims it, like moving the boundary between them, and
 * removes it when it covers all of it.
 */
export function updateDroneRegion(song: Song, id: string, patch: DroneRegionPatch): Song {
  const regions = [...droneRegionsOf(song)];
  const i = regions.findIndex((r) => r.id === id);
  if (i < 0) return song;
  const region = regions[i]!;
  const prev = regions[i - 1];
  const next = regions[i + 1];
  const min = prev ? prev.startBeat : song.startBeat;
  const max = next ? next.endBeat : song.endBeat;
  let start = Math.min(max - 1, Math.max(min, Math.round(patch.startBeat ?? region.startBeat)));
  let end = Math.min(max, Math.max(min + 1, Math.round(patch.endBeat ?? region.endBeat)));
  // An edge dragged past the other one stops one beat before (or after) it.
  if (end <= start) {
    if (patch.startBeat !== undefined && patch.endBeat === undefined) start = Math.max(min, end - 1);
    else end = Math.min(max, start + 1);
  }
  if (start >= end) return song;
  const key = patch.key !== undefined ? patch.key : region.key;
  if (start === region.startBeat && end === region.endBeat && key === region.key) return song;
  regions[i] = { id, startBeat: start, endBeat: end, key };
  return withRegions(song, trimNeighbours(regions, i));
}

/** Trims the regions either side of region `i` back to its edges where they overlap it, dropping any it covers. */
function trimNeighbours(regions: DroneRegion[], i: number): DroneRegion[] {
  const { startBeat, endBeat } = regions[i]!;
  return regions
    .map((r, j) => {
      if (j === i - 1) return { ...r, endBeat: Math.min(r.endBeat, startBeat) };
      if (j === i + 1) return { ...r, startBeat: Math.max(r.startBeat, endBeat) };
      return r;
    })
    .filter((r) => r.endBeat > r.startBeat);
}

/**
 * The regions after the source beat `at` moved by `delta` (bars inserted or
 * removed there in a Song without a recording): edges at or after `at` move
 * with it, so the region playing up to `at` grows or shrinks. With
 * `stretchNext` (bars inserted at the Song start), the region starting at `at`
 * grows instead. Edges inside a removed stretch move to its start; regions left
 * empty are dropped.
 */
export function rippleDroneRegions(regions: readonly DroneRegion[], at: number, delta: number, stretchNext = false): DroneRegion[] {
  const move = (x: number) => (x > at || (x === at && !stretchNext) ? x + delta : Math.min(x, at + delta));
  return regions.map((r) => ({ ...r, startBeat: move(r.startBeat), endBeat: move(r.endBeat) })).filter((r) => r.endBeat > r.startBeat);
}

/**
 * The regions after a copy of the stretch [start, end) is inserted at `end`:
 * the copy drones as the original does, with regions of its own, and
 * everything after it moves later.
 */
export function copyDroneStretch(regions: readonly DroneRegion[], start: number, end: number, makeId: () => string): DroneRegion[] {
  const length = end - start;
  const used = new Set<string>();
  const piece = (r: DroneRegion, from: number, to: number, fresh = false): DroneRegion[] => {
    if (to <= from) return [];
    const id = fresh || used.has(r.id) ? makeId() : r.id;
    used.add(id);
    return [{ ...r, id, startBeat: from, endBeat: to }];
  };
  return regions
    .flatMap((r) => [
      ...piece(r, r.startBeat, Math.min(r.endBeat, end)),
      ...piece(r, Math.max(r.startBeat, start) + length, Math.min(r.endBeat, end) + length, true),
      ...piece(r, Math.max(r.startBeat, end) + length, r.endBeat + length),
    ])
    .sort((a, b) => a.startBeat - b.startBeat);
}

/** Removes a region; removing the last one leaves the Song silent (`[]`, not the default). */
export function removeDroneRegion(song: Song, id: string): Song {
  if (song.droneRegions === undefined && id !== DEFAULT_DRONE_REGION_ID) return song;
  const regions = droneRegionsOf(song).filter((r) => r.id !== id);
  return regions.length === droneRegionsOf(song).length ? song : { ...song, droneRegions: regions };
}

/** The regions that fall inside [start, end), clipped to it; keeps ids and keys. */
export function cutDroneRegions(regions: readonly DroneRegion[], start: number, end: number): DroneRegion[] {
  return regions.flatMap((r) => {
    const from = Math.max(start, r.startBeat);
    const to = Math.min(end, r.endBeat);
    return to > from ? [{ ...r, startBeat: from, endBeat: to }] : [];
  });
}

/**
 * The regions for a moved Song window: cut to the new window, and a region that
 * reached the old start or end follows that edge, so a pad that filled the
 * Song still fills it after the Song is extended.
 */
export function refitDroneRegions(regions: readonly DroneRegion[], from: { startBeat: number; endBeat: number }, start: number, end: number): DroneRegion[] {
  const moved = regions.map((r) => ({
    ...r,
    startBeat: r.startBeat === from.startBeat ? start : r.startBeat,
    endBeat: r.endBeat === from.endBeat ? end : r.endBeat,
  }));
  return cutDroneRegions(moved, start, end);
}

/**
 * The Song's Drone spans on its output timeline. Each placed piece of a region
 * gives a span; adjacent pieces of the same region in the same root are joined
 * into one pad, so the default whole-Song pad stays continuous across Sections.
 * Extensions continue the pad when the region reaches the end of the audio, and
 * the pre-roll drones when a region covers the first placed Section's start.
 */
export function projectDroneRegions(song: Song, projection: Projection): DroneSpan[] {
  const regions = droneRegionsOf(song);
  const spans: DroneSpan[] = [];
  const push = (region: DroneRegion, startBeat: number, endBeat: number) => {
    const root = droneRoot(droneRegionKey(song, region));
    if (root && endBeat > startBeat) spans.push({ regionId: region.id, startBeat, endBeat, root });
  };

  for (const p of projection.placements) {
    if (p.sourceStartBeat === null) continue;
    const from = p.sourceStartBeat;
    const to = from + p.lengthBeats;
    for (const r of regions) {
      const a = Math.max(r.startBeat, from);
      const b = Math.min(r.endBeat, to);
      if (b > a) push(r, p.outStartBeat + (a - from), p.outStartBeat + (b - from));
    }
  }

  // A Section Extension keeps playing the pad that reached the end of the audio.
  for (const p of projection.placements) {
    if (p.kind !== 'extension' || !p.itemId) continue;
    const last = projection.placements.filter((q) => q.itemId === p.itemId && q.sourceStartBeat !== null).pop();
    if (!last) continue;
    const audioEnd = last.sourceStartBeat! + last.lengthBeats;
    const r = regions.find((x) => x.startBeat < audioEnd && x.endBeat >= audioEnd);
    if (r) push(r, p.outStartBeat, p.outStartBeat + p.lengthBeats);
  }

  // The pre-roll drones when the pad covers the first placed Section's start.
  const pre = projection.placements.find((p) => p.kind === 'pre-roll');
  const first = projection.placements.find((p) => p.kind === 'audio' && p.sourceStartBeat !== null);
  if (pre && first) {
    const at = first.sourceStartBeat!;
    const r = regions.find((x) => x.startBeat <= at && x.endBeat > at);
    if (r) push(r, 0, pre.outStartBeat + pre.lengthBeats);
  }

  spans.sort((a, b) => a.startBeat - b.startBeat || a.endBeat - b.endBeat);
  return spans.reduce<DroneSpan[]>((out, s) => {
    const prev = out[out.length - 1];
    if (prev && prev.regionId === s.regionId && prev.root === s.root && prev.endBeat === s.startBeat) {
      out[out.length - 1] = { ...prev, endBeat: s.endBeat };
    } else {
      out.push(s);
    }
    return out;
  }, []);
}
