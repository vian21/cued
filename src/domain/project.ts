/**
 * Set state and the one reducer that changes it.
 *
 * The state is a SetDoc: plain serializable data. Every edit is an Action. The
 * reducer is pure: new ids come in on the action (`idSeed`), so replaying an
 * action always gives the same result. Undo/redo wraps the reducer (see
 * history.ts).
 */
import {
  type Arrangement,
  type ArrangementItem,
  type CountInBars,
  type CueKind,
  type ItemId,
  type ItemPatch,
  addCue,
  duplicateItem,
  moveCue,
  removeCue,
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
import { type DroneRegionPatch, addDroneRegion, removeDroneRegion, updateDroneRegion } from './drone';
import type { SectionType } from './sectionTypes';
import { type Gap, type SetDoc, type SetTempo, type SongDoc, type TrackKind, type TrackPatch, NO_GAP, audioTrackOf, clampGap, clampSetTempo, newTrack, updateTrack } from './set';
import { signatureText } from './meter';
import {
  type AudioSource,
  type SectionId,
  type Song,
  addCut,
  appendUnmarked,
  createBlankSong,
  createSong,
  getSection,
  hasAudio,
  moveCut,
  removeCut,
  renameSection,
  setSectionType,
  sectionEndBeat,
  sectionIndex,
  sectionIndexAt,
  sectionRange,
  rippleSectionEnd,
  setSongTempo,
  splitSong,
  trimSong,
} from './song';
import { playedBars } from './projection';
import { copyItem, insertSectionCopyItem, needsOwnBars } from './sectionCopies';
import { type TempoMap, barBeatAt, barsBetween, beatAfterBars, beatAtBar } from './tempo';

type SetAction =
  | { type: 'set/rename'; title: string }
  | { type: 'set/setDefaultCountIn'; bars: CountInBars }
  | { type: 'set/setTempo'; tempo: SetTempo }
  | { type: 'set/setKey'; key: string | null }
  | {
      type: 'song/insert';
      songId: string;
      title: string;
      durationSec: number;
      tempo: TempoMap;
      source: AudioSource;
      /** Audio Track for the recording; the first one when left out. */
      trackId?: string;
      /** Position in the Set; the end when left out. */
      index?: number;
      idSeed: string;
    }
  | {
      /** A Song without a recording, `bars` long. */
      type: 'song/create';
      songId: string;
      title: string;
      bars: number;
      tempo: TempoMap;
      key: string | null;
      index?: number;
      idSeed: string;
    }
  | { type: 'song/remove'; songId: string }
  | { type: 'song/move'; songId: string; toIndex: number }
  | { type: 'song/setGap'; songId: string; gap: Gap }
  | { type: 'track/add'; kind: TrackKind; index?: number; idSeed: string; /** Defaults to the kind's English label. */ name?: string }
  | { type: 'track/remove'; trackId: string }
  | { type: 'track/move'; trackId: string; toIndex: number }
  | { type: 'track/update'; trackId: string; patch: TrackPatch };

type SongAction =
  | { type: 'song/rename'; songId: string; title: string }
  | { type: 'song/setTempo'; songId: string; tempo: TempoMap }
  | { type: 'song/setKey'; songId: string; key: string | null }
  | { type: 'song/addDroneRegion'; songId: string; beat: number; key: string | null; idSeed: string }
  | { type: 'song/updateDroneRegion'; songId: string; regionId: string; patch: DroneRegionPatch }
  | { type: 'song/removeDroneRegion'; songId: string; regionId: string }
  | { type: 'song/setAudioTrack'; songId: string; trackId: string }
  | { type: 'cut/add'; songId: string; beat: number; idSeed: string }
  | { type: 'cut/move'; songId: string; sectionId: SectionId; beat: number }
  | { type: 'cut/remove'; songId: string; sectionId: SectionId }
  | { type: 'section/rename'; songId: string; sectionId: SectionId; name: string }
  | { type: 'section/setType'; songId: string; sectionId: SectionId; sectionType: SectionType | null }
  /**
   * Marks `bars` bars of the unmarked Section at Song beat `beat` as a Section
   * of `sectionType` (cutting as needed). With a recording it starts at `beat`;
   * without one it starts where the unmarked Section does, so no empty space is
   * left before it.
   */
  | { type: 'section/mark'; songId: string; beat: number; bars: number; sectionType: SectionType; idSeed: string }
  /**
   * Moves one edge of a Section to Song beat `beat`. An edge against an unmarked
   * Section takes its space (and absorbs it when it reaches its far side); the
   * end edge of a Song without a recording moves the later Sections with it.
   */
  | { type: 'section/resize'; songId: string; sectionId: SectionId; edge: 'start' | 'end'; beat: number; idSeed: string }
  /** The Section settings sheet in one undo step. `bars` is left out to keep the length. */
  | { type: 'section/edit'; songId: string; sectionId: SectionId; name: string; sectionType: SectionType; bars?: number; idSeed: string }
  /**
   * Sets how many bars a Song without a recording plays (see `playedBars`). The
   * change lands at the end of the Arrangement, in unmarked bars: an unmarked last
   * Section played once grows or shrinks, or a new one is added after the last
   * item. Shortening also takes back the last item's extension. Marked Sections
   * are never cut or lengthened.
   */
  | { type: 'song/setLength'; songId: string; bars: number; idSeed: string }
  /** The Song settings sheet in one undo step. `bars` is the played length of a Song without a recording. */
  | {
      type: 'song/edit';
      songId: string;
      title: string;
      key: string | null;
      opening: SetTempo;
      bars?: number;
      idSeed: string;
    }
  | { type: 'item/insert'; songId: string; sectionId: SectionId; index?: number; idSeed: string }
  | { type: 'item/remove'; songId: string; itemId: ItemId }
  | { type: 'item/move'; songId: string; itemId: ItemId; toIndex: number }
  | { type: 'item/duplicate'; songId: string; itemId: ItemId; toIndex: number; idSeed: string }
  | { type: 'item/update'; songId: string; itemId: ItemId; patch: ItemPatch }
  /** Moves one item's audio to an Audio Track; the Song's other items stay where they are. */
  | { type: 'item/setAudioTrack'; songId: string; itemId: ItemId; trackId: string }
  | { type: 'arrangement/setDefaultCountIn'; songId: string; bars: CountInBars }
  | { type: 'arrangement/resetToSongOrder'; songId: string; idSeed: string }
  | { type: 'cue/add'; songId: string; itemId: ItemId; cue: string; kind?: CueKind; atBeat: number; idSeed: string }
  | { type: 'cue/move'; songId: string; cueId: string; toItemId: ItemId; atBeat: number }
  | { type: 'cue/remove'; songId: string; cueId: string }
  | { type: 'song/trim'; songId: string; edge: 'start' | 'end'; beat: number; idSeed: string }
  | { type: 'song/split'; songId: string; beat: number; newSongId: string; idSeed: string };

export type Action = SetAction | SongAction;

/**
 * What an edit did besides the edit itself, such as Arrangement Items that were
 * repaired. The UI words it (in the user's language) for the toast. A
 * `section` of null is a Section that was not found.
 */
export type Notice =
  | { kind: 'songRemoved'; song: string }
  | { kind: 'trackDeleted'; track: string }
  | { kind: 'sectionSplit'; section: string | null; itemsUpdated: number }
  | { kind: 'sectionsMerged'; section: string | null; itemsUpdated: number }
  | { kind: 'mergedByTempo'; sections: number; itemsUpdated: number }
  | { kind: 'songTrimmed'; edge: 'start' | 'end'; itemsRemoved: number }
  | { kind: 'songSplit'; song: string }
  | { kind: 'arrangementReset' }
  | { kind: 'undone' }
  | { kind: 'redone' };

interface ReduceResult {
  state: SetDoc;
  notice: Notice | null;
}

export function reduce(state: SetDoc, action: Action): ReduceResult {
  return isSetAction(action) ? reduceSet(state, action) : reduceSong(state, action);
}

const SET_ACTIONS = new Set<Action['type']>([
  'set/rename',
  'set/setDefaultCountIn',
  'set/setTempo',
  'set/setKey',
  'song/insert',
  'song/create',
  'song/remove',
  'song/move',
  'song/setGap',
  'track/add',
  'track/remove',
  'track/move',
  'track/update',
]);
const isSetAction = (action: Action): action is SetAction => SET_ACTIONS.has(action.type);

function reduceSet(state: SetDoc, action: SetAction): ReduceResult {
  switch (action.type) {
    case 'set/rename': {
      const title = action.title.trim();
      return ok(title && title !== state.title ? { ...state, title } : state);
    }
    case 'set/setDefaultCountIn': {
      let changed = false;
      const songs = mapValues(state.songs, (doc) => {
        const arrangement = setDefaultCountIn(doc.arrangement, action.bars);
        if (arrangement === doc.arrangement) return doc;
        changed = true;
        return { ...doc, arrangement };
      });
      return ok(changed ? { ...state, songs } : state);
    }
    case 'set/setTempo': {
      const tempo = clampSetTempo(action.tempo);
      return ok(JSON.stringify(tempo) === JSON.stringify(state.tempo) ? state : { ...state, tempo });
    }
    case 'set/setKey': {
      const key = action.key?.trim() || null;
      return ok(key === state.key ? state : { ...state, key });
    }
    case 'song/insert':
    case 'song/create': {
      if (state.songs[action.songId]) return ok(state);
      const ids = idFactory(action.idSeed);
      const firstSectionId = ids();
      const song: Song =
        action.type === 'song/create'
          ? { ...createBlankSong({ id: action.songId, title: action.title, bars: action.bars, tempo: action.tempo, firstSectionId }), key: action.key }
          : {
              ...createSong({ id: action.songId, title: action.title, durationSec: action.durationSec, tempo: action.tempo, firstSectionId, source: action.source }),
              // A recording starts in the Set's key, so a Drone set up before it carries on.
              key: state.key,
              ...(action.trackId ? { audioTrackId: action.trackId } : {}),
            };
      const arrangement = insertItem(emptyArrangement(), newItem(ids(), firstSectionId));
      const order = [...state.order];
      order.splice(clamp(action.index ?? order.length, 0, order.length), 0, { songId: song.id, gapBefore: NO_GAP });
      return ok({ ...state, songs: { ...state.songs, [song.id]: { song, arrangement } }, order });
    }
    case 'song/remove': {
      if (!state.songs[action.songId]) return ok(state);
      const { [action.songId]: removed, ...songs } = state.songs;
      return { state: { ...state, songs, order: state.order.filter((e) => e.songId !== action.songId) }, notice: { kind: 'songRemoved', song: removed!.song.title } };
    }
    case 'song/move': {
      const from = state.order.findIndex((e) => e.songId === action.songId);
      const to = clamp(action.toIndex, 0, state.order.length - 1);
      if (from < 0 || from === to) return ok(state);
      const order = [...state.order];
      const [entry] = order.splice(from, 1);
      order.splice(to, 0, entry!);
      return ok({ ...state, order });
    }
    case 'song/setGap': {
      const gap = clampGap(action.gap);
      let changed = false;
      const order = state.order.map((e) => {
        if (e.songId !== action.songId || (e.gapBefore.unit === gap.unit && e.gapBefore.value === gap.value)) return e;
        changed = true;
        return { ...e, gapBefore: gap };
      });
      return ok(changed ? { ...state, order } : state);
    }
    case 'track/add': {
      const tracks = [...state.tracks];
      tracks.splice(clamp(action.index ?? tracks.length, 0, tracks.length), 0, newTrack(idFactory(action.idSeed)(), action.kind, action.name));
      return ok({ ...state, tracks });
    }
    case 'track/remove': {
      const track = state.tracks.find((t) => t.id === action.trackId);
      if (!track) return ok(state);
      return { state: { ...state, tracks: state.tracks.filter((t) => t !== track) }, notice: { kind: 'trackDeleted', track: track.name } };
    }
    case 'track/move': {
      const from = state.tracks.findIndex((t) => t.id === action.trackId);
      const to = clamp(action.toIndex, 0, state.tracks.length - 1);
      if (from < 0 || from === to) return ok(state);
      const tracks = [...state.tracks];
      const [track] = tracks.splice(from, 1);
      tracks.splice(to, 0, track!);
      return ok({ ...state, tracks });
    }
    case 'track/update': {
      let changed = false;
      const tracks = state.tracks.map((t) => {
        if (t.id !== action.trackId) return t;
        const next = updateTrack(t, action.patch);
        if (JSON.stringify(next) === JSON.stringify(t)) return t;
        changed = true;
        return next;
      });
      return ok(changed ? { ...state, tracks } : state);
    }
  }
}

function reduceSong(state: SetDoc, action: SongAction): ReduceResult {
  const doc = state.songs[action.songId];
  if (!doc) return ok(state);
  const put = (next: SongDoc, notice: Notice | null = null): ReduceResult => {
    if (next.song === doc.song && next.arrangement === doc.arrangement) return ok(state);
    return { state: { ...state, songs: { ...state.songs, [action.songId]: next } }, notice };
  };
  const { song, arrangement } = doc;

  switch (action.type) {
    case 'song/rename':
      return put({ ...doc, song: { ...song, title: action.title.trim() || song.title } });

    case 'song/setKey':
      // Drone regions with no key of their own follow the Song's key.
      return put({ ...doc, song: { ...song, key: action.key?.trim() || null } });

    case 'song/addDroneRegion': {
      const key = action.key?.trim() || null;
      return put({ ...doc, song: addDroneRegion(song, idFactory(action.idSeed)(), action.beat, key) });
    }
    case 'song/updateDroneRegion':
      return put({ ...doc, song: updateDroneRegion(song, action.regionId, action.patch) });
    case 'song/removeDroneRegion':
      return put({ ...doc, song: removeDroneRegion(song, action.regionId) });

    case 'song/setAudioTrack': {
      // Moves the whole Song, including items moved on their own.
      const track = state.tracks.find((t) => t.id === action.trackId);
      const moved = arrangement.items.some((i) => i.audioTrackId !== undefined);
      if (track?.kind !== 'audio' || (song.audioTrackId === track.id && !moved)) return ok(state);
      const items = arrangement.items.map(({ audioTrackId: _, ...i }) => i);
      return put({ song: { ...song, audioTrackId: track.id }, arrangement: { ...arrangement, items } });
    }

    case 'song/setTempo': {
      const { song: next, merges } = setSongTempo(song, action.tempo);
      let arr = arrangement;
      let changed = 0;
      for (const m of merges) {
        const r = repairAfterMerge(arr, { ...m, keptBeats: rangeBeats(song, m.keptId), removedBeats: rangeBeats(song, m.removedId) });
        arr = r.arrangement;
        changed += r.changed;
      }
      const notice: Notice | null = merges.length ? { kind: 'mergedByTempo', sections: merges.length, itemsUpdated: changed } : null;
      return put({ song: next, arrangement: arr }, notice);
    }

    case 'cut/add': {
      const cut = cutSection(doc, action.beat, idFactory(action.idSeed));
      if (!cut) return ok(state);
      const section = getSection(song, cut.leftId)?.name ?? null;
      return put(cut.doc, { kind: 'sectionSplit', section, itemsUpdated: cut.changed });
    }
    case 'cut/move':
      return put({ ...doc, song: moveCut(song, action.sectionId, action.beat) });
    case 'cut/remove': {
      const merge = removeCut(song, action.sectionId);
      if (!merge) return ok(state);
      const repair = repairAfterMerge(arrangement, {
        keptId: merge.keptId,
        removedId: merge.removedId,
        keptBeats: rangeBeats(song, merge.keptId),
        removedBeats: rangeBeats(song, merge.removedId),
      });
      const section = getSection(song, merge.keptId)?.name ?? null;
      return put({ song: merge.song, arrangement: repair.arrangement }, { kind: 'sectionsMerged', section, itemsUpdated: repair.changed });
    }

    case 'section/rename':
      return put({ ...doc, song: renameSection(song, action.sectionId, action.name) });
    case 'section/setType':
      return put({ ...doc, song: setSectionType(song, action.sectionId, action.sectionType) });

    case 'section/mark': {
      const ids = idFactory(action.idSeed);
      const i = sectionIndexAt(song, Math.round(action.beat));
      if (i < 0 || song.sections[i]!.type !== null) return ok(state);
      const at = hasAudio(song) ? Math.round(action.beat) : song.sections[i]!.startBeat;
      const end = Math.min(sectionEndBeat(song, i), beatAtBar(song.tempo, barBeatAt(song.tempo, at).bar + Math.max(1, Math.round(action.bars))));
      let next = state;
      const step = (a: SongAction) => (next = reduceSong(next, a).state);
      step({ type: 'cut/add', songId: song.id, beat: at, idSeed: ids() });
      step({ type: 'cut/add', songId: song.id, beat: end, idSeed: ids() });
      const marked = next.songs[song.id]!.song.sections.find((s) => s.startBeat === at) ?? next.songs[song.id]!.song.sections[i]!;
      step({ type: 'section/setType', songId: song.id, sectionId: marked.id, sectionType: action.sectionType });
      return { state: next, notice: null };
    }

    case 'section/resize': {
      const i = sectionIndex(song, action.sectionId);
      if (i < 0) return ok(state);
      const ids = idFactory(action.idSeed);
      const beat = Math.round(action.beat);
      const section = song.sections[i]!;
      const run = (a: SongAction) => reduceSong(state, a);
      if (action.edge === 'start') {
        const prev = song.sections[i - 1];
        if (!prev) return run({ type: 'song/trim', songId: song.id, edge: 'start', beat, idSeed: ids() });
        if (prev.type !== null || beat > prev.startBeat) return run({ type: 'cut/move', songId: song.id, sectionId: section.id, beat });
        // Absorb the unmarked Section before: merge, then the merged Section takes this one's type and name.
        let next = reduceSong(state, { type: 'cut/remove', songId: song.id, sectionId: section.id }).state;
        next = reduceSong(next, { type: 'section/setType', songId: song.id, sectionId: prev.id, sectionType: section.type }).state;
        next = reduceSong(next, { type: 'section/rename', songId: song.id, sectionId: prev.id, name: section.name }).state;
        return ok(next);
      }
      const after = song.sections[i + 1];
      if (!after) return run({ type: 'song/trim', songId: song.id, edge: 'end', beat, idSeed: ids() });
      if (after.type === null) {
        if (beat < sectionEndBeat(song, i + 1)) return run({ type: 'cut/move', songId: song.id, sectionId: after.id, beat });
        return run({ type: 'cut/remove', songId: song.id, sectionId: after.id });
      }
      if (!hasAudio(song)) return put({ ...doc, song: rippleSectionEnd(song, section.id, beat) });
      return run({ type: 'cut/move', songId: song.id, sectionId: after.id, beat });
    }

    case 'section/edit': {
      const ids = idFactory(action.idSeed);
      let next = state;
      const step = (a: SongAction) => (next = reduceSong(next, a).state);
      step({ type: 'section/setType', songId: song.id, sectionId: action.sectionId, sectionType: action.sectionType });
      step({ type: 'section/rename', songId: song.id, sectionId: action.sectionId, name: action.name });
      const range = sectionRange(song, action.sectionId);
      if (range && action.bars !== undefined) {
        const end = beatAfterBars(song.tempo, range.startBeat, Math.max(1, Math.round(action.bars)));
        if (end !== range.endBeat) step({ type: 'section/resize', songId: song.id, sectionId: action.sectionId, edge: 'end', beat: end, idSeed: ids() });
      }
      return ok(next);
    }

    case 'song/edit': {
      const ids = idFactory(action.idSeed);
      let next = state;
      const step = (a: SongAction) => {
        const r = reduceSong(next, a);
        next = r.state;
        return r.notice;
      };
      step({ type: 'song/rename', songId: song.id, title: action.title });
      step({ type: 'song/setKey', songId: song.id, key: action.key });
      const first = song.tempo.segments[0]!;
      const { bpm, ...meter } = action.opening;
      // The same signature keeps its accents; a new one starts from its default accents.
      const sameSignature = signatureText(first) === signatureText(meter);
      const notice =
        first.bpm !== bpm || !sameSignature
          ? step({
              type: 'song/setTempo',
              songId: song.id,
              tempo: { ...song.tempo, segments: [sameSignature ? { ...first, bpm } : { startBeat: first.startBeat, bpm, ...meter }, ...song.tempo.segments.slice(1)] },
            })
          : null;
      if (action.bars !== undefined) step({ type: 'song/setLength', songId: song.id, bars: action.bars, idSeed: ids() });
      return { state: next, notice };
    }

    case 'song/setLength': {
      const end = arrangementEnd(song, arrangement);
      if (hasAudio(song) || !end) return ok(state);
      const { last, section, tail } = end;
      let delta = Math.max(1, Math.round(action.bars)) - playedBars(song, arrangement);
      let next = state;
      const step = (a: SongAction) => (next = reduceSong(next, a).state);
      const moveEnd = (bars: number) => {
        const end = beatAfterBars(song.tempo, section.startBeat, Math.round(barsBetween(song.tempo, section.startBeat, song.endBeat)) + bars);
        // Shortened to nothing, the tail goes, unless it is the only Section.
        step({ type: 'song/trim', songId: song.id, edge: 'end', beat: end, idSeed: action.idSeed });
      };
      if (delta > 0 && tail) moveEnd(delta);
      else if (delta > 0) {
        const ids = idFactory(action.idSeed);
        const grown = appendUnmarked(song, delta, ids());
        const added = grown.sections[grown.sections.length - 1]!;
        if (grown !== song) next = put({ song: grown, arrangement: insertItem(arrangement, newItem(ids(), added.id)) }).state;
      } else if (delta < 0) {
        const fromExtension = Math.min(last.extensionBars, -delta);
        if (fromExtension > 0) step({ type: 'item/update', songId: song.id, itemId: last.id, patch: { extensionBars: last.extensionBars - fromExtension } });
        delta += fromExtension;
        if (delta < 0 && tail) moveEnd(delta);
      }
      return ok(next);
    }

    case 'item/insert': {
      if (!getSection(song, action.sectionId)) return ok(state);
      // In a Song without a recording, playing a Section again plays a copy of it.
      if (needsOwnBars(doc, action.sectionId)) {
        const copied = insertSectionCopyItem(doc, action.sectionId, action.index, idFactory(action.idSeed));
        return copied ? put(copied) : ok(state);
      }
      const item: ArrangementItem = newItem(idFactory(action.idSeed)(), action.sectionId);
      return put({ ...doc, arrangement: insertItem(arrangement, item, action.index) });
    }
    case 'item/remove': {
      const item = arrangement.items.find((i) => i.id === action.itemId);
      if (!item) return ok(state);
      if (arrangement.items.length > 1) return put({ ...doc, arrangement: removeItem(arrangement, action.itemId) });
      // A Song keeps at least one item, or it would vanish from the Set: deleting its only
      // Section unmarks it instead, playing it once as is.
      const section = getSection(song, item.sectionId);
      if (!section?.type) return ok(state);
      return put({
        song: setSectionType(song, section.id, null),
        arrangement: updateItem(arrangement, item.id, { repeats: 1, extensionBars: 0, countInBars: null }),
      });
    }
    case 'item/move':
      return put({ ...doc, arrangement: moveItem(arrangement, action.itemId, action.toIndex) });
    case 'item/duplicate': {
      const item = arrangement.items.find((i) => i.id === action.itemId);
      if (item && !hasAudio(song)) {
        const copied = copyItem(doc, item, action.toIndex, idFactory(action.idSeed));
        return copied ? put(copied) : ok(state);
      }
      return put({ ...doc, arrangement: duplicateItem(arrangement, action.itemId, idFactory(action.idSeed)(), action.toIndex) });
    }
    case 'item/update': {
      // A Song without a recording repeats by copying (item/duplicate), so its items play once.
      const patch = hasAudio(song) ? action.patch : { ...action.patch, ...(action.patch.repeats !== undefined ? { repeats: 1 } : {}) };
      return put({ ...doc, arrangement: updateItem(arrangement, action.itemId, patch) });
    }
    case 'item/setAudioTrack': {
      const item = arrangement.items.find((i) => i.id === action.itemId);
      const track = state.tracks.find((t) => t.id === action.trackId);
      if (!item || track?.kind !== 'audio' || audioTrackOf(state, song, item) === track.id) return ok(state);
      // Back on the Song's Track, the item follows the Song again.
      const { audioTrackId: _, ...rest } = item;
      const next = audioTrackOf(state, song) === track.id ? rest : { ...rest, audioTrackId: track.id };
      return put({ ...doc, arrangement: { ...arrangement, items: arrangement.items.map((i) => (i === item ? next : i)) } });
    }
    case 'arrangement/setDefaultCountIn':
      return put({ ...doc, arrangement: setDefaultCountIn(arrangement, action.bars) });

    case 'arrangement/resetToSongOrder': {
      const ids = idFactory(action.idSeed);
      const items = song.sections.map((s) => newItem(ids(), s.id));
      return put({ ...doc, arrangement: { ...arrangement, items } }, { kind: 'arrangementReset' });
    }

    case 'cue/add':
      return put({
        ...doc,
        arrangement: addCue(arrangement, action.itemId, { id: idFactory(action.idSeed)(), cue: action.cue, ...(action.kind && action.kind !== 'cue' ? { kind: action.kind } : {}), atBeat: Math.max(0, action.atBeat) }),
      });
    case 'cue/move':
      return put({ ...doc, arrangement: moveCue(arrangement, action.cueId, action.toItemId, action.atBeat) });
    case 'cue/remove':
      return put({ ...doc, arrangement: removeCue(arrangement, action.cueId) });

    case 'song/trim': {
      const trimmed = trimSong(song, action.edge, action.beat);
      if (!trimmed) return ok(state);
      const removed = new Set(trimmed.removed);
      const kept = { ...arrangement, items: arrangement.items.filter((i) => !removed.has(i.sectionId)) };
      const dropped = arrangement.items.length - kept.items.length;
      const notice: Notice = { kind: 'songTrimmed', edge: action.edge, itemsRemoved: dropped };
      return put({ song: trimmed.song, arrangement: withItems(trimmed.song, kept, idFactory(action.idSeed)) }, notice);
    }

    case 'song/split': {
      if (state.songs[action.newSongId]) return ok(state);
      const ids = idFactory(action.idSeed);
      const beat = Math.round(action.beat);
      let current: SongDoc = doc;
      // The new Song starts at a Cut Marker, so cut there first if needed.
      if (!song.sections.some((s) => s.startBeat === beat)) {
        const cut = cutSection(doc, beat, ids);
        if (!cut) return ok(state);
        current = cut.doc;
      }
      const parts = splitSong(current.song, beat, action.newSongId, `${song.title} (2)`);
      if (!parts) return ok(state);
      const rightIds = new Set(parts.right.sections.map((s) => s.id));
      const leftArr = { ...current.arrangement, items: current.arrangement.items.filter((i) => !rightIds.has(i.sectionId)) };
      const rightArr = { ...current.arrangement, items: current.arrangement.items.filter((i) => rightIds.has(i.sectionId)) };
      const order = [...state.order];
      order.splice(order.findIndex((e) => e.songId === song.id) + 1, 0, { songId: action.newSongId, gapBefore: NO_GAP });
      return {
        state: {
          ...state,
          songs: {
            ...state.songs,
            [song.id]: { song: parts.left, arrangement: withItems(parts.left, leftArr, ids) },
            [action.newSongId]: { song: parts.right, arrangement: withItems(parts.right, rightArr, ids) },
          },
          order,
        },
        notice: { kind: 'songSplit', song: song.title },
      };
    }
  }
}

/** A Song with no Arrangement Items would vanish from the timeline, so it gets its Sections in order. */
/**
 * The end of an Arrangement that `song/setLength` changes: the last item, and
 * whether it plays the Song's unmarked last Section once (the tail), which can
 * grow or shrink with the Song end.
 */
function arrangementEnd(song: Song, arrangement: Arrangement) {
  const last = arrangement.items[arrangement.items.length - 1];
  if (!last) return null;
  const i = sectionIndex(song, last.sectionId);
  const section = song.sections[i]!;
  const tail =
    i === song.sections.length - 1 && section.type === null && last.repeats === 1 && arrangement.items.every((it) => it === last || it.sectionId !== section.id);
  return { last, section, tail };
}

/** The fewest bars `song/setLength` can make a Song play: all but the last item's extension and the tail. */
export function minPlayedBars(song: Song, arrangement: Arrangement): number {
  const end = arrangementEnd(song, arrangement);
  if (!end) return 1;
  const tailBars = end.tail ? Math.round(barsBetween(song.tempo, end.section.startBeat, song.endBeat)) : 0;
  return Math.max(1, playedBars(song, arrangement) - end.last.extensionBars - tailBars);
}

function withItems(song: Song, arrangement: Arrangement, makeId: () => string): Arrangement {
  if (arrangement.items.length > 0) return arrangement;
  return { ...arrangement, items: song.sections.map((s) => newItem(makeId(), s.id)) };
}

function rangeBeats(song: Song, sectionId: SectionId): number {
  const r = sectionRange(song, sectionId);
  return r ? r.endBeat - r.startBeat : 0;
}

/**
 * Places a Cut Marker at `beat` and keeps the Arrangement in step: every item
 * of the cut Section becomes one item per half (repairAfterSplit). Null when no
 * cut is possible there.
 */
function cutSection(doc: SongDoc, beat: number, ids: () => string): { doc: SongDoc; leftId: SectionId; changed: number } | null {
  const split = addCut(doc.song, beat, ids());
  if (!split) return null;
  const left = sectionRange(split.song, split.leftId)!;
  const right = sectionRange(split.song, split.rightId)!;
  const repair = repairAfterSplit(
    doc.arrangement,
    { leftId: split.leftId, rightId: split.rightId, leftBeats: left.endBeat - left.startBeat, rightBeats: right.endBeat - right.startBeat },
    ids,
  );
  return { doc: { song: split.song, arrangement: repair.arrangement }, leftId: split.leftId, changed: repair.changed };
}

function ok(state: SetDoc): ReduceResult {
  return { state, notice: null };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function mapValues<T>(record: Readonly<Record<string, T>>, fn: (value: T) => T): Record<string, T> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, fn(v)]));
}

/** Ids derived from a seed, in order: `${seed}.0`, `${seed}.1`, ... */
export function idFactory(seed: string): () => string {
  let n = 0;
  return () => `${seed}.${n++}`;
}
