/**
 * Project state and the one reducer that changes it.
 *
 * The state is plain serializable data. Every edit is an Action. The reducer is
 * pure: new ids come in on the action (`idSeed`), so replaying an action always
 * gives the same result. Undo/redo wraps the reducer (see history.ts).
 */
import {
  type Arrangement,
  type ArrangementItem,
  type CountInBars,
  type ItemId,
  type ItemPatch,
  emptyArrangement,
  insertItem,
  moveItem,
  newItem,
  removeItem,
  repairAfterMerge,
  repairAfterSplit,
  setDefaultCountIn,
  updateItem,
} from './arrangement';
import type { SectionType } from './sectionTypes';
import {
  type SectionId,
  type Song,
  addCut,
  createSong,
  getSection,
  moveCut,
  removeCut,
  renameSection,
  setSectionType,
  setSongTempo,
} from './song';
import type { TempoMap } from './tempo';

export interface SongDoc {
  song: Song;
  arrangement: Arrangement;
}

export interface ProjectState {
  songs: Readonly<Record<string, SongDoc>>;
  songOrder: readonly string[];
}

export const emptyProject = (): ProjectState => ({ songs: {}, songOrder: [] });

export type Action =
  | { type: 'song/create'; songId: string; title: string; durationSec: number; tempo: TempoMap; idSeed: string }
  | { type: 'song/remove'; songId: string }
  | { type: 'song/rename'; songId: string; title: string }
  | { type: 'song/setTempo'; songId: string; tempo: TempoMap }
  | { type: 'cut/add'; songId: string; beat: number; idSeed: string }
  | { type: 'cut/move'; songId: string; sectionId: SectionId; beat: number }
  | { type: 'cut/remove'; songId: string; sectionId: SectionId }
  | { type: 'section/rename'; songId: string; sectionId: SectionId; name: string }
  | { type: 'section/setType'; songId: string; sectionId: SectionId; sectionType: SectionType }
  | { type: 'item/insert'; songId: string; sectionId: SectionId; index?: number; idSeed: string }
  | { type: 'item/remove'; songId: string; itemId: ItemId }
  | { type: 'item/move'; songId: string; itemId: ItemId; toIndex: number }
  | { type: 'item/update'; songId: string; itemId: ItemId; patch: ItemPatch }
  | { type: 'arrangement/setDefaultCountIn'; songId: string; bars: CountInBars };

export interface ReduceResult {
  state: ProjectState;
  /** A short message about side effects, such as Arrangement Items that were repaired. */
  notice: string | null;
}

export function reduce(state: ProjectState, action: Action): ReduceResult {
  if (action.type === 'song/create') {
    const ids = idFactory(action.idSeed);
    const firstSectionId = ids();
    const song = createSong({ id: action.songId, title: action.title, durationSec: action.durationSec, tempo: action.tempo, firstSectionId });
    const arrangement = insertItem(emptyArrangement(), newItem(ids(), firstSectionId));
    return ok({ songs: { ...state.songs, [song.id]: { song, arrangement } }, songOrder: [...state.songOrder, song.id] });
  }

  const doc = state.songs[action.songId];
  if (!doc) return ok(state);
  const put = (next: SongDoc, notice: string | null = null): ReduceResult => {
    if (next.song === doc.song && next.arrangement === doc.arrangement) return ok(state);
    return { state: { ...state, songs: { ...state.songs, [action.songId]: next } }, notice };
  };
  const { song, arrangement } = doc;

  switch (action.type) {
    case 'song/remove': {
      const { [action.songId]: _removed, ...songs } = state.songs;
      return ok({ songs, songOrder: state.songOrder.filter((id) => id !== action.songId) });
    }
    case 'song/rename':
      return put({ ...doc, song: { ...song, title: action.title.trim() || song.title } });

    case 'song/setTempo': {
      const { song: next, merges } = setSongTempo(song, action.tempo);
      let arr = arrangement;
      let changed = 0;
      for (const m of merges) {
        const r = repairAfterMerge(arr, m.keptId, m.removedId);
        arr = r.arrangement;
        changed += r.changed;
      }
      const notice = merges.length ? `${plural(merges.length, 'Section')} merged by tempo change · ${plural(changed, 'item')} updated` : null;
      return put({ song: next, arrangement: arr }, notice);
    }

    case 'cut/add': {
      const ids = idFactory(action.idSeed);
      const split = addCut(song, action.beat, ids());
      if (!split) return ok(state);
      const repair = repairAfterSplit(arrangement, split.leftId, split.rightId, ids);
      const name = getSection(song, split.leftId)?.name ?? 'Section';
      return put({ song: split.song, arrangement: repair.arrangement }, repairNotice(`Split ${name}`, repair.changed));
    }
    case 'cut/move':
      return put({ ...doc, song: moveCut(song, action.sectionId, action.beat) });
    case 'cut/remove': {
      const merge = removeCut(song, action.sectionId);
      if (!merge) return ok(state);
      const repair = repairAfterMerge(arrangement, merge.keptId, merge.removedId);
      const name = getSection(song, merge.keptId)?.name ?? 'Section';
      return put({ song: merge.song, arrangement: repair.arrangement }, repairNotice(`Merged into ${name}`, repair.changed));
    }

    case 'section/rename':
      return put({ ...doc, song: renameSection(song, action.sectionId, action.name) });
    case 'section/setType':
      return put({ ...doc, song: setSectionType(song, action.sectionId, action.sectionType) });

    case 'item/insert': {
      if (!getSection(song, action.sectionId)) return ok(state);
      const item: ArrangementItem = newItem(idFactory(action.idSeed)(), action.sectionId);
      return put({ ...doc, arrangement: insertItem(arrangement, item, action.index) });
    }
    case 'item/remove':
      return put({ ...doc, arrangement: removeItem(arrangement, action.itemId) });
    case 'item/move':
      return put({ ...doc, arrangement: moveItem(arrangement, action.itemId, action.toIndex) });
    case 'item/update':
      return put({ ...doc, arrangement: updateItem(arrangement, action.itemId, action.patch) });
    case 'arrangement/setDefaultCountIn':
      return put({ ...doc, arrangement: setDefaultCountIn(arrangement, action.bars) });
  }
}

function ok(state: ProjectState): ReduceResult {
  return { state, notice: null };
}

function repairNotice(prefix: string, changed: number): string {
  return changed > 0 ? `${prefix} · ${plural(changed, 'arrangement item')} updated` : prefix;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Ids derived from a seed, in order: `${seed}.0`, `${seed}.1`, ... */
export function idFactory(seed: string): () => string {
  let n = 0;
  return () => `${seed}.${n++}`;
}
