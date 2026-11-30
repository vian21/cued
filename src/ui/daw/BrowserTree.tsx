/**
 * Browser (right panel), organised like Ableton's: one tree holding everything
 * that can go into the Set, with a search field that filters it.
 * - Songs: this Set's Songs and their Sections. Drag a Section to the
 *   Arrangement track, or double-click it to add it at the end of its Song.
 * - Dynamic Cues and Guide Vocals (spoken Section names and counts): drag onto
 *   a Guide Vocal Track at a bar, or double-click to place at the playhead.
 * - Click Sounds: drag onto a Click Track, or double-click to use on all of them.
 * - Drone Keys: drag onto a Song (or its Drone) to set its key; double-click
 *   sets the key of the Song at the playhead.
 * ▶ auditions any sample. Open folders are saved with the Set; a new Set starts
 * with all of them closed. Built on Headless Tree (MIT).
 */
import { dragAndDropFeature, hotkeysCoreFeature, selectionFeature, syncDataLoaderFeature } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PITCHES, SONG_KEYS } from '../../domain/keys';
import type { SetDoc } from '../../domain/set';
import { t } from '../../i18n';
import { itemAt } from '../../domain/setProjection';
import { CLICK_MIME, CUE_MIME, type CueDrag, type SampleManifest, SAMPLES_BASE, prettifyKey } from '../sampleManifest';
import { sectionColor } from '../sectionColors';
import { newId } from '../store';
import { Icon } from './icons';
import { KEY_MIME } from './SongRow';
import { useWorkspace } from './workspace';

export const SECTION_MIME = 'application/x-cued-section';

type Leaf =
  | { kind: 'section'; songId: string; sectionId: string; color: string }
  | { kind: 'sample'; cue: CueDrag; url: string }
  | { kind: 'click'; kit: string; url: string }
  | { kind: 'key'; key: string; url: string | null };

interface BNode {
  name: string;
  icon: () => ReactNode;
  children?: string[];
  leaf?: Leaf;
}

const ROOT = 'root';
const MAJOR_KEYS = SONG_KEYS.filter((k) => !k.endsWith('m'));

function buildIndex(set: SetDoc, manifest: SampleManifest | null): Map<string, BNode> {
  const index = new Map<string, BNode>();
  const folder = (id: string, name: string, children: string[], icon = Icon.folder) => index.set(id, { name, icon, children });
  const leaf = (id: string, name: string, l: Leaf, icon: () => ReactNode) => index.set(id, { name, icon, leaf: l });

  const songIds = set.order.map((e) => `song:${e.songId}`);
  for (const { songId } of set.order) {
    const song = set.songs[songId]?.song;
    if (!song) continue;
    const kids = song.sections.filter((s) => s.type !== null).map((s) => {
      const id = `section:${songId}:${s.id}`;
      leaf(id, s.name, { kind: 'section', songId, sectionId: s.id, color: sectionColor(s.type) }, Icon.list);
      return id;
    });
    folder(`song:${songId}`, song.title, kids, Icon.note);
  }

  const cueFolders: string[] = [];
  const guideFolders: string[] = [];
  for (const [code, lang] of Object.entries(manifest?.guides ?? {})) {
    const cues = Object.entries(lang.cues).map(([key, cue]) => {
      const id = `cue:${code}:${key}`;
      leaf(id, cue.label, { kind: 'sample', cue: { kind: 'cue', key }, url: SAMPLES_BASE + cue.file }, Icon.cue);
      return id;
    });
    folder(`cues:${code}`, lang.label, cues);
    cueFolders.push(`cues:${code}`);

    const names = Object.entries(lang.sections).map(([key, file]) => {
      const id = `name:${code}:${key}`;
      leaf(id, prettifyKey(key), { kind: 'sample', cue: { kind: 'name', key }, url: SAMPLES_BASE + file }, Icon.voice);
      return id;
    });
    const counts = Object.entries(lang.counts).map(([n, file]) => {
      const id = `count:${code}:${n}`;
      leaf(id, n, { kind: 'sample', cue: { kind: 'count', key: n }, url: SAMPLES_BASE + file }, Icon.voice);
      return id;
    });
    folder(`names:${code}`, t('lane.sectionNames'), names);
    folder(`counts:${code}`, t('lane.counts'), counts);
    folder(`guide:${code}`, lang.label, [`names:${code}`, `counts:${code}`]);
    guideFolders.push(`guide:${code}`);
  }

  const kits = Object.entries(manifest?.clicks ?? {}).map(([id, kit]) => {
    const node = `click:${id}`;
    leaf(node, kit.label, { kind: 'click', kit: id, url: SAMPLES_BASE + (kit.accents ?? kit.quarter ?? '') }, Icon.metronome);
    return node;
  });
  const keys = PITCHES.map((p, i) => {
    const id = `key:${p}`;
    const file = manifest?.drones[p];
    leaf(id, MAJOR_KEYS[i]!, { kind: 'key', key: MAJOR_KEYS[i]!, url: file ? SAMPLES_BASE + file : null }, Icon.drone);
    return id;
  });

  folder('songs', t('browser.songsInSet'), songIds, Icon.wave);
  folder('cues', t('browser.dynamicCues'), cueFolders, Icon.cue);
  folder('guides', t('browser.guideVocals'), guideFolders, Icon.voice);
  folder('clicks', t('browser.clickSounds'), kits, Icon.metronome);
  folder('keys', t('browser.droneKeys'), keys, Icon.drone);
  folder(ROOT, t('browser.browser'), ['songs', 'cues', 'guides', 'clicks', 'keys']);
  return index;
}

/** Children per folder after filtering: a node stays when its name matches or something inside it does. */
function filterIndex(index: Map<string, BNode>, query: string): { children: Map<string, string[]>; open: string[] } {
  const children = new Map<string, string[]>();
  const open: string[] = [];
  const q = query.trim().toLowerCase();
  const visit = (id: string, parentMatches: boolean): boolean => {
    const node = index.get(id);
    if (!node) return false;
    const matches = parentMatches || !q || node.name.toLowerCase().includes(q);
    if (!node.children) return matches;
    const kept = node.children.filter((c) => visit(c, matches));
    children.set(id, kept);
    if (q && kept.length && !matches) open.push(id);
    return matches || kept.length > 0;
  };
  visit(ROOT, false);
  return { children, open };
}

let preview: HTMLAudioElement | null = null;
function audition(url: string, from = 0, seconds?: number) {
  preview?.pause();
  const audio = new Audio(url);
  preview = audio;
  audio.currentTime = from;
  void audio.play().catch(() => undefined);
  if (seconds) setTimeout(() => preview === audio && audio.pause(), seconds * 1000);
}

export function BrowserTree() {
  const ws = useWorkspace();
  const { set, manifest, dispatch, view, setView } = ws;
  const [query, setQuery] = useState('');
  const { i18n } = useTranslation();
  const expanded = view.browserExpanded;
  const setExpanded = (ids: readonly string[]) => setView({ type: 'set', patch: { browserExpanded: ids } });
  // The folder names are in the UI language.
  const index = useMemo(() => buildIndex(set, manifest), [set, manifest, i18n.language]);
  const filtered = useMemo(() => filterIndex(index, query), [index, query]);
  const data = useRef({ index, filtered });
  data.current = { index, filtered };
  // Stable array: Headless Tree rebuilds (and re-renders) whenever it receives a new expandedItems array.
  const expandedNow = useMemo(() => (query.trim() ? [...new Set([...expanded, ...filtered.open])] : [...expanded]), [query, expanded, filtered]);

  const use = (leaf: Leaf) => {
    if (leaf.kind === 'section') dispatch({ type: 'item/insert', songId: leaf.songId, sectionId: leaf.sectionId, idSeed: newId() });
    if (leaf.kind === 'click') {
      for (const t of set.tracks) if (t.kind === 'metronome') dispatch({ type: 'track/update', trackId: t.id, patch: { clickKit: leaf.kit } });
    }
    if (leaf.kind === 'key' && ws.currentSong) dispatch({ type: 'song/setKey', songId: ws.currentSong.songId, key: leaf.key });
    if (leaf.kind === 'sample') {
      const target = ws.playheadBeat < ws.projection.totalBeats ? itemAt(ws.projection, ws.playheadBeat) : null;
      if (target) dispatch({ type: 'cue/add', songId: target.songId, itemId: target.itemId, cue: leaf.cue.key, kind: leaf.cue.kind, atBeat: target.atBeat, idSeed: newId() });
    }
  };
  const play = (leaf: Leaf) => {
    if (leaf.kind === 'key') return leaf.url && audition(leaf.url, 8, 4);
    if (leaf.kind !== 'section') audition(leaf.url);
  };

  const tree = useTree<BNode>({
    rootItemId: ROOT,
    getItemName: (item) => item.getItemData()?.name ?? '',
    isItemFolder: (item) => !!item.getItemData()?.children,
    dataLoader: {
      getItem: (id) => data.current.index.get(id) ?? { name: '', icon: Icon.folder },
      getChildren: (id) => data.current.filtered.children.get(id) ?? [],
    },
    state: { expandedItems: expandedNow },
    setExpandedItems: (next) => setExpanded(typeof next === 'function' ? next(expandedNow) : next),
    indent: 14,
    canReorder: false,
    canDrag: (items) => items.length === 1 && !!items[0]!.getItemData()?.leaf,
    canDrop: () => false,
    createForeignDragObject: (items) => dragObject(items[0]!.getItemData().leaf!),
    features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature, dragAndDropFeature],
  });

  useEffect(() => tree.rebuildTree(), [tree, index, filtered]);

  return (
    <div className="browser-tree">
      <label className="search">
        <Icon.search />
        <input
          type="search"
          placeholder={t('browser.search')}
          value={query}
          aria-label={t('browser.searchLabel')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setQuery('');
          }}
        />
      </label>
      <div {...tree.getContainerProps(t('browser.browser'))} className="tree">
        {tree.getItems().map((item) => {
          const node = item.getItemData();
          const level = item.getItemMeta().level;
          const leaf = node.leaf;
          const NodeIcon = node.icon;
          const props = item.getProps();
          return (
            <div
              {...props}
              key={item.getId()}
              className={`tree-row${item.isSelected() ? ' selected' : ''}${node.children ? ' folder' : ''}`}
              style={{ paddingLeft: 6 + level * 14 }}
              draggable={!!leaf}
              title={leaf ? hint(leaf) : undefined}
              onDoubleClick={() => leaf && use(leaf)}
              onDragStart={(e) => {
                props.onDragStart?.(e);
                if (leaf) document.body.dataset['drag'] = DRAG_KIND[leaf.kind];
              }}
              onDragEnd={(e) => {
                props.onDragEnd?.(e);
                delete document.body.dataset['drag'];
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && leaf) use(leaf);
                props.onKeyDown?.(e);
              }}
            >
              {node.children ? (
                <span className="disclosure" style={{ transform: item.isExpanded() ? 'rotate(90deg)' : undefined }}>
                  <Icon.disclosure />
                </span>
              ) : (
                <span className="disclosure" />
              )}
              {leaf?.kind === 'section' ? <span className="swatch" style={{ background: leaf.color }} /> : <span className="tree-icon"><NodeIcon /></span>}
              <span className="grow name">{node.name}</span>
              {node.children && <span className="count">{data.current.filtered.children.get(item.getId())?.length ?? 0}</span>}
              {leaf && leaf.kind !== 'section' && (leaf.kind !== 'key' || leaf.url) && (
                <button
                  className="btn play-mini"
                  title={t('browser.preview')}
                  onClick={(e) => {
                    e.stopPropagation();
                    play(leaf);
                  }}
                >
                  <Icon.play />
                </button>
              )}
            </div>
          );
        })}
        {query && tree.getItems().length === 0 && <p className="muted list-empty">{t('browser.noMatch', { query })}</p>}
      </div>
    </div>
  );
}

/** The kind of drop target each Browser item looks for (see `data-accepts` on the lanes). */
const DRAG_KIND: Record<Leaf['kind'], string> = { section: 'section', sample: 'cue', click: 'click', key: 'key' };

function dragObject(leaf: Leaf): { format: string; data: string; effectAllowed: 'copy' } {
  switch (leaf.kind) {
    case 'section':
      return { format: SECTION_MIME, data: JSON.stringify({ songId: leaf.songId, sectionId: leaf.sectionId }), effectAllowed: 'copy' };
    case 'sample':
      return { format: CUE_MIME, data: JSON.stringify(leaf.cue), effectAllowed: 'copy' };
    case 'click':
      return { format: CLICK_MIME, data: leaf.kit, effectAllowed: 'copy' };
    case 'key':
      return { format: KEY_MIME, data: leaf.key, effectAllowed: 'copy' };
  }
}

/** Where a Browser item can go (shown as its tooltip). */
function hint(leaf: Leaf): string {
  switch (leaf.kind) {
    case 'section':
      return t('browser.hintSection');
    case 'sample':
      return t('browser.hintSample');
    case 'click':
      return t('browser.hintClick');
    case 'key':
      return t('browser.hintKey');
  }
}
