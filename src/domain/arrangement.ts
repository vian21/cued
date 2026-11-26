/**
 * Arrangement: the stored, ordered list of Arrangement Items for a Song.
 * Each item points to one Section by id (ADR 0002). Timeline placements are
 * never stored; see projection.ts.
 */
import type { SectionId } from './song';

export type ItemId = string;
export type CountInBars = 0 | 1 | 2;

export interface ArrangementItem {
  id: ItemId;
  sectionId: SectionId;
  /** How many times the Section plays back to back. At least 1. */
  repeats: number;
  /** Bars of silent audio with guides playing, added after the last repeat. */
  extensionBars: number;
  /** null uses the Arrangement default. */
  countInBars: CountInBars | null;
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
  return { id, sectionId, repeats: 1, extensionBars: 0, countInBars: null };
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
 * to the last right half, and its Count-In override stays on the first left half.
 */
export function repairAfterSplit(
  arrangement: Arrangement,
  leftId: SectionId,
  rightId: SectionId,
  makeId: () => ItemId,
): RepairResult {
  let changed = 0;
  const items: ArrangementItem[] = [];
  for (const item of arrangement.items) {
    if (item.sectionId !== leftId) {
      items.push(item);
      continue;
    }
    changed++;
    for (let r = 0; r < item.repeats; r++) {
      const isFirst = r === 0;
      const isLast = r === item.repeats - 1;
      items.push({
        id: isFirst ? item.id : makeId(),
        sectionId: leftId,
        repeats: 1,
        extensionBars: 0,
        countInBars: isFirst ? item.countInBars : null,
      });
      items.push({
        id: makeId(),
        sectionId: rightId,
        repeats: 1,
        extensionBars: isLast ? item.extensionBars : 0,
        countInBars: null,
      });
    }
  }
  return { arrangement: { ...arrangement, items }, changed };
}

/**
 * Section `removedId` was merged into the previous Section `keptId`.
 * 1. A kept item followed directly by a removed item (both played once, no
 *    extension between them) becomes one item, since that pair was the whole
 *    merged range.
 * 2. Any other item that played the removed Section now plays the kept one.
 * 3. Consecutive items changed by this merge that now play the same Section
 *    (and have nothing between them) are combined by adding their repeats.
 */
export function repairAfterMerge(arrangement: Arrangement, keptId: SectionId, removedId: SectionId): RepairResult {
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
      fused[fused.length - 1] = { ...prev, extensionBars: item.extensionBars };
      touched.add(prev.id);
      continue;
    }
    if (item.sectionId === removedId) {
      fused.push({ ...item, sectionId: keptId });
      touched.add(item.id);
      continue;
    }
    fused.push(item);
  }

  const items: ArrangementItem[] = [];
  for (const item of fused) {
    const prev = items[items.length - 1];
    const combinable =
      prev &&
      touched.has(prev.id) &&
      touched.has(item.id) &&
      prev.sectionId === item.sectionId &&
      prev.extensionBars === 0 &&
      item.countInBars === null;
    if (combinable) {
      items[items.length - 1] = {
        ...prev,
        repeats: Math.min(MAX_REPEATS, prev.repeats + item.repeats),
        extensionBars: item.extensionBars,
      };
      continue;
    }
    items.push(item);
  }

  return { arrangement: { ...arrangement, items }, changed: touched.size };
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, index));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}
