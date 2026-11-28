import { describe, expect, it } from 'vitest';
import {
  type Arrangement,
  type ArrangementItem,
  dropIndex,
  duplicateItem,
  emptyArrangement,
  insertItem,
  moveItem,
  newItem,
  repairAfterMerge,
  repairAfterSplit,
  updateItem,
} from './arrangement';
import { idFactory } from './project';

function arr(...items: Array<Partial<ArrangementItem> & { id: string; sectionId: string }>): Arrangement {
  return items.reduce((a, i) => insertItem(a, { ...newItem(i.id, i.sectionId), ...i }), emptyArrangement());
}
const shape = (a: Arrangement) => a.items.map((i) => `${i.sectionId}x${i.repeats}${i.extensionBars ? `+${i.extensionBars}` : ''}`);

describe('arrangement edits', () => {
  it('moves and clamps', () => {
    let a = arr({ id: 'a', sectionId: 'V' }, { id: 'b', sectionId: 'C' }, { id: 'c', sectionId: 'B' });
    a = moveItem(a, 'c', 0);
    expect(a.items.map((i) => i.id)).toEqual(['c', 'a', 'b']);
    a = updateItem(a, 'a', { repeats: 99, extensionBars: -3 });
    expect(a.items[1]).toMatchObject({ repeats: 16, extensionBars: 0 });
  });
});

describe('repair after split', () => {
  it('replaces each use with left then right, as N pairs when repeated', () => {
    const a = arr(
      { id: 'i1', sectionId: 'V' },
      { id: 'i2', sectionId: 'C', repeats: 2, extensionBars: 4, countInBars: 2 },
      { id: 'i3', sectionId: 'B' },
    );
    const { arrangement, changed } = repairAfterSplit(a, { leftId: 'C', rightId: 'C2', leftBeats: 16, rightBeats: 16 }, idFactory('n'));
    expect(changed).toBe(1);
    expect(shape(arrangement)).toEqual(['Vx1', 'Cx1', 'C2x1', 'Cx1', 'C2x1+4', 'Bx1']);
    expect(arrangement.items[1]).toMatchObject({ id: 'i2', countInBars: 2 });
    expect(arrangement.items[3]!.countInBars).toBeNull();
  });
});

describe('repair after merge', () => {
  it('folds a left-right pair back into one item', () => {
    const a = arr({ id: 'i1', sectionId: 'V' }, { id: 'i2', sectionId: 'V2', extensionBars: 2 }, { id: 'i3', sectionId: 'C' });
    const { arrangement, changed } = repairAfterMerge(a, { keptId: 'V', removedId: 'V2', keptBeats: 16, removedBeats: 16 });
    expect(shape(arrangement)).toEqual(['Vx1+2', 'Cx1']);
    expect(changed).toBe(1);
  });

  it('undoes a split exactly, even with repeats', () => {
    const before = arr({ id: 'i1', sectionId: 'C', repeats: 3, extensionBars: 4 });
    const split = repairAfterSplit(before, { leftId: 'C', rightId: 'C2', leftBeats: 8, rightBeats: 24 }, idFactory('n')).arrangement;
    expect(shape(repairAfterMerge(split, { keptId: 'C', removedId: 'C2', keptBeats: 8, removedBeats: 24 }).arrangement)).toEqual(['Cx3+4']);
  });

  it('points lone uses of the removed Section at the kept one', () => {
    const a = arr({ id: 'i1', sectionId: 'C2' }, { id: 'i2', sectionId: 'B' }, { id: 'i3', sectionId: 'C' });
    expect(shape(repairAfterMerge(a, { keptId: 'C', removedId: 'C2', keptBeats: 8, removedBeats: 8 }).arrangement)).toEqual(['Cx1', 'Bx1', 'Cx1']);
  });

  it('leaves items the merge did not touch alone', () => {
    const a = arr({ id: 'i1', sectionId: 'C' }, { id: 'i2', sectionId: 'C' }, { id: 'i3', sectionId: 'B' });
    const r = repairAfterMerge(a, { keptId: 'B', removedId: 'X', keptBeats: 8, removedBeats: 8 });
    expect(shape(r.arrangement)).toEqual(['Cx1', 'Cx1', 'Bx1']);
    expect(r.changed).toBe(0);
  });
});

describe('duplicate', () => {
  it('copies an item with its settings to a new position', () => {
    const a = arr({ id: 'a', sectionId: 'V' }, { id: 'b', sectionId: 'C', repeats: 2, extensionBars: 4 });
    expect(shape(duplicateItem(a, 'b', 'c', 0))).toEqual(['Cx2+4', 'Vx1', 'Cx2+4']);
  });
});

describe('Dynamic Cues survive section edits', () => {
  const withCues = arr({ id: 'i1', sectionId: 'C', repeats: 2, extensionBars: 2 });
  const item = withCues.items[0]!;
  const annotated: Arrangement = {
    ...withCues,
    items: [
      {
        ...item,
        // Chorus is 32 beats: split at 8 → left 8, right 24.
        cues: [
          { id: 'a', cue: 'all-in', atBeat: 4 }, // repeat 1, left half
          { id: 'b', cue: 'build', atBeat: 20 }, // repeat 1, right half
          { id: 'c', cue: 'last-time', atBeat: 33 }, // repeat 2, left half
          { id: 'm', cue: 'key-change', atBeat: 40 }, // repeat 2, right half start
          { id: 'd', cue: 'hold', atBeat: 66 }, // in the extension
        ],
      },
    ],
  };

  it('keeps each annotation at the same place in the music after a split', () => {
    const split = repairAfterSplit(annotated, { leftId: 'C', rightId: 'C2', leftBeats: 8, rightBeats: 24 }, idFactory('n')).arrangement;
    const where = (id: string) => {
      const i = split.items.findIndex((it) => it.cues.some((c) => c.id === id));
      const it = split.items[i]!;
      return [i, it.cues.find((a) => a.id === id)!.atBeat];
    };
    expect(where('a')).toEqual([0, 4]);
    expect(where('b')).toEqual([1, 12]);
    expect(where('c')).toEqual([2, 1]);
    expect(where('m')).toEqual([3, 0]);
    expect(where('d')).toEqual([3, 26]);
  });

  it('restores the original offsets when the split is undone by a merge', () => {
    const split = repairAfterSplit(annotated, { leftId: 'C', rightId: 'C2', leftBeats: 8, rightBeats: 24 }, idFactory('n')).arrangement;
    const merged = repairAfterMerge(split, { keptId: 'C', removedId: 'C2', keptBeats: 8, removedBeats: 24 }).arrangement;
    expect(merged.items).toHaveLength(1);
    const offsets = Object.fromEntries(merged.items[0]!.cues.map((a) => [a.id, a.atBeat]));
    expect(offsets).toEqual({ a: 4, b: 20, c: 33, d: 66, m: 40 });
  });
});

describe('dropIndex', () => {
  const items = ['a', 'u1', 'b', 'u2'].map((id) => newItem(id, id));
  it('maps a position among shown items to the full list', () => {
    expect(dropIndex(items, ['a', 'b'], 0)).toBe(0);
    expect(dropIndex(items, ['a', 'b'], 1)).toBe(2);
    expect(dropIndex(items, ['a', 'b'], 2)).toBe(3);
    // Moving `a` after `b`: the list without `a` is u1, b, u2.
    expect(dropIndex(items, ['a', 'b'], 1, 'a')).toBe(2);
    expect(dropIndex(items, [], 0)).toBe(4);
  });
});
