/**
 * Commands shared by the menu bar, key commands, context menus, and the
 * Arrangement list, so each behaves the same wherever it is triggered.
 * Positions are output beats on the Set timeline unless named otherwise.
 */
import type { CountInBars } from '../../domain/arrangement';
import type { DroneRegionPatch } from '../../domain/drone';
import { type MeterFields, accentsOf, accentsText, defaultAccents, meterFields, parseAccents, parseSignature, signatureText } from '../../domain/meter';
import { SONG_KEYS } from '../../domain/keys';
import { type Action, minPlayedBars } from '../../domain/project';
import { playedBars } from '../../domain/projection';
import { addTap, tapBpm } from '../../domain/tapTempo';
import { type Gap, type Track, type TrackKind, MAX_GAP_BARS, MAX_GAP_SEC, audioIdsOf, clickKitFor, setTempoMap } from '../../domain/set';

type ClickTrack = Extract<Track, { kind: 'metronome' }>;
import { type SectionType, SECTION_TYPES, defaultSectionName } from '../../domain/sectionTypes';
import { MAX_SONG_BEATS, getSection, hasAudio, sectionRange } from '../../domain/song';
import { itemSpan, songAt, songSpan, sourceAt, sourceNear } from '../../domain/setProjection';
import {
  MAX_BPM,
  MIN_BPM,
  barBeatAt,
  barStartAtOrBefore,
  barsBetween,
  beatAfterBars,
  beatAtBar,
  beatToSec,
  nearestBarLine,
  removeTempoChange,
  secToBeat,
  segmentAt,
  setTempoChange,
} from '../../domain/tempo';
import { t } from '../../i18n';
import { errorText, gapText, sectionTypeLabel, trackNames } from '../../i18n/text';
import type { PromptSpec } from '../Dialog';
import { AUDIO_ACCEPT, isAudioFile } from '../importAudio';
import { download, pickFiles } from '../files';
import { cuedFileName, packSet } from '../../storage/cuedFile';
import { getAudio } from '../../storage/db';
import { newId } from '../store';
import { type Selection, clampZoom, mixOf, savedViewOf } from './view';
import type { Workspace } from './workspace';

/** The current tap tempo run (session state, shared by every trigger). */
let taps: number[] = [];
let tapRun = '';

/** m:ss */
function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '–';
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface SongSheetValues {
  title: string;
  bars: number;
  bpm: number;
  /** The opening meter, edited as a time signature. */
  meter: MeterFields;
  key: string | null;
  /** Length of the Song's recording; null for a Song without one, whose length is set in bars. */
  recordingSec: number | null;
  /** The fewest bars the Song's Sections leave room for. */
  minBars: number;
}

/**
 * The sheet for New Song and Song Settings. A Song without a recording has an
 * editable length in bars and shows the time it takes at the tempo entered; a
 * Song with one shows how many bars its recording spans.
 */
function songSheet(title: string, submitLabel: string, init: SongSheetValues): PromptSpec {
  const rec = init.recordingSec;
  const minBars = init.minBars;
  const bars: PromptSpec['fields'] = rec === null ? [{ key: 'bars', label: t('sheet.lengthBars'), kind: 'number', value: init.bars, min: minBars, max: MAX_SONG_BEATS / 16, step: 1 }] : [];
  const beats = (x: Record<string, string>) => parseSignature(x['sig'] ?? '')?.beatsPerBar ?? NaN;
  const duration: PromptSpec['fields'][number] =
    rec === null
      ? { key: 'duration', label: t('sheet.duration'), kind: 'computed', compute: (x) => formatDuration((Number(x['bars']) * beats(x) * 60) / Number(x['bpm'])) }
      : { key: 'duration', label: t('sheet.length'), kind: 'computed', compute: (x) => t('sheet.lengthWithBars', { duration: formatDuration(rec), count: Math.round((rec * Number(x['bpm'])) / 60 / beats(x)) }) };
  return {
    title,
    submitLabel,
    fields: [
      { key: 'title', label: t('common.name'), kind: 'text', value: init.title },
      ...bars,
      { key: 'bpm', label: t('sheet.tempoBpm'), kind: 'number', value: init.bpm, min: MIN_BPM, max: MAX_BPM, step: 1 },
      { key: 'sig', label: t('sheet.signature'), kind: 'text', value: signatureText(init.meter) },
      duration,
      { key: 'key', label: t('sheet.key'), kind: 'select', value: init.key ?? '', options: [{ value: '', label: t('common.notSet') }, ...SONG_KEYS.map((k) => ({ value: k, label: k }))] },
    ],
    validate: (x) => {
      const bars = Number(x['bars'] ?? 1);
      const bpm = Number(x['bpm']);
      if (!x['title']?.trim()) return t('sheet.enterName');
      if (!parseSignature(x['sig'] ?? '')) return t('sheet.invalidSignature');
      if (!Number.isInteger(bars) || bars < 1 || bars * beats(x) > MAX_SONG_BEATS) return t('sheet.enterWholeBars');
      if (bars < minBars) return t('sheet.minLengthBars', { min: minBars });
      return Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM ? null : t('sheet.enterTempo', { min: MIN_BPM, max: MAX_BPM });
    },
  };
}

function songFields(v: Record<string, string>) {
  return {
    title: v['title']!.trim(),
    bars: Number(v['bars'] ?? 0),
    key: v['key'] || null,
    opening: { bpm: Number(v['bpm']), ...meterFields(v['sig'] ?? '')! },
  };
}

export function commands(ws: Workspace) {
  const { set, projection: sp, view, setView, dispatch, transport, prompt } = ws;
  const sel = view.selection;

  /** The action that sets the tempo heard at `outBeat`: the Song's tempo segment there, or the Set tempo in an empty Set. */
  const tempoActionAt = (outBeat: number, bpm: number): Action | null => {
    const value = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm * 100) / 100));
    if (set.order.length === 0) return value === set.tempo.bpm ? null : { type: 'set/setTempo', tempo: { ...set.tempo, bpm: value } };
    const at = sourceNear(sp, outBeat);
    const doc = at && song(at.songId);
    if (!at || !doc) return null;
    const seg = segmentAt(doc.song.tempo, at.sourceBeat);
    if (seg.bpm === value) return null;
    const segments = doc.song.tempo.segments.map((x) => (x === seg ? { ...x, bpm: value } : x));
    return { type: 'song/setTempo', songId: at.songId, tempo: { ...doc.song.tempo, segments } };
  };
  const seekBeat = (beat: number) => transport.seek(beatToSec(sp.tempo, Math.max(0, Math.min(beat, sp.totalBeats))));
  const song = (songId: string) => set.songs[songId];
  const displayBar = (beat: number) => barBeatAt(sp.tempo, beat).bar;

  /** The Song's own bar a tempo or meter edit at `outBeat` applies to. */
  const sourceBarAt = (outBeat: number) => {
    const at = sourceNear(sp, outBeat);
    const doc = at && song(at.songId);
    if (!at || !doc) return null;
    return { songId: at.songId, tempo: doc.song.tempo, bar: barStartAtOrBefore(doc.song.tempo, at.sourceBeat) };
  };

  const cmd = {
    undo: () => dispatch({ type: 'history/undo' }),
    redo: () => dispatch({ type: 'history/redo' }),

    // ---- Cutting (Scissors, ⌘T) -------------------------------------------------
    canSplitAt: (outBeat: number) => sourceAt(sp, Math.round(outBeat)) !== null,
    splitAt: (outBeat: number) => {
      const at = sourceAt(sp, Math.round(outBeat));
      if (at) dispatch({ type: 'cut/add', songId: at.songId, beat: at.sourceBeat, idSeed: newId() });
    },
    canSplit: () => cmd.canSplitAt(ws.playheadBeat),
    splitAtPlayhead: () => cmd.splitAt(ws.playheadBeat),

    // ---- Arrangement Items ------------------------------------------------------
    duplicateItem: (songId: string, itemId: string) => {
      const items = song(songId)?.arrangement.items ?? [];
      dispatch({ type: 'item/duplicate', songId, itemId, toIndex: items.findIndex((i) => i.id === itemId) + 1, idSeed: newId() });
    },
    canDuplicate: () => sel?.kind === 'item',
    duplicateSelected: () => sel?.kind === 'item' && cmd.duplicateItem(sel.songId, sel.id),
    canDelete: () => sel !== null && sel.kind !== 'region',
    deleteSelected: () => {
      if (!sel) return;
      if (sel.kind === 'item') dispatch({ type: 'item/remove', songId: sel.songId, itemId: sel.id });
      if (sel.kind === 'cue') dispatch({ type: 'cue/remove', songId: sel.songId, cueId: sel.id });
      if (sel.kind === 'countIn') dispatch({ type: 'item/update', songId: sel.songId, itemId: sel.id, patch: { countInBars: 0 } });
      if (sel.kind === 'drone') dispatch({ type: 'song/removeDroneRegion', songId: sel.songId, regionId: sel.id });
      if (sel.kind === 'region') return;
      if (sel.kind === 'song') dispatch({ type: 'song/remove', songId: sel.id });
      setView({ type: 'set', patch: { selection: null } });
    },
    /** Section Settings: name, type, and length in bars, saved as one undo step. */
    editSection: async (songId: string, sectionId: string) => {
      const s = song(songId)?.song;
      const range = s && sectionRange(s, sectionId);
      const section = s && getSection(s, sectionId);
      if (!s || !range || !section?.type) return;
      const bars = Math.max(1, Math.round(barsBetween(s.tempo, range.startBeat, range.endBeat)));
      const seconds = (n: number) => beatToSec(s.tempo, beatAfterBars(s.tempo, range.startBeat, n)) - beatToSec(s.tempo, range.startBeat);
      const v = await prompt({
        title: t('sheet.sectionSettings'),
        submitLabel: t('common.save'),
        fields: [
          { key: 'name', label: t('common.name'), kind: 'text', value: section.name },
          { key: 'type', label: t('sheet.type'), kind: 'select', value: section.type, options: SECTION_TYPES.map((t) => ({ value: t, label: sectionTypeLabel(t) })) },
          { key: 'bars', label: t('sheet.lengthBars'), kind: 'number', value: bars, min: 1, max: MAX_SONG_BEATS / 16, step: 1 },
          { key: 'duration', label: t('sheet.duration'), kind: 'computed', compute: (x) => formatDuration(seconds(Math.max(1, Math.round(Number(x['bars']))))) },
        ],
        validate: (x) => (Number.isInteger(Number(x['bars'])) && Number(x['bars']) >= 1 ? null : t('sheet.enterWholeBars')),
        // A name that is still the old type's name follows the new type.
        update: (next, prev) =>
          next['type'] !== prev['type'] && (!prev['name']?.trim() || prev['name'] === defaultSectionName(prev['type'] as SectionType))
            ? { ...next, name: defaultSectionName(next['type'] as SectionType) }
            : next,
      });
      if (!v) return;
      const next = Number(v['bars']);
      dispatch({
        type: 'section/edit',
        songId,
        sectionId,
        name: v['name']!,
        sectionType: v['type'] as SectionType,
        // Untouched, the length stays exact (a pickup keeps its part bar).
        ...(next !== bars ? { bars: next } : {}),
        idSeed: newId(),
      });
    },
    renameSection: async (songId: string, sectionId: string) => {
      const section = song(songId)?.song.sections.find((x) => x.id === sectionId);
      if (!section) return;
      const v = await prompt({ title: t('sheet.renameSection'), fields: [{ key: 'name', label: t('common.name'), kind: 'text', value: section.name }], submitLabel: t('common.rename') });
      if (v) dispatch({ type: 'section/rename', songId, sectionId, name: v['name']! });
    },
    resetArrangement: (songId: string) => dispatch({ type: 'arrangement/resetToSongOrder', songId, idSeed: newId() }),
    setDefaultCountIn: (bars: CountInBars) => dispatch({ type: 'set/setDefaultCountIn', bars }),

    // ---- Cycle, zoom, locating -------------------------------------------------
    cycle: (span: { startBeat: number; endBeat: number } | null) => span && setView({ type: 'set', patch: { cycle: span, cycleOn: true } }),
    cycleSelected: () => {
      if (sel?.kind === 'item') cmd.cycle(itemSpan(sp, sel.id));
      if (sel?.kind === 'song') cmd.cycle(songSpan(sp, sel.id));
    },
    zoomIn: () => setView({ type: 'zoom', factor: 1.25 }),
    zoomOut: () => setView({ type: 'zoom', factor: 0.8 }),
    zoomToFit: (viewportPx: number) => setView({ type: 'set', patch: { pxPerBeat: clampZoom((viewportPx - 40) / Math.max(16, sp.totalBeats)) } }),
    goToStart: () => transport.seek(0),
    /** To the start of the Song at the playhead, its Count-In included. */
    goToSongStart: () => seekBeat(ws.currentSong?.startBeat ?? 0),
    goTo: seekBeat,
    playFrom: (beat: number) => transport.play(beatToSec(sp.tempo, beat)),
    /** Rewind (-1) or forward (+1) to the previous or next bar line. */
    jumpBar: (direction: -1 | 1) => {
      const beat = ws.playheadBeat;
      const bar = barStartAtOrBefore(sp.tempo, beat);
      const length = segmentAt(sp.tempo, bar).beatsPerBar;
      seekBeat(direction < 0 ? (beat - bar < 0.5 ? bar - length : bar) : bar + length);
    },
    goToItem: (itemId: string) => {
      const span = itemSpan(sp, itemId);
      if (span) seekBeat(span.startBeat);
    },

    // ---- File ------------------------------------------------------------------
    /** Export Project as .cued: the Set, its view, and its recordings in one file. */
    exportCued: async () => {
      try {
        const blobs = await Promise.all(audioIdsOf(set).map(async (id) => [id, await getAudio(id)] as const));
        const audio = new Map(blobs.flatMap(([id, blob]) => (blob ? [[id, blob] as const] : [])));
        download(await packSet({ doc: set, view: savedViewOf(view), audio }), cuedFileName(set.title));
      } catch (e) {
        await prompt({ title: t('sheet.exportFailed'), message: errorText(e), fields: [], submitLabel: t('common.ok') });
      }
    },

    // ---- Songs -----------------------------------------------------------------
    /** Where a Song inserted at `outBeat` goes: after the Song under it, or at the end. */
    insertIndexAt: (outBeat: number) => {
      const span = songAt(sp, outBeat);
      if (!span || outBeat >= sp.totalBeats) return set.order.length;
      const index = set.order.findIndex((e) => e.songId === span.songId);
      return outBeat < (span.startBeat + span.endBeat) / 2 ? index : index + 1;
    },
    insertAudio: async (index = set.order.length, trackId?: string) => {
      const files = (await pickFiles({ accept: AUDIO_ACCEPT })).filter(isAudioFile);
      if (files.length) await ws.insertFiles(files, index, trackId);
    },
    /** A Song without a recording, for arranging and singing along. Starts at the Set tempo and key. */
    newSong: async (index = set.order.length) => {
      const v = await prompt(
        songSheet(t('sheet.newSong'), t('common.create'), {
          title: t('sheet.songN', { n: set.order.length + 1 }),
          bars: 64,
          bpm: set.tempo.bpm,
          meter: set.tempo,
          key: set.key,
          recordingSec: null,
          minBars: 1,
        }),
      );
      if (!v) return;
      const f = songFields(v);
      dispatch({ type: 'song/create', songId: newId(), title: f.title, bars: f.bars, tempo: setTempoMap(f.opening), key: f.key, index, idSeed: newId() });
    },
    /** The Song settings sheet: name, length (without a recording), opening tempo and meter, key. */
    editSong: async (songId: string) => {
      const doc = song(songId);
      if (!doc) return;
      const s = doc.song;
      const first = s.tempo.segments[0]!;
      const v = await prompt(
        songSheet(t('sheet.songSettings'), t('common.save'), {
          title: s.title,
          bars: playedBars(s, doc.arrangement),
          minBars: minPlayedBars(s, doc.arrangement),
          bpm: first.bpm,
          meter: first,
          key: s.key,
          recordingSec: hasAudio(s) ? beatToSec(s.tempo, s.endBeat) - beatToSec(s.tempo, s.startBeat) : null,
        }),
      );
      if (!v) return;
      const f = songFields(v);
      dispatch({ type: 'song/edit', songId, title: f.title, key: f.key, opening: f.opening, bars: hasAudio(s) ? undefined : f.bars, idSeed: newId() });
    },
    moveRecordingToTrack: (songId: string, trackId: string) => dispatch({ type: 'song/setAudioTrack', songId, trackId }),
    moveItemToTrack: (songId: string, itemId: string, trackId: string) => dispatch({ type: 'item/setAudioTrack', songId, itemId, trackId }),
    setKey: (songId: string, key: string | null) => dispatch({ type: 'song/setKey', songId, key }),
    /** A Drone region's key; null follows the Song's key. */
    setDroneKey: (songId: string, regionId: string, key: string | null) => dispatch({ type: 'song/updateDroneRegion', songId, regionId, patch: { key } }),
    addDroneRegion: (songId: string, beat: number, key: string | null = null) => dispatch({ type: 'song/addDroneRegion', songId, beat, key, idSeed: newId() }),
    updateDroneRegion: (songId: string, regionId: string, patch: DroneRegionPatch) => dispatch({ type: 'song/updateDroneRegion', songId, regionId, patch }),
    removeDroneRegion: (songId: string, regionId: string) => dispatch({ type: 'song/removeDroneRegion', songId, regionId }),
    /** The Set's own key: the Drone of an empty Set and the key new Songs start in. */
    setSetKey: (key: string | null) => dispatch({ type: 'set/setKey', key }),
    renameSong: async (songId: string) => {
      const doc = song(songId);
      if (!doc) return;
      const v = await prompt({ title: t('sheet.renameSong'), fields: [{ key: 'title', label: t('common.name'), kind: 'text', value: doc.song.title }], submitLabel: t('common.rename') });
      if (v) dispatch({ type: 'song/rename', songId, title: v['title']! });
    },
    removeSong: (songId: string) => dispatch({ type: 'song/remove', songId }),
    moveSong: (songId: string, toIndex: number) => dispatch({ type: 'song/move', songId, toIndex }),
    setGap: (songId: string, gap: Gap) => dispatch({ type: 'song/setGap', songId, gap }),
    editGap: async (songId: string) => {
      const entry = set.order.find((e) => e.songId === songId);
      if (!entry) return;
      const v = await prompt({
        title: t('sheet.gapBeforeSong'),
        fields: [
          { key: 'value', label: t('sheet.length'), kind: 'number', value: entry.gapBefore.value, min: 0, step: entry.gapBefore.unit === 'bars' ? 1 : 0.5 },
          { key: 'unit', label: t('sheet.unit'), kind: 'select', value: entry.gapBefore.unit, options: [{ value: 'bars', label: t('sheet.barsUnit') }, { value: 'sec', label: t('sheet.secondsUnit') }] },
        ],
        validate: (x) => {
          const n = Number(x['value']);
          const max = x['unit'] === 'bars' ? MAX_GAP_BARS : MAX_GAP_SEC;
          return Number.isFinite(n) && n >= 0 && n <= max ? null : x['unit'] === 'bars' ? t('sheet.gapRangeBars', { max }) : t('sheet.gapRangeSeconds', { max });
        },
      });
      if (v) cmd.setGap(songId, { unit: v['unit'] === 'sec' ? 'sec' : 'bars', value: Number(v['value']) });
    },
    gapLabel: (gap: Gap) => gapText(gap),
    /** Song boundaries: split here, or move the start or end here (snapped to the beat heard there). */
    canSetBoundaryAt: (outBeat: number) => sourceAt(sp, Math.round(outBeat)) !== null,
    splitSongAt: (outBeat: number) => {
      const at = sourceAt(sp, Math.round(outBeat));
      if (at) dispatch({ type: 'song/split', songId: at.songId, beat: at.sourceBeat, newSongId: newId(), idSeed: newId() });
    },
    trimSongAt: (outBeat: number, edge: 'start' | 'end') => {
      const at = sourceAt(sp, Math.round(outBeat));
      if (at) dispatch({ type: 'song/trim', songId: at.songId, edge, beat: at.sourceBeat, idSeed: newId() });
    },

    // ---- Tempo and meter --------------------------------------------------------
    /** Opens the Tempo Change sheet at the bar holding `outBeat`. Existing changes there are edited. */
    editTempoAt: async (outBeat: number) => {
      const bar = barStartAtOrBefore(sp.tempo, outBeat);
      const v = await prompt({
        title: t('sheet.tempoChange'),
        fields: [
          { key: 'bar', label: t('sheet.atBar'), kind: 'number', value: displayBar(bar), step: 1 },
          { key: 'bpm', label: t('sheet.tempoBpm'), kind: 'number', value: segmentAt(sp.tempo, bar).bpm, min: MIN_BPM, max: MAX_BPM, step: 0.01 },
        ],
        submitLabel: t('common.apply'),
        validate: (x) => {
          const n = Number(x['bpm']);
          if (!Number.isFinite(n) || n < MIN_BPM || n > MAX_BPM) return t('sheet.enterTempo', { min: MIN_BPM, max: MAX_BPM });
          return Number.isInteger(Number(x['bar'])) ? null : t('sheet.enterWholeBar');
        },
      });
      if (!v) return;
      if (set.order.length === 0) return dispatch({ type: 'set/setTempo', tempo: { ...set.tempo, bpm: Number(v['bpm']) } });
      const target = sourceBarAt(beatAtBar(sp.tempo, Number(v['bar'])));
      if (!target) return;
      const seg = segmentAt(target.tempo, target.bar);
      dispatch({ type: 'song/setTempo', songId: target.songId, tempo: setTempoChange(target.tempo, target.bar, Number(v['bpm']), seg.beatsPerBar, seg) });
    },
    /** The Song tempo change heard at `outBeat`, when it is not the Song's opening tempo. */
    tempoChangeAt: (outBeat: number) => {
      const target = sourceBarAt(outBeat);
      if (!target) return null;
      const seg = segmentAt(target.tempo, target.bar);
      return seg === target.tempo.segments[0] ? null : { songId: target.songId, tempo: target.tempo, startBeat: seg.startBeat };
    },
    removeTempoChangeAt: (outBeat: number) => {
      const change = cmd.tempoChangeAt(outBeat);
      if (change) dispatch({ type: 'song/setTempo', songId: change.songId, tempo: removeTempoChange(change.tempo, change.startBeat) });
    },
    /**
     * Time Signature at the bar holding `outBeat`, typed plain (`7/8`) or in
     * metr shorthand (`2+2+3`), and the click's accent on each pulse.
     */
    editSignatureAt: async (outBeat: number) => {
      const empty = set.order.length === 0;
      const target = empty ? null : sourceBarAt(barStartAtOrBefore(sp.tempo, outBeat));
      if (!empty && !target) return;
      // The source meter, or the Set's own in an empty Set.
      const meter = target ? segmentAt(target.tempo, target.bar) : set.tempo;
      const v = await prompt({
        title: t('sheet.timeSignature'),
        fields: [
          { key: 'meter', label: t('sheet.signature'), kind: 'text', value: signatureText(meter) },
          { key: 'accents', label: t('sheet.accents'), kind: 'accents', value: accentsText(accentsOf(meter)), groupStarts: (x) => parseSignature(x['meter'] ?? '')?.groupStarts ?? [] },
        ],
        submitLabel: t('common.apply'),
        // New beats start the accents from their default.
        update: (next, prev) => {
          const parsed = next['meter'] !== prev['meter'] ? parseSignature(next['meter'] ?? '') : null;
          return parsed ? { ...next, accents: accentsText(defaultAccents(parsed)) } : next;
        },
        validate: (x) => (parseSignature(x['meter'] ?? '') ? null : t('sheet.invalidSignature')),
      });
      const fields = v && meterFields(v['meter'] ?? '', parseAccents(v['accents'] ?? ''));
      if (!fields) return;
      if (!target) return dispatch({ type: 'set/setTempo', tempo: { bpm: set.tempo.bpm, ...fields } });
      const src = segmentAt(target.tempo, target.bar);
      dispatch({ type: 'song/setTempo', songId: target.songId, tempo: setTempoChange(target.tempo, target.bar, src.bpm, fields.beatsPerBar, fields) });
    },
    /** Takes back a meter change: the bar keeps the previous meter (and the change goes when its tempo matches too). */
    removeSignatureAt: (outBeat: number) => {
      const change = cmd.tempoChangeAt(outBeat);
      if (!change) return;
      const i = change.tempo.segments.findIndex((x) => x.startBeat === change.startBeat);
      const prev = change.tempo.segments[i - 1]!;
      const seg = change.tempo.segments[i]!;
      const tempo =
        seg.bpm === prev.bpm
          ? removeTempoChange(change.tempo, change.startBeat)
          : setTempoChange(change.tempo, change.startBeat, seg.bpm, prev.beatsPerBar, prev);
      dispatch({ type: 'song/setTempo', songId: change.songId, tempo });
    },
    /** Sets the tempo heard at `outBeat`: that tempo segment of the Song there, or the Set tempo in an empty Set. */
    setTempoAt: (outBeat: number, bpm: number) => {
      const action = tempoActionAt(outBeat, bpm);
      if (action) dispatch(action);
    },
    /** Tap tempo (⇧T): from the third tap, sets the tempo at the playhead; a run of taps is one undo step. */
    tapTempo: () => {
      const now = performance.now();
      taps = addTap(taps, now);
      if (taps.length === 1) tapRun = newId();
      const bpm = tapBpm(taps);
      const action = bpm === null ? null : tempoActionAt(ws.playheadBeat, bpm);
      if (action) dispatch({ type: 'history/coalesce', key: `tap:${tapRun}`, action });
    },
    /** Nearest output bar line to `outBeat`, mapped to the Song's own bar line. */
    sourceBarNear: (outBeat: number) => {
      const at = sourceNear(sp, nearestBarLine(sp.tempo, outBeat));
      const doc = at && song(at.songId);
      return at && doc ? { songId: at.songId, tempo: doc.song.tempo, bar: nearestBarLine(doc.song.tempo, at.sourceBeat) } : null;
    },

    // ---- Tracks ----------------------------------------------------------------
    clickTracks: () => set.tracks.filter((t): t is Extract<Track, { kind: 'metronome' }> => t.kind === 'metronome'),
    /** The Song the Track controls follow: the selected one, else the one at the playhead. */
    currentSongId: (): string | null => (sel ? (sel.kind === 'song' ? sel.id : sel.songId) : (ws.currentSong?.songId ?? null)),
    /** Selects a region (or nothing, for empty lane space) on a Track, and that Track. */
    selectOnTrack: (trackId: string, selection: Selection) => setView({ type: 'set', patch: { selection, selectedTrack: trackId } }),
    /** The click sound of a Click Track at the current Song. */
    clickKitShown: (track: ClickTrack) => clickKitFor(track, cmd.currentSongId()),
    /**
     * Changes the click sound shown for a Click Track: the current Song's own
     * sound when it has one, otherwise the Track's sound.
     */
    setClickKit: (track: ClickTrack, kit: string) => {
      const songId = cmd.currentSongId();
      if (songId && track.songKits?.[songId]) cmd.setSongClickKit(track, songId, kit);
      else dispatch({ type: 'track/update', trackId: track.id, patch: { clickKit: kit } });
    },
    /** A Song's own click sound on a Click Track; null goes back to the Track's sound. */
    setSongClickKit: (track: ClickTrack, songId: string, kit: string | null) => dispatch({ type: 'track/update', trackId: track.id, patch: { songKit: { songId, kit } } }),
    /** The click is on while any Click Track is audible. */
    clickOn: () => cmd.clickTracks().some((t) => !mixOf(view.mix, t).mute),
    toggleClick: () => {
      const tracks = cmd.clickTracks();
      if (tracks.length) setView({ type: 'mixAll', tracks, patch: { mute: cmd.clickOn() } });
    },
    addTrack: (kind: TrackKind, index?: number) => dispatch({ type: 'track/add', kind, index, name: trackNames()[kind], idSeed: newId() }),
    renameTrack: async (track: Track) => {
      const v = await prompt({ title: t('sheet.renameTrack'), fields: [{ key: 'name', label: t('common.name'), kind: 'text', value: track.name }], submitLabel: t('common.rename') });
      if (v) dispatch({ type: 'track/update', trackId: track.id, patch: { name: v['name'] } });
    },
    removeTrack: (track: Track) => dispatch({ type: 'track/remove', trackId: track.id }),
    moveTrack: (track: Track, by: -1 | 1) => dispatch({ type: 'track/move', trackId: track.id, toIndex: set.tracks.indexOf(track) + by }),

    playheadSourceSec: () => {
      const at = sourceAt(sp, secToBeat(sp.tempo, transport.position));
      const doc = at && song(at.songId);
      return at && doc ? { songId: at.songId, sec: beatToSec(doc.song.tempo, at.sourceBeat) } : null;
    },
  };
  return cmd;
}

export type Commands = ReturnType<typeof commands>;
