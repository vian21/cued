/**
 * Arrangement list (right panel), like Ardour's Arrangement sidebar: every
 * Song of the Set with its Arrangement Items, each with its start and end.
 * - Drag an item to reorder it within its Song; Option-drag copies it.
 * - Drag a Song to reorder the Set.
 * - Click selects and moves the playhead there; double-click opens Song or
 *   Section Settings.
 * - Right-click for the same menus as the timeline.
 * Built on Headless Tree (MIT) for keyboard navigation and drag and drop.
 */
import { type DndState, type DragTarget, type ItemInstance, dragAndDropFeature, hotkeysCoreFeature, isOrderedDragTarget, selectionFeature, syncDataLoaderFeature } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { dropIndex } from '../../domain/arrangement';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SetDoc } from '../../domain/set';
import { t } from '../../i18n';
import { itemSpan } from '../../domain/setProjection';
import { getSection } from '../../domain/song';
import { barBeatAt } from '../../domain/tempo';
import { sectionColor } from '../sectionColors';
import { newId } from '../store';
import { commands } from './commands';
import { Icon } from './icons';
import { useContextMenu } from './Menu';
import { itemMenu, songMenu } from './menus';
import type { Selection } from './view';
import { useWorkspace } from './workspace';

type Node = { kind: 'root' } | { kind: 'song'; songId: string } | { kind: 'item'; songId: string; itemId: string };

const ROOT = 'root';
const songNode = (songId: string) => `song:${songId}`;
const itemNode = (songId: string, itemId: string) => `item:${songId}:${itemId}`;

function parse(id: string): Node {
  const [kind, songId, itemId] = id.split(':');
  if (kind === 'song' && songId) return { kind: 'song', songId };
  if (kind === 'item' && songId && itemId) return { kind: 'item', songId, itemId };
  return { kind: 'root' };
}

function selectionNode(sel: Selection): string | null {
  if (sel?.kind === 'song') return songNode(sel.id);
  if (sel?.kind === 'item') return itemNode(sel.songId, sel.id);
  return null;
}

export function ArrangementList() {
  const ws = useWorkspace();
  const { set, projection, view, setView, dispatch } = ws;
  const cmd = commands(ws);
  const menu = useContextMenu();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const copying = useRef(false);
  // The drag state lives here too: useTree re-applies its last React state on every render, which would drop it mid-drag.
  const [dnd, setDnd] = useState<DndState<Node> | null | undefined>(null);
  const wsRef = useRef(ws);
  wsRef.current = ws;

  const selected = selectionNode(view.selection);
  // Stable arrays: Headless Tree rebuilds (and re-renders) whenever it receives a new expandedItems array.
  const expanded = useMemo(() => set.order.map((e) => songNode(e.songId)).filter((id) => !collapsed.has(id)), [set.order, collapsed]);
  const selectedItems = useMemo(() => (selected ? [selected] : []), [selected]);

  const tree = useTree<Node>({
    rootItemId: ROOT,
    getItemName: (item) => nameOf(wsRef.current.set, item.getItemData()),
    isItemFolder: (item) => item.getItemData().kind !== 'item',
    dataLoader: {
      getItem: parse,
      getChildren: (id) => {
        const { set: s } = wsRef.current;
        const node = parse(id);
        if (node.kind === 'root') return s.order.map((e) => songNode(e.songId));
        if (node.kind === 'song') {
          const doc = s.songs[node.songId];
          // Unmarked parts of a Song are not Sections to the user yet.
          return (doc?.arrangement.items ?? []).filter((i) => doc!.song.sections.find((x) => x.id === i.sectionId)?.type != null).map((i) => itemNode(node.songId, i.id));
        }
        return [];
      },
    },
    state: { selectedItems, expandedItems: expanded, dnd },
    setDndState: setDnd,
    setSelectedItems: (next) => {
      const ids = typeof next === 'function' ? next(selectedItems) : next;
      const node = parse(ids[ids.length - 1] ?? '');
      if (node.kind === 'song') setView({ type: 'set', patch: { selection: { kind: 'song', id: node.songId } } });
      if (node.kind === 'item') setView({ type: 'set', patch: { selection: { kind: 'item', id: node.itemId, songId: node.songId } } });
    },
    setExpandedItems: (next) => {
      const ids = new Set(typeof next === 'function' ? next(expanded) : next);
      setCollapsed(new Set(set.order.map((e) => songNode(e.songId)).filter((id) => !ids.has(id))));
    },
    indent: 14,
    canReorder: true,
    reorderAreaPercentage: 0.5,
    canDrag: (items) => items.length === 1,
    canDrop: (items, target) => canDropAt(items, target),
    onDrop: (items, target) => {
      const node = items[0]?.getItemData();
      if (!node) return;
      // Dropped on the container itself (not between rows): the end of it.
      const children = target.item.getChildren();
      const at = isOrderedDragTarget(target) ? target : { childIndex: children.length, insertionIndex: children.filter((c) => !items.includes(c)).length };
      if (node.kind === 'song') return cmd.moveSong(node.songId, at.insertionIndex);
      if (node.kind !== 'item') return;
      // The tree hides unmarked Sections, so its positions map onto the full Arrangement.
      const all = wsRef.current.set.songs[node.songId]?.arrangement.items ?? [];
      const shown = children.map((c) => (c.getItemData() as { itemId: string }).itemId);
      if (copying.current) dispatch({ type: 'item/duplicate', songId: node.songId, itemId: node.itemId, toIndex: dropIndex(all, shown, at.childIndex), idSeed: newId() });
      else dispatch({ type: 'item/move', songId: node.songId, itemId: node.itemId, toIndex: dropIndex(all, shown, at.insertionIndex, node.itemId) });
    },
    features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature, dragAndDropFeature],
  });

  // Items and Songs change outside the tree (timeline edits, undo), so rebuild its rows.
  useEffect(() => tree.rebuildTree(), [tree, set]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' || e.key === 'Delete') return e.preventDefault(), cmd.deleteSelected();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') return e.preventDefault(), cmd.duplicateSelected();
    if (e.code === 'Space') return e.preventDefault(), ws.transport.toggle();
  };

  const bbt = (beat: number) => {
    const { bar, beat: b } = barBeatAt(projection.tempo, beat);
    return `${String(bar).padStart(3, '0')}|${String(b).padStart(2, '0')}`;
  };

  return (
    <div className="arrangement-list">
      <div className="list-columns">
        <span className="grow">{t('list.name')}</span>
        <span className="col">{t('list.start')}</span>
        <span className="col">{t('list.end')}</span>
      </div>
      <div
        {...tree.getContainerProps(t('browser.arrangement'))}
        className="tree"
        onKeyDown={onKeyDown}
        // Capture phase: tree rows stop dragover from bubbling, and Option can change mid-drag.
        onDragOverCapture={(e) => {
          copying.current = e.altKey;
          e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move';
        }}
        onDropCapture={(e) => (copying.current = e.altKey)}
      >
        {tree.getItems().map((item) => {
          const node = item.getItemData();
          const props = item.getProps();
          const id = item.getId();
          const isSelected = id === selected;
          const select = () => {
            item.setFocused();
            tree.setSelectedItems([id]);
          };
          if (node.kind === 'song') {
            const doc = set.songs[node.songId];
            const span = projection.songs.find((s) => s.songId === node.songId);
            const index = set.order.findIndex((e) => e.songId === node.songId);
            const gap = set.order[index]?.gapBefore;
            if (!doc) return null;
            return (
              <div
                {...props}
                key={id}
                className={`tree-row song${isSelected ? ' selected' : ''}${item.isDragTarget() ? ' drag-into' : ''}`}
                onClick={() => {
                  select();
                  if (span) cmd.goTo(span.startBeat);
                }}
                onDoubleClick={() => void cmd.editSong(node.songId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  select();
                  menu.open(e, songMenu(ws, cmd, node.songId));
                }}
              >
                <button
                  className="disclosure"
                  aria-label={item.isExpanded() ? t('list.collapse') : t('list.expand')}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (item.isExpanded()) item.collapse();
                    else item.expand();
                  }}
                  style={{ transform: item.isExpanded() ? 'rotate(90deg)' : undefined }}
                >
                  <Icon.disclosure />
                </button>
                <span className="song-index">{index + 1}</span>
                <span className="grow name">
                  {doc.song.title}
                  {gap && index > 0 && gap.value > 0 && <span className="tag" title={t('list.gapBefore', { gap: cmd.gapLabel(gap) })}>+{cmd.gapLabel(gap)}</span>}
                </span>
                <span className="tag key">{doc.song.key ?? '—'}</span>
                <span className="col">{span ? bbt(span.startBeat) : ''}</span>
                <span className="col">{span ? bbt(span.endBeat) : ''}</span>
              </div>
            );
          }
          if (node.kind !== 'item') return null;
          const doc = set.songs[node.songId];
          const it = doc?.arrangement.items.find((i) => i.id === node.itemId);
          const section = doc && it ? getSection(doc.song, it.sectionId) : undefined;
          const span = itemSpan(projection, node.itemId);
          if (!doc || !it || !section) return null;
          return (
            <div
              {...props}
              key={id}
              className={`tree-row item${isSelected ? ' selected' : ''}`}
              style={{ paddingLeft: 26 }}
              onClick={() => {
                select();
                if (span) cmd.goTo(span.startBeat);
              }}
              onDoubleClick={() => void cmd.editSection(node.songId, section.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                select();
                menu.open(e, itemMenu(ws, cmd, node.songId, it, () => void cmd.renameSection(node.songId, section.id)));
              }}
            >
              <span className="swatch" style={{ background: sectionColor(section.type) }} />
              <span className="grow name">
                {section.name}
                {it.repeats > 1 && <span className="tag">×{it.repeats}</span>}
                {it.extensionBars > 0 && <span className="tag">+{it.extensionBars}</span>}
              </span>
              <span className="col">{span ? bbt(span.startBeat) : ''}</span>
              <span className="col">{span ? bbt(span.endBeat) : ''}</span>
            </div>
          );
        })}
        <div style={tree.getDragLineStyle()} className="drag-line" />
        {set.order.length === 0 && <p className="muted list-empty">{t('list.noSongs')}</p>}
      </div>
      {menu.element}
    </div>
  );
}

/**
 * Items move within their own Song; Songs move within the Set. Headless Tree
 * also asks about the parent without a position (to decide whether rows can
 * become siblings there), so the container alone decides.
 */
function canDropAt(items: ItemInstance<Node>[], target: DragTarget<Node>): boolean {
  const node = items[0]?.getItemData();
  if (!node) return false;
  const into = target.item.getItemData();
  if (node.kind === 'song') return into.kind === 'root';
  if (node.kind === 'item') return into.kind === 'song' && into.songId === node.songId;
  return false;
}

function nameOf(set: SetDoc, node: Node): string {
  if (node.kind === 'song') return set.songs[node.songId]?.song.title ?? '';
  if (node.kind === 'item') {
    const doc = set.songs[node.songId];
    const item = doc?.arrangement.items.find((i) => i.id === node.itemId);
    return (item && doc?.song.sections.find((s) => s.id === item.sectionId)?.name) ?? '';
  }
  return t('browser.arrangement');
}
