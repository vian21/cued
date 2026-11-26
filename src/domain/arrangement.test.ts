import { describe, expect, it } from 'vitest';
import {
  type Arrangement,
  type ArrangementItem,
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
    const { arrangement, changed } = repairAfterSplit(a, 'C', 'C2', idFactory('n'));
    expect(changed).toBe(1);
    expect(shape(arrangement)).toEqual(['Vx1', 'Cx1', 'C2x1', 'Cx1', 'C2x1+4', 'Bx1']);
    expect(arrangement.items[1]).toMatchObject({ id: 'i2', countInBars: 2 });
    expect(arrangement.items[3]!.countInBars).toBeNull();
  });
});

describe('repair after merge', () => {
  it('folds a left-right pair back into one item', () => {
    const a = arr({ id: 'i1', sectionId: 'V' }, { id: 'i2', sectionId: 'V2', extensionBars: 2 }, { id: 'i3', sectionId: 'C' });
    const { arrangement, changed } = repairAfterMerge(a, 'V', 'V2');
    expect(shape(arrangement)).toEqual(['Vx1+2', 'Cx1']);
    expect(changed).toBe(1);
  });

  it('undoes a split exactly, even with repeats', () => {
    const before = arr({ id: 'i1', sectionId: 'C', repeats: 3, extensionBars: 4 });
    const split = repairAfterSplit(before, 'C', 'C2', idFactory('n')).arrangement;
    expect(shape(repairAfterMerge(split, 'C', 'C2').arrangement)).toEqual(['Cx3+4']);
  });

  it('points lone uses of the removed Section at the kept one', () => {
    const a = arr({ id: 'i1', sectionId: 'C2' }, { id: 'i2', sectionId: 'B' }, { id: 'i3', sectionId: 'C' });
    expect(shape(repairAfterMerge(a, 'C', 'C2').arrangement)).toEqual(['Cx1', 'Bx1', 'Cx1']);
  });

  it('leaves items the merge did not touch alone', () => {
    const a = arr({ id: 'i1', sectionId: 'C' }, { id: 'i2', sectionId: 'C' }, { id: 'i3', sectionId: 'B' });
    const r = repairAfterMerge(a, 'B', 'X');
    expect(shape(r.arrangement)).toEqual(['Cx1', 'Cx1', 'Bx1']);
    expect(r.changed).toBe(0);
  });
});
