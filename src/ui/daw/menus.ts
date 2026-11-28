/**
 * Context menus shared by the timeline rows and the Arrangement list, so a
 * right-click on the same thing offers the same commands everywhere.
 */
import type { ArrangementItem, CountInBars } from '../../domain/arrangement';
import { SONG_KEYS } from '../../domain/keys';
import { SECTION_TYPES, sectionTypeLabel } from '../../domain/sectionTypes';
import { type Track, type TrackKind, NO_GAP } from '../../domain/set';
import { itemSpan, songSpan } from '../../domain/setProjection';
import { getSection } from '../../domain/song';
import { sectionColor } from '../sectionColors';
import { newId } from '../store';
import type { Commands } from './commands';
import type { MenuEntry } from './Menu';
import type { Workspace } from './workspace';

const MAJOR_KEYS = SONG_KEYS.filter((k) => !k.endsWith('m'));
const MINOR_KEYS = SONG_KEYS.filter((k) => k.endsWith('m'));
const TRACK_KINDS: TrackKind[] = ['audio', 'metronome', 'guide', 'drone'];

export function keyEntries(current: string | null, choose: (key: string | null) => void): MenuEntry[] {
  return [
    { label: 'Not Set', checked: current === null, onSelect: () => choose(null) },
    { kind: 'separator' },
    ...MAJOR_KEYS.map((k) => ({ label: k, checked: current === k, onSelect: () => choose(k) })),
    { kind: 'submenu', label: 'Minor', entries: MINOR_KEYS.map((k) => ({ label: k, checked: current === k, onSelect: () => choose(k) })) },
  ];
}

/** A Song: rename, key, gap, boundaries (when opened at a position), order, and removal. */
export function songMenu(ws: Workspace, cmd: Commands, songId: string, atBeat?: number): MenuEntry[] {
  const doc = ws.set.songs[songId];
  const index = ws.set.order.findIndex((e) => e.songId === songId);
  const entry = ws.set.order[index];
  if (!doc || !entry) return [];
  const gap = entry.gapBefore;
  const boundary = atBeat !== undefined && cmd.canSetBoundaryAt(atBeat);
  const gapChoices = [NO_GAP, { unit: 'bars', value: 1 }, { unit: 'bars', value: 2 }, { unit: 'bars', value: 4 }, { unit: 'sec', value: 5 }, { unit: 'sec', value: 10 }] as const;

  return [
    { kind: 'heading', label: doc.song.title },
    { label: 'Song Settings…', onSelect: () => void cmd.editSong(songId) },
    { label: 'Rename Song…', onSelect: () => void cmd.renameSong(songId) },
    { kind: 'submenu', label: `Key: ${doc.song.key ?? 'Not Set'}`, entries: keyEntries(doc.song.key, (k) => cmd.setKey(songId, k)) },
    {
      kind: 'submenu',
      label: `Gap Before: ${cmd.gapLabel(gap)}`,
      disabled: index === 0,
      entries: [
        ...gapChoices.map((g) => ({ label: cmd.gapLabel(g), checked: g.unit === gap.unit && g.value === gap.value, onSelect: () => cmd.setGap(songId, g) })),
        { kind: 'separator' as const },
        { label: 'Custom…', onSelect: () => void cmd.editGap(songId) },
      ],
    },
    { kind: 'separator' },
    { label: 'Split Song Here', disabled: !boundary, onSelect: () => atBeat !== undefined && cmd.splitSongAt(atBeat) },
    { label: 'Set Song Start Here', disabled: !boundary, onSelect: () => atBeat !== undefined && cmd.trimSongAt(atBeat, 'start') },
    { label: 'Set Song End Here', disabled: !boundary, onSelect: () => atBeat !== undefined && cmd.trimSongAt(atBeat, 'end') },
    { kind: 'separator' },
    { label: 'Play Song', onSelect: () => cmd.playFrom(songSpan(ws.projection, songId)?.startBeat ?? 0) },
    { label: 'Cycle Song', onSelect: () => cmd.cycle(songSpan(ws.projection, songId)) },
    { label: 'Reset Arrangement to Song Order', onSelect: () => cmd.resetArrangement(songId) },
    { kind: 'separator' },
    { label: 'Move Song Earlier', disabled: index === 0, onSelect: () => cmd.moveSong(songId, index - 1) },
    { label: 'Move Song Later', disabled: index === ws.set.order.length - 1, onSelect: () => cmd.moveSong(songId, index + 1) },
    { label: 'New Song Before…', onSelect: () => void cmd.newSong(index) },
    { label: 'New Song After…', onSelect: () => void cmd.newSong(index + 1) },
    { label: 'Insert Audio File Before…', onSelect: () => void cmd.insertAudio(index) },
    { label: 'Insert Audio File After…', onSelect: () => void cmd.insertAudio(index + 1) },
    { kind: 'separator' },
    { label: 'Remove Song', shortcut: '⌫', onSelect: () => cmd.removeSong(songId) },
  ];
}

/** An Arrangement Item: Section Type and name, repeats, extension, Count-In, and item commands. */
export function itemMenu(ws: Workspace, cmd: Commands, songId: string, item: ArrangementItem, onRename: () => void): MenuEntry[] {
  const doc = ws.set.songs[songId];
  const section = doc && getSection(doc.song, item.sectionId);
  if (!doc || !section) return [];
  const { arrangement } = doc;
  const patch = (p: Partial<Pick<ArrangementItem, 'repeats' | 'extensionBars' | 'countInBars'>>) => ws.dispatch({ type: 'item/update', songId, itemId: item.id, patch: p });
  const bars = (n: number) => `${n} bar${n === 1 ? '' : 's'}`;
  return [
    { kind: 'heading', label: section.name ? `${section.name} · ${doc.song.title}` : doc.song.title },
    { label: 'Section Settings…', disabled: section.type === null, onSelect: () => void cmd.editSection(songId, section.id) },
    {
      kind: 'submenu',
      label: 'Section Type',
      entries: SECTION_TYPES.map((t) => ({
        label: sectionTypeLabel(t),
        swatch: sectionColor(t),
        checked: section.type === t,
        onSelect: () => ws.dispatch({ type: 'section/setType', songId, sectionId: section.id, sectionType: t }),
      })),
    },
    { label: 'Rename Section…', disabled: section.type === null, onSelect: onRename },
    { kind: 'separator' },
    {
      kind: 'submenu',
      label: `Repeat ×${item.repeats}`,
      entries: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ label: `×${n}`, checked: item.repeats === n, onSelect: () => patch({ repeats: n }) })),
    },
    {
      kind: 'submenu',
      label: item.extensionBars ? `Section Extension +${bars(item.extensionBars)}` : 'Section Extension',
      entries: [0, 1, 2, 4, 8, 16].map((n) => ({ label: n === 0 ? 'None' : `+${bars(n)} (guides only)`, checked: item.extensionBars === n, onSelect: () => patch({ extensionBars: n }) })),
    },
    {
      kind: 'submenu',
      label: 'Count-In',
      entries: [
        {
          label: `Default (${arrangement.defaultCountInBars === 0 ? 'none' : bars(arrangement.defaultCountInBars)})`,
          checked: item.countInBars === null,
          onSelect: () => patch({ countInBars: null }),
        },
        { kind: 'separator' },
        ...([0, 1, 2] as CountInBars[]).map((n) => ({ label: n === 0 ? 'None' : bars(n), checked: item.countInBars === n, onSelect: () => patch({ countInBars: n }) })),
      ],
    },
    { kind: 'separator' },
    { label: 'Play from Here', onSelect: () => cmd.playFrom(itemSpan(ws.projection, item.id)?.startBeat ?? 0) },
    { label: 'Set Cycle to Section', shortcut: '⌘U', onSelect: () => cmd.cycle(itemSpan(ws.projection, item.id)) },
    { label: 'Duplicate', shortcut: '⌘D', onSelect: () => cmd.duplicateItem(songId, item.id) },
    { label: 'Delete', shortcut: '⌫', onSelect: () => ws.dispatch({ type: 'item/remove', songId, itemId: item.id }) },
  ];
}

/** "Add Section" lists: the Song's Sections, each added as a new Arrangement Item. */
export function addSectionEntries(ws: Workspace, songId: string, index?: number): MenuEntry[] {
  const doc = ws.set.songs[songId];
  if (!doc) return [];
  return doc.song.sections.filter((s) => s.type !== null).map((s) => ({
    label: s.name,
    swatch: sectionColor(s.type),
    onSelect: () => ws.dispatch({ type: 'item/insert', songId, sectionId: s.id, index, idSeed: newId() }),
  }));
}

/** A Track header: rename, settings, new Tracks, order, and delete. */
export function trackMenu(ws: Workspace, cmd: Commands, track: Track): MenuEntry[] {
  const i = ws.set.tracks.indexOf(track);
  const settings: MenuEntry[] = [];
  if (track.kind === 'metronome' && ws.manifest) {
    settings.push({
      kind: 'submenu',
      label: 'Click Sound',
      entries: Object.entries(ws.manifest.clicks).map(([id, kit]) => ({
        label: kit.label,
        checked: track.clickKit === id,
        onSelect: () => ws.dispatch({ type: 'track/update', trackId: track.id, patch: { clickKit: id } }),
      })),
    });
  }
  if (track.kind === 'guide' && ws.manifest) {
    settings.push({
      kind: 'submenu',
      label: 'Language',
      entries: Object.entries(ws.manifest.guides).map(([code, g]) => ({
        label: g.label,
        checked: track.language === code,
        onSelect: () => ws.dispatch({ type: 'track/update', trackId: track.id, patch: { language: code } }),
      })),
    });
  }
  return [
    { kind: 'heading', label: track.name },
    { label: 'Rename Track…', onSelect: () => void cmd.renameTrack(track) },
    ...settings,
    { kind: 'separator' },
    { kind: 'submenu', label: 'New Track', entries: newTrackEntries(cmd, i + 1) },
    ...(track.kind === 'audio' ? [{ label: 'Insert Audio File…', onSelect: () => void cmd.insertAudio(cmd.insertIndexAt(ws.playheadBeat), track.id) }] : []),
    { kind: 'separator' },
    { label: 'Move Track Up', disabled: i === 0, onSelect: () => cmd.moveTrack(track, -1) },
    { label: 'Move Track Down', disabled: i === ws.set.tracks.length - 1, onSelect: () => cmd.moveTrack(track, 1) },
    { kind: 'separator' },
    { label: 'Delete Track', onSelect: () => cmd.removeTrack(track) },
  ];
}

export function newTrackEntries(cmd: Commands, index?: number): MenuEntry[] {
  return TRACK_KINDS.map((kind) => ({
    label: `${cmd.trackLabel(kind)} Track`,
    onSelect: () => cmd.addTrack(kind, index),
  }));
}

/** The timeline at a position: cutting, Songs, tempo, meter, Cycle, and locating. Opened on an Audio Track, files go onto it. */
export function timelineMenu(ws: Workspace, cmd: Commands, beat: number, trackId?: string): MenuEntry[] {
  const span = ws.projection.songs.find((s) => beat >= s.gapStartBeat && beat < s.endBeat);
  const doc = span && ws.set.songs[span.songId];
  return [
    { label: 'Split Section Here', disabled: !cmd.canSplitAt(beat), onSelect: () => cmd.splitAt(beat) },
    { label: 'Play from Here', onSelect: () => cmd.playFrom(beat) },
    { label: 'Move Playhead Here', onSelect: () => cmd.goTo(beat) },
    { kind: 'separator' },
    ...(span && doc ? [{ kind: 'submenu' as const, label: `Song: ${doc.song.title}`, entries: songMenu(ws, cmd, span.songId, beat).slice(1) }] : []),
    { label: 'New Song Here…', onSelect: () => void cmd.newSong(cmd.insertIndexAt(beat)) },
    { label: 'Insert Audio File…', onSelect: () => void cmd.insertAudio(cmd.insertIndexAt(beat), trackId) },
    { kind: 'separator' },
    { label: 'Tempo Change Here…', disabled: !span && ws.set.order.length > 0, onSelect: () => void cmd.editTempoAt(beat) },
    { label: 'Time Signature Here…', disabled: !span && ws.set.order.length > 0, onSelect: () => void cmd.editSignatureAt(beat) },
    { kind: 'separator' },
    { kind: 'submenu', label: 'New Track', entries: newTrackEntries(cmd) },
  ];
}
