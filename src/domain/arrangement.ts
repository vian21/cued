/**
 * Arrangement: the stored, ordered list of Arrangement Items for a Song.
 * Each item points to one Section by id (ADR 0002). Timeline placements are
 * never stored; see projection.ts.
 */
import type { SectionId } from './song';

export type ItemId = string;
export type CountInBars = 0 | 1 | 2;

/**
 * Something placed at a beat inside an Arrangement Item, so it moves with the
 * item when the Arrangement is reordered. `atBeat` counts from the item's
 * start and runs across all repeats and the extension.
 */
/** What a cue says: a Dynamic Cue ("All in"), a spoken Section name ("Chorus"), or a count ("3"). */
export type CueKind = 'cue' | 'name' | 'count';

export interface ItemCue {
  id: string;
  /** Sample key in the Guide Vocal library: a Dynamic Cue key ("all-in"), a Section name key ("chorus"), or a count ("3"). */
  cue: string;
  /** Missing on Dynamic Cues. */
  kind?: CueKind;
  atBeat: number;
}

export const cueKind = (cue: Pick<ItemCue, 'kind'>): CueKind => cue.kind ?? 'cue';

export interface ArrangementItem {
  id: ItemId;
  sectionId: SectionId;
  /** How many times the Section plays back to back. At least 1. */
  repeats: number;
  /** Bars of silent audio with guides playing, added after the last repeat. */
  extensionBars: number;
  /** null uses the Arrangement default. */
  countInBars: CountInBars | null;
  cues: readonly ItemCue[];
  /** The Audio Track this item's audio plays on. Unset follows the Song's. */
  audioTrackId?: string;
}

export interface Arrangement {
  items: readonly ArrangementItem[];
  defaultCountInBars: CountInBars;
}

export const MAX_REPEATS = 16;
export const MAX_EXTENSION_BARS = 64;

export function emptyArrangement(): Arrangement {
  return { items: [], defaultCountInBars: 1 };
}

export function newItem(id: ItemId, sectionId: SectionId): ArrangementItem {
  return { id, sectionId, repeats: 1, extensionBars: 0, countInBars: null, cues: [] };
}

export function effectiveCountIn(arrangement: Arrangement, item: ArrangementItem): CountInBars {
  return item.countInBars ?? arrangement.defaultCountInBars;
}

export function insertItem(arrangement: Arrangement, item: ArrangementItem, index = arrangement.items.length): Arrangement {
  const items = [...arrangement.items];
  items.splice(clampIndex(index, items.length), 0, item);
  return { ...arrangement, items };
}

export function removeItem(arrangement: Arrangement, itemId: ItemId): Arrangement {
  return { ...arrangement, items: arrangement.items.filter((i) => i.id !== itemId) };
}

export function moveItem(arrangement: Arrangement, itemId: ItemId, toIndex: number): Arrangement {
  const from = arrangement.items.findIndex((i) => i.id === itemId);
  if (from < 0) return arrangement;
  const items = [...arrangement.items];
  const [item] = items.splice(from, 1);
  items.splice(clampIndex(toIndex, items.length), 0, item!);
  return { ...arrangement, items };
}

/** Copies an item (same Section, repeats, extension, Count-In) and inserts the copy at `toIndex`. */
export function duplicateItem(arrangement: Arrangement, itemId: ItemId, newId: ItemId, toIndex: number): Arrangement {
  const item = arrangement.items.find((i) => i.id === itemId);
  if (!item) return arrangement;
  const copy: ArrangementItem = {
    ...item,
    id: newId,
    cues: item.cues.map((c, i) => ({ ...c, id: `${newId}.c${i}` })),
  };
  return insertItem(arrangement, copy, toIndex);
}

export type ItemPatch = Partial<Pick<ArrangementItem, 'repeats' | 'extensionBars' | 'countInBars'>>;

export function updateItem(arrangement: Arrangement, itemId: ItemId, patch: ItemPatch): Arrangement {
  return {
    ...arrangement,
    items: arrangement.items.map((i) => {
      if (i.id !== itemId) return i;
      const next = { ...i, ...patch };
      next.repeats = clampInt(next.repeats, 1, MAX_REPEATS);
      next.extensionBars = clampInt(next.extensionBars, 0, MAX_EXTENSION_BARS);
      return next;
    }),
  };
}

export function setDefaultCountIn(arrangement: Arrangement, bars: CountInBars): Arrangement {
  return { ...arrangement, defaultCountInBars: bars };
}

// ---------------------------------------------------------------------------
// Repair after Section edits (plan.md, "Section edits after arranging").
// Each rule keeps what the listener hears as close as possible to before.
// ---------------------------------------------------------------------------

export interface RepairResult {
  arrangement: Arrangement;
  /** Number of Arrangement Items that changed. */
  changed: number;
}

/**
 * A Section was split into left (same id) and right. Every item that played it
 * now plays left then right. With N repeats it becomes N left/right pairs,
 * because playing "A A B B" would change the music. The item's extension moves
 * to the last right half, its Count-In override stays on the first left half,
 * and each Dynamic Cue goes to the piece it falls in.
 */
export function repairAfterSplit(
  arrangement: Arrangement,
  split: { leftId: SectionId; rightId: SectionId; leftBeats: number; rightBeats: number },
  makeId: () => ItemId,
): RepairResult {
  const { leftId, rightId, leftBeats, rightBeats } = split;
  const whole = leftBeats + rightBeats;
  let changed = 0;
  const items: ArrangementItem[] = [];
  for (const item of arrangement.items) {
    if (item.sectionId !== leftId) {
      items.push(item);
      continue;
    }
    changed++;
    const pieces: ArrangementItem[] = [];
    for (let r = 0; r < item.repeats; r++) {
      const isFirst = r === 0;
      const isLast = r === item.repeats - 1;
      pieces.push({ ...newItem(isFirst ? item.id : makeId(), leftId), countInBars: isFirst ? item.countInBars : null });
      pieces.push({ ...newItem(makeId(), rightId), extensionBars: isLast ? item.extensionBars : 0 });
    }
    // Piece k starts at this offset within the original item.
    const pieceStart = (k: number) => Math.floor(k / 2) * whole + (k % 2) * leftBeats;
    const place = <T extends { atBeat: number }>(a: T): [number, T] => {
      let k = Math.min(pieces.length - 1, Math.floor(a.atBeat / whole) * 2 + ((a.atBeat % whole) >= leftBeats ? 1 : 0));
      if (a.atBeat >= item.repeats * whole) k = pieces.length - 1;
      return [k, { ...a, atBeat: a.atBeat - pieceStart(k) }];
    };
    for (const cue of item.cues) {
      const [k, moved] = place(cue);
      pieces[k] = { ...pieces[k]!, cues: [...pieces[k]!.cues, moved] };
    }
    items.push(...pieces);
  }
  return { arrangement: { ...arrangement, items }, changed };
}

/**
 * Section `removedId` (right) was merged into the previous Section `keptId` (left).
 * 1. A left item followed directly by a right item (both played once, no
 *    extension between them) becomes one item, since that pair was the whole
 *    merged range.
 * 2. Any other item that played the right Section now plays the merged one.
 * 3. Consecutive items changed by this merge that now play the same Section
 *    (and have nothing between them) are combined by adding their repeats.
 * Dynamic Cues keep their place in the music.
 */
export function repairAfterMerge(
  arrangement: Arrangement,
  merge: { keptId: SectionId; removedId: SectionId; keptBeats: number; removedBeats: number },
): RepairResult {
  const { keptId, removedId, keptBeats, removedBeats } = merge;
  const touched = new Set<ItemId>();
  const fused: ArrangementItem[] = [];

  for (const item of arrangement.items) {
    const prev = fused[fused.length - 1];
    const isPair =
      prev &&
      item.sectionId === removedId &&
      prev.sectionId === keptId &&
      prev.repeats === 1 &&
      item.repeats === 1 &&
      prev.extensionBars === 0 &&
      item.countInBars === null;
    if (isPair) {
      fused[fused.length - 1] = appendAnnotations({ ...prev, extensionBars: item.extensionBars }, item, keptBeats);
      touched.add(prev.id);
      continue;
    }
    if (item.sectionId === removedId) {
      // The item now starts at the left half's start, so its annotations shift right.
      fused.push(shiftAnnotations({ ...item, sectionId: keptId }, keptBeats));
      touched.add(item.id);
      continue;
    }
    fused.push(item);
  }

  const mergedBeats = keptBeats + removedBeats;
  const items: ArrangementItem[] = [];
  for (const item of fused) {
    const prev = items[items.length - 1];
    const combinable =
      prev &&
      touched.has(prev.id) &&
      touched.has(item.id) &&
      prev.sectionId === item.sectionId &&
      prev.extensionBars === 0 &&
      item.countInBars === null &&
      prev.repeats + item.repeats <= MAX_REPEATS;
    if (combinable) {
      const combined = appendAnnotations({ ...prev, repeats: prev.repeats + item.repeats, extensionBars: item.extensionBars }, item, prev.repeats * mergedBeats);
      items[items.length - 1] = combined;
      continue;
    }
    items.push(item);
  }

  return { arrangement: { ...arrangement, items }, changed: touched.size };
}

function shiftAnnotations(item: ArrangementItem, by: number): ArrangementItem {
  if (by === 0) return item;
  return {
    ...item,
    cues: item.cues.map((c) => ({ ...c, atBeat: c.atBeat + by })),
  };
}

function appendAnnotations(target: ArrangementItem, from: ArrangementItem, offset: number): ArrangementItem {
  const shifted = shiftAnnotations(from, offset);
  return { ...target, cues: [...target.cues, ...shifted.cues] };
}

// ---------------------------------------------------------------------------
// Dynamic Cues inside items.
// ---------------------------------------------------------------------------

export function addCue(arrangement: Arrangement, itemId: ItemId, cue: ItemCue): Arrangement {
  return mapItem(arrangement, itemId, (i) => ({ ...i, cues: [...i.cues, cue] }));
}


/** Moves a cue to another position, possibly inside another item. */
export function moveCue(arrangement: Arrangement, cueId: string, toItemId: ItemId, atBeat: number): Arrangement {
  const cue = arrangement.items.flatMap((i) => i.cues).find((c) => c.id === cueId);
  if (!cue) return arrangement;
  return addCue(removeCue(arrangement, cueId), toItemId, { ...cue, atBeat: Math.max(0, atBeat) });
}


export function removeCue(arrangement: Arrangement, cueId: string): Arrangement {
  return { ...arrangement, items: arrangement.items.map((i) => (i.cues.some((c) => c.id === cueId) ? { ...i, cues: i.cues.filter((c) => c.id !== cueId) } : i)) };
}



function mapItem(arrangement: Arrangement, itemId: ItemId, fn: (item: ArrangementItem) => ArrangementItem): Arrangement {
  if (!arrangement.items.some((i) => i.id === itemId)) return arrangement;
  return { ...arrangement, items: arrangement.items.map((i) => (i.id === itemId ? fn(i) : i)) };
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, index));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Index in `items` for a drop before the `k`-th of the items a view shows
 * (views hide some, such as unmarked Sections); past the last shown item it
 * lands right after it. `moving` is taken out first, as `moveItem` does.
 */
export function dropIndex(items: readonly ArrangementItem[], shownIds: readonly ItemId[], k: number, moving?: ItemId): number {
  const list = items.filter((i) => i.id !== moving);
  const shown = shownIds.filter((id) => id !== moving);
  const at = (id: ItemId) => list.findIndex((i) => i.id === id);
  if (shown.length === 0) return list.length;
  return k < shown.length ? at(shown[Math.max(0, k)]!) : at(shown[shown.length - 1]!) + 1;
}
