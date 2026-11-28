/**
 * Commands shared by the menu bar, key commands, context menus, and the
 * Arrangement list, so each behaves the same wherever it is triggered.
 * Positions are output beats on the Set timeline unless named otherwise.
 */
import type { CountInBars } from '../../domain/arrangement';
import { MAX_GROUPED_BEATS, accentsOf, accentsText, defaultAccents, groupingOf, groupingText, meterFields, parseAccents, parseGrouping } from '../../domain/meter';
import { SONG_KEYS } from '../../domain/keys';
import type { Action } from '../../domain/project';
import { addTap, tapBpm } from '../../domain/tapTempo';
import { type Gap, type Track, type TrackKind, MAX_GAP_BARS, MAX_GAP_SEC, TRACK_LABELS, clickKitFor, gapText, setTempoMap } from '../../domain/set';

type ClickTrack = Extract<Track, { kind: 'metronome' }>;
import { type SectionType, SECTION_TYPES, defaultSectionName, sectionTypeLabel } from '../../domain/sectionTypes';
import { MAX_SONG_BEATS, getSection, hasAudio, sectionRange } from '../../domain/song';
import { itemSpan, songAt, songSpan, sourceAt, sourceNear } from '../../domain/setProjection';
import {
  BEAT_UNITS,
  MAX_BPM,
  MIN_BPM,
  barBeatAt,
  barStartAtOrBefore,
  barsBetween,
  beatAfterBars,
  beatAtBar,
  beatToSec,
  beatUnitOf,
  nearestBarLine,
  removeTempoChange,
  secToBeat,
  segmentAt,
  setTempoChange,
} from '../../domain/tempo';
import type { PromptSpec } from '../Dialog';
import { AUDIO_ACCEPT, isAudioFile } from '../importAudio';
import { newId } from '../store';
import { type Selection, clampZoom, mixOf } from './view';
import type { Workspace } from './workspace';

/** The current tap tempo run (session state, shared by every trigger). */
let taps: number[] = [];
let tapRun = '';

const NOTE_VALUES: Record<number, string> = { 2: 'Half note', 4: 'Quarter note', 8: 'Eighth note', 16: 'Sixteenth note' };

/** m:ss */
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '–';
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface SongSheetValues {
  title: string;
  bars: number;
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  key: string | null;
  /** Length of the Song's recording; null for a Song without one, whose length is set in bars. */
  recordingSec: number | null;
}

/**
 * The sheet for New Song and Song Settings. A Song without a recording has an
 * editable length in bars and shows the time it takes at the tempo entered; a
 * Song with one shows how many bars its recording spans.
 */
function songSheet(title: string, submitLabel: string, init: SongSheetValues): PromptSpec {
  const rec = init.recordingSec;
  const bars: PromptSpec['fields'] = rec === null ? [{ key: 'bars', label: 'Length (bars):', kind: 'number', value: init.bars, min: 1, max: MAX_SONG_BEATS / 16, step: 1 }] : [];
  const duration: PromptSpec['fields'][number] =
    rec === null
      ? { key: 'duration', label: 'Duration:', kind: 'computed', compute: (x) => formatDuration((Number(x['bars']) * Number(x['beats']) * 60) / Number(x['bpm'])) }
      : { key: 'duration', label: 'Length:', kind: 'computed', compute: (x) => `${formatDuration(rec)} · ${Math.round((rec * Number(x['bpm'])) / 60 / Number(x['beats']))} bars` };
  return {
    title,
    submitLabel,
    fields: [
      { key: 'title', label: 'Name:', kind: 'text', value: init.title },
      ...bars,
      { key: 'bpm', label: 'Tempo (bpm):', kind: 'number', value: init.bpm, min: MIN_BPM, max: MAX_BPM, step: 1 },
      { key: 'beats', label: 'Beats per bar:', kind: 'number', value: init.beatsPerBar, min: 1, max: 16, step: 1 },
      duration,
      { key: 'unit', label: 'Beat:', kind: 'select', value: String(init.beatUnit), options: BEAT_UNITS.map((u) => ({ value: String(u), label: `${NOTE_VALUES[u]} (/${u})` })) },
      { key: 'key', label: 'Key:', kind: 'select', value: init.key ?? '', options: [{ value: '', label: 'Not Set' }, ...SONG_KEYS.map((k) => ({ value: k, label: k }))] },
    ],
    validate: (x) => {
      const bars = Number(x['bars'] ?? 1);
      const bpm = Number(x['bpm']);
      const beats = Number(x['beats']);
      if (!x['title']?.trim()) return 'Enter a name.';
      if (!Number.isInteger(bars) || bars < 1 || bars * beats > MAX_SONG_BEATS) return 'Enter a whole number of bars.';
      if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) return `Enter a tempo between ${MIN_BPM} and ${MAX_BPM} bpm.`;
      return Number.isInteger(beats) && beats >= 1 && beats <= 16 ? null : 'Enter 1 to 16 beats per bar.';
    },
  };
}

function songFields(v: Record<string, string>) {
  return {
    title: v['title']!.trim(),
    bars: Number(v['bars'] ?? 0),
    key: v['key'] || null,
    opening: { bpm: Number(v['bpm']), beatsPerBar: Number(v['beats']), beatUnit: Number(v['unit']) },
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
        title: 'Section Settings',
        submitLabel: 'Save',
        fields: [
          { key: 'name', label: 'Name:', kind: 'text', value: section.name },
          { key: 'type', label: 'Type:', kind: 'select', value: section.type, options: SECTION_TYPES.map((t) => ({ value: t, label: sectionTypeLabel(t) })) },
          { key: 'bars', label: 'Length (bars):', kind: 'number', value: bars, min: 1, max: MAX_SONG_BEATS / 16, step: 1 },
          { key: 'duration', label: 'Duration:', kind: 'computed', compute: (x) => formatDuration(seconds(Math.max(1, Math.round(Number(x['bars']))))) },
        ],
        validate: (x) => (Number.isInteger(Number(x['bars'])) && Number(x['bars']) >= 1 ? null : 'Enter a whole number of bars.'),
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
      const v = await prompt({ title: 'Rename Section', fields: [{ key: 'name', label: 'Name:', kind: 'text', value: section.name }], submitLabel: 'Rename' });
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

    // ---- Songs -----------------------------------------------------------------
    /** Where a Song inserted at `outBeat` goes: after the Song under it, or at the end. */
    insertIndexAt: (outBeat: number) => {
      const span = songAt(sp, outBeat);
      if (!span || outBeat >= sp.totalBeats) return set.order.length;
      const index = set.order.findIndex((e) => e.songId === span.songId);
      return outBeat < (span.startBeat + span.endBeat) / 2 ? index : index + 1;
    },
    insertAudio: async (index = set.order.length, trackId?: string) => {
      const files = await pickFiles(AUDIO_ACCEPT);
      if (files.length) await ws.insertFiles(files, index, trackId);
    },
    /** A Song without a recording, for arranging and singing along. Starts at the Set tempo and key. */
    newSong: async (index = set.order.length) => {
      const v = await prompt(
        songSheet('New Song', 'Create', {
          title: `Song ${set.order.length + 1}`,
          bars: 64,
          ...set.tempo,
          key: set.key,
          recordingSec: null,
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
      const last = segmentAt(s.tempo, s.endBeat - 1);
      const v = await prompt(
        songSheet('Song Settings', 'Save', {
          title: s.title,
          bars: Math.round((s.endBeat - s.startBeat) / last.beatsPerBar),
          bpm: first.bpm,
          beatsPerBar: first.beatsPerBar,
          beatUnit: beatUnitOf(first),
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
    /** The Set's own key: the Drone of an empty Set and the key new Songs start in. */
    setSetKey: (key: string | null) => dispatch({ type: 'set/setKey', key }),
    renameSong: async (songId: string) => {
      const doc = song(songId);
      if (!doc) return;
      const v = await prompt({ title: 'Rename Song', fields: [{ key: 'title', label: 'Name:', kind: 'text', value: doc.song.title }], submitLabel: 'Rename' });
      if (v) dispatch({ type: 'song/rename', songId, title: v['title']! });
    },
    removeSong: (songId: string) => dispatch({ type: 'song/remove', songId }),
    moveSong: (songId: string, toIndex: number) => dispatch({ type: 'song/move', songId, toIndex }),
    setGap: (songId: string, gap: Gap) => dispatch({ type: 'song/setGap', songId, gap }),
    editGap: async (songId: string) => {
      const entry = set.order.find((e) => e.songId === songId);
      if (!entry) return;
      const v = await prompt({
        title: 'Gap Before Song',
        fields: [
          { key: 'value', label: 'Length:', kind: 'number', value: entry.gapBefore.value, min: 0, step: entry.gapBefore.unit === 'bars' ? 1 : 0.5 },
          { key: 'unit', label: 'Unit:', kind: 'select', value: entry.gapBefore.unit, options: [{ value: 'bars', label: 'Bars' }, { value: 'sec', label: 'Seconds' }] },
        ],
        validate: (x) => {
          const n = Number(x['value']);
          const max = x['unit'] === 'bars' ? MAX_GAP_BARS : MAX_GAP_SEC;
          return Number.isFinite(n) && n >= 0 && n <= max ? null : `Enter 0 to ${max} ${x['unit'] === 'bars' ? 'bars' : 'seconds'}.`;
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
        title: 'Tempo Change',
        fields: [
          { key: 'bar', label: 'At bar:', kind: 'number', value: displayBar(bar), step: 1 },
          { key: 'bpm', label: 'Tempo (bpm):', kind: 'number', value: segmentAt(sp.tempo, bar).bpm, min: MIN_BPM, max: MAX_BPM, step: 0.01 },
        ],
        submitLabel: 'Set',
        validate: (x) => {
          const n = Number(x['bpm']);
          if (!Number.isFinite(n) || n < MIN_BPM || n > MAX_BPM) return `Enter a tempo between ${MIN_BPM} and ${MAX_BPM} bpm.`;
          return Number.isInteger(Number(x['bar'])) ? null : 'Enter a whole bar number.';
        },
      });
      if (!v) return;
      if (set.order.length === 0) return dispatch({ type: 'set/setTempo', tempo: { ...set.tempo, bpm: Number(v['bpm']) } });
      const target = sourceBarAt(beatAtBar(sp.tempo, Number(v['bar'])));
      if (!target) return;
      const seg = segmentAt(target.tempo, target.bar);
      dispatch({ type: 'song/setTempo', songId: target.songId, tempo: setTempoChange(target.tempo, target.bar, Number(v['bpm']), seg.beatsPerBar, beatUnitOf(seg)) });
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
    /** Time Signature: beats, beat unit, grouping (metr shorthand), and the click's accent on each beat. */
    editSignatureAt: async (outBeat: number) => {
      const bar = barStartAtOrBefore(sp.tempo, outBeat);
      const empty = set.order.length === 0;
      const target = empty ? null : sourceBarAt(bar);
      // The source meter (with its grouping and accents), or the Set's own in an empty Set.
      const meter = empty ? { ...set.tempo, startBeat: 0 } : target ? segmentAt(target.tempo, target.bar) : segmentAt(sp.tempo, bar);
      const groupsOf = (x: Record<string, string>) => {
        const parsed = parseGrouping(x['grouping'] ?? '');
        return 'groups' in parsed ? parsed.groups : [Number(x['beats'])];
      };
      const v = await prompt({
        title: 'Time Signature',
        fields: [
          { key: 'bar', label: 'At bar:', kind: 'number', value: displayBar(bar), step: 1 },
          { key: 'beats', label: 'Beats per bar:', kind: 'number', value: meter.beatsPerBar, min: 1, max: MAX_GROUPED_BEATS, step: 1 },
          { key: 'unit', label: 'Beat:', kind: 'select', value: String(beatUnitOf(meter)), options: BEAT_UNITS.map((u) => ({ value: String(u), label: `${NOTE_VALUES[u]} (/${u})` })) },
          { key: 'grouping', label: 'Grouping:', kind: 'text', value: groupingText(groupingOf(meter)) },
          { key: 'accents', label: 'Accents:', kind: 'accents', value: accentsText(accentsOf(meter)), groups: groupsOf },
        ],
        submitLabel: 'Set',
        // A new grouping sets the beats; new beats reset the grouping. Either way the accents start from the default.
        update: (next, prev) => {
          if (next['grouping'] !== prev['grouping']) {
            const parsed = parseGrouping(next['grouping'] ?? '');
            if (!('groups' in parsed)) return next;
            const beats = parsed.groups.reduce((a, b) => a + b, 0);
            return { ...next, beats: String(beats), accents: accentsText(defaultAccents(beats, parsed.groups)) };
          }
          if (next['beats'] !== prev['beats']) {
            const n = Number(next['beats']);
            if (!Number.isInteger(n) || n < 1 || n > MAX_GROUPED_BEATS) return next;
            return { ...next, grouping: String(n), accents: accentsText(defaultAccents(n)) };
          }
          return next;
        },
        validate: (x) => {
          const n = Number(x['beats']);
          if (!Number.isInteger(n) || n < 1 || n > MAX_GROUPED_BEATS) return `Enter 1 to ${MAX_GROUPED_BEATS} beats per bar.`;
          const parsed = parseGrouping(x['grouping'] ?? '');
          if ('error' in parsed) return parsed.error;
          return parsed.groups.reduce((a, b) => a + b, 0) === n ? null : `The grouping adds up to ${parsed.groups.reduce((a, b) => a + b, 0)} beats, not ${n}.`;
        },
      });
      if (!v) return;
      const beats = Number(v['beats']);
      const unit = Number(v['unit']);
      const fields = meterFields(beats, groupsOf(v), parseAccents(v['accents'] ?? ''));
      if (empty) return dispatch({ type: 'set/setTempo', tempo: { bpm: set.tempo.bpm, beatsPerBar: beats, beatUnit: unit, ...fields } });
      const at = sourceBarAt(beatAtBar(sp.tempo, Number(v['bar'])));
      if (!at) return;
      const src = segmentAt(at.tempo, at.bar);
      dispatch({ type: 'song/setTempo', songId: at.songId, tempo: setTempoChange(at.tempo, at.bar, src.bpm, beats, unit, fields) });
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
          : setTempoChange(change.tempo, change.startBeat, seg.bpm, prev.beatsPerBar, beatUnitOf(prev));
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
    addTrack: (kind: TrackKind, index?: number) => dispatch({ type: 'track/add', kind, index, idSeed: newId() }),
    renameTrack: async (track: Track) => {
      const v = await prompt({ title: 'Rename Track', fields: [{ key: 'name', label: 'Name:', kind: 'text', value: track.name }], submitLabel: 'Rename' });
      if (v) dispatch({ type: 'track/update', trackId: track.id, patch: { name: v['name'] } });
    },
    removeTrack: (track: Track) => dispatch({ type: 'track/remove', trackId: track.id }),
    moveTrack: (track: Track, by: -1 | 1) => dispatch({ type: 'track/move', trackId: track.id, toIndex: set.tracks.indexOf(track) + by }),
    trackLabel: (kind: TrackKind) => TRACK_LABELS[kind],

    playheadSourceSec: () => {
      const at = sourceAt(sp, secToBeat(sp.tempo, transport.position));
      const doc = at && song(at.songId);
      return at && doc ? { songId: at.songId, sec: beatToSec(doc.song.tempo, at.sourceBeat) } : null;
    },
  };
  return cmd;
}

export type Commands = ReturnType<typeof commands>;

/** Opens the system file picker and resolves with the chosen audio files. */
export function pickFiles(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.onchange = () => resolve(Array.from(input.files ?? []).filter(isAudioFile));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
