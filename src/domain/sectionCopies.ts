/**
 * Copies in a Song without a recording. A copied or repeated item plays new
 * bars of its own: a copy of its Section, inserted in the Song where the item
 * goes, with the same type, name, length, and tempo. No two items of such a
 * Song share bars, so editing one Chorus never changes another. The Drone is
 * not tied to Sections: the copy's bars take the Drone playing where they go.
 *
 * A Song with a recording replays the same audio instead: its copies and
 * repeats point to the same Section (ADR 0002).
 */
import { type ArrangementItem, type ItemId, insertItem, newItem } from './arrangement';
import type { SongDoc } from './set';
import { type SectionId, hasAudio, insertSectionCopy, sectionRange } from './song';

/**
 * Adds a copy of `item` at `index` in the Arrangement, playing a new copy of
 * its Section. The copy's bars go where the item goes: after the bars of the
 * item before it, so the Song's bars stay in Arrangement order and the copy
 * takes the Drone playing there. Null for a Song with a recording, or when the
 * Song would get too long.
 */
export function copyItem(doc: SongDoc, item: ArrangementItem, index: number, makeId: () => string): SongDoc | null {
  const items = doc.arrangement.items;
  const before = items[Math.min(items.length, Math.max(0, index)) - 1];
  const at = before ? sectionRange(doc.song, before.sectionId)?.endBeat : doc.song.startBeat;
  const sectionId = makeId();
  const song = insertSectionCopy(doc.song, item.sectionId, sectionId, { at });
  if (!song) return null;
  const id = makeId();
  const copy: ArrangementItem = { ...item, id, sectionId, repeats: 1, cues: item.cues.map((c, k) => ({ ...c, id: `${id}.c${k}` })) };
  return { song, arrangement: insertItem(doc.arrangement, copy, index) };
}

/** A new item at `index` playing a new copy of a Section (a Section dropped from the Browser). */
export function insertSectionCopyItem(doc: SongDoc, sectionId: SectionId, index: number | undefined, makeId: () => string): SongDoc | null {
  return copyItem(doc, newItem(makeId(), sectionId), index ?? doc.arrangement.items.length, makeId);
}

/** Whether an item added for `sectionId` must play a copy: the Song has no recording and an item already plays it. */
export function needsOwnBars(doc: SongDoc, sectionId: SectionId): boolean {
  return !hasAudio(doc.song) && doc.arrangement.items.some((i) => i.sectionId === sectionId);
}

/**
 * Gives every item of a Song without a recording bars of its own, for Sets
 * saved before copies were separate: an item replaying a Section already
 * played gets a copy, and an item with repeats becomes one item per pass. Each
 * Dynamic Cue goes to the pass it falls in. The Song sounds the same.
 */
export function unshareSections(doc: SongDoc, makeId: () => string): SongDoc {
  if (hasAudio(doc.song)) return doc;
  const shared = doc.arrangement.items.some((item, i, all) => item.repeats > 1 || all.findIndex((x) => x.sectionId === item.sectionId) !== i);
  if (!shared) return doc;
  let song = doc.song;
  // The Section the next copy of each Section goes after, so copies stay in Arrangement order.
  const lastCopy = new Map<SectionId, SectionId>();
  const items: ArrangementItem[] = [];
  for (const item of doc.arrangement.items) {
    const range = sectionRange(song, item.sectionId);
    const length = range ? range.endBeat - range.startBeat : 0;
    for (let pass = 0; pass < item.repeats; pass++) {
      let sectionId = item.sectionId;
      const after = lastCopy.get(item.sectionId);
      if (after) {
        const copyId = makeId();
        const copied = insertSectionCopy(song, after, copyId, { copyDrone: true });
        if (copied) [song, sectionId] = [copied, copyId];
      }
      lastCopy.set(item.sectionId, sectionId);
      items.push(passItem(item, pass, sectionId, length, makeId));
    }
  }
  return { song, arrangement: { ...doc.arrangement, items } };
}

/** Pass `pass` of a repeated item as an item of its own: the Count-In stays on the first, the extension on the last. */
function passItem(item: ArrangementItem, pass: number, sectionId: SectionId, length: number, makeId: () => string): ArrangementItem {
  const last = item.repeats - 1;
  const passOf = (atBeat: number) => (length > 0 ? Math.min(last, Math.floor(atBeat / length)) : 0);
  const id: ItemId = pass === 0 ? item.id : makeId();
  return {
    ...item,
    id,
    sectionId,
    repeats: 1,
    extensionBars: pass === last ? item.extensionBars : 0,
    countInBars: pass === 0 ? item.countInBars : null,
    cues: item.cues.filter((c) => passOf(c.atBeat) === pass).map((c) => ({ ...c, atBeat: c.atBeat - pass * length })),
  };
}
