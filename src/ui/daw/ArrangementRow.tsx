/**
 * Arrangement track: one marker per marked Arrangement Item, the way Logic's
 * arrangement markers work. Each Song's items sit under that Song; unmarked
 * parts of a Song show no marker.
 * - Click selects. Option-click moves the playhead to the marker.
 * - Drag moves the item within its Song; Option-drag copies it.
 * - Double-click opens Section Settings.
 * - Drag either edge to resize the Section (when the item plays once with no
 *   extension, so its edges are the Section's); see `section/resize`.
 * - Right-click for Section Type, repeats, extension, Count-In, and more;
 *   right-click empty space to mark a new Section there.
 */
import { useMemo, useRef, useState } from 'react';
import { dropIndex } from '../../domain/arrangement';
import { SECTION_TYPES } from '../../domain/sectionTypes';
import { itemSpan, sourceAt } from '../../domain/setProjection';
import { getSection, isMarked, sectionIndexAt, sectionRange } from '../../domain/song';
import { t } from '../../i18n';
import { sectionTypeLabel } from '../../i18n/text';
import { sectionColor, textOn } from '../sectionColors';
import { SECTION_MIME } from './BrowserTree';
import { newId } from '../store';
import { commands } from './commands';
import { type MenuEntry, useContextMenu } from './Menu';
import { addSectionEntries, itemMenu } from './menus';
import { capturePointer, createDoubleClick } from './pointer';
import { useGeometry, useWorkspace } from './workspace';

type Drag =
  | { kind: 'move'; songId: string; itemId: string; startX: number; x: number; active: boolean; copy: boolean }
  | { kind: 'resize'; edge: 'start' | 'end'; songId: string; itemId: string; edgeBeat: number; beat: number };

/** Length of a new Section marked with "New Section Here", like a new Logic arrangement marker. */
const NEW_SECTION_BARS = 8;

export function ArrangementRow() {
  const ws = useWorkspace();
  const { set, projection, view, setView, dispatch } = ws;
  const geo = useGeometry();
  const rowRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sectionDrop, setSectionDrop] = useState<number | null>(null);
  const menu = useContextMenu();
  const isDoubleClick = useMemo(() => createDoubleClick(), []);
  const cmd = commands(ws);

  const spans = projection.songs.flatMap(({ songId }) => {
    const doc = set.songs[songId];
    if (!doc) return [];
    return doc.arrangement.items.flatMap((item) => {
      const span = itemSpan(projection, item.id);
      const section = getSection(doc.song, item.sectionId);
      return span && section && isMarked(section) ? [{ songId, song: doc.song, item, span, section }] : [];
    });
  });

  /**
   * Where an item dropped at `x` lands in its Song's Arrangement: `index` for a
   * move (without the item), `copyIndex` for a copy, plus the caret position.
   * Markers only show marked Sections, so positions map through `dropIndex`.
   */
  const dropTarget = (songId: string, itemId: string | null, x: number) => {
    const beat = x / view.pxPerBeat;
    const items = set.songs[songId]?.arrangement.items ?? [];
    const own = spans.filter((s) => s.songId === songId);
    const shown = own.map((s) => s.item.id);
    const before = (list: typeof own) => list.filter((s) => (s.span.startBeat + s.span.endBeat) / 2 < beat).length;
    const others = own.filter((s) => s.item.id !== itemId);
    const k = before(others);
    const caretBeat = k < others.length ? others[k]!.span.startBeat : (others[others.length - 1]?.span.endBeat ?? 0);
    return {
      index: itemId ? dropIndex(items, shown, k, itemId) : 0,
      copyIndex: dropIndex(items, shown, before(own)),
      caretX: geo.x(caretBeat),
    };
  };

  const localX = (clientX: number) => clientX - rowRef.current!.getBoundingClientRect().left;
  const select = (songId: string, itemId: string) => setView({ type: 'set', patch: { selection: { kind: 'item', id: itemId, songId } } });

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.kind === 'move') {
      const x = localX(e.clientX);
      setDrag({ ...drag, x, active: drag.active || Math.abs(x - drag.startX) > 4, copy: e.altKey });
    } else {
      setDrag({ ...drag, beat: geo.snap(localX(e.clientX) / view.pxPerBeat, e.altKey) });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    setDrag(null);
    if (drag.kind === 'resize') {
      const entry = spans.find((s) => s.item.id === drag.itemId);
      const range = entry && sectionRange(entry.song, entry.section.id);
      const delta = drag.beat - drag.edgeBeat;
      if (entry && range && delta !== 0) {
        const beat = (drag.edge === 'start' ? range.startBeat : range.endBeat) + delta;
        dispatch({ type: 'section/resize', songId: drag.songId, sectionId: entry.section.id, edge: drag.edge, beat, idSeed: newId() });
      }
      return;
    }
    if (!drag.active) {
      if (e.altKey) cmd.goToItem(drag.itemId);
      else select(drag.songId, drag.itemId);
      const entry = spans.find((s) => s.item.id === drag.itemId);
      if (isDoubleClick(drag.itemId) && entry) void cmd.editSection(drag.songId, entry.section.id);
      return;
    }
    const target = dropTarget(drag.songId, drag.itemId, drag.x);
    if (drag.copy) dispatch({ type: 'item/duplicate', songId: drag.songId, itemId: drag.itemId, toIndex: target.copyIndex, idSeed: newId() });
    else dispatch({ type: 'item/move', songId: drag.songId, itemId: drag.itemId, toIndex: target.index });
  };

  const emptyMenu = (clientX: number, free: boolean): MenuEntry[] => {
    const beat = geo.snap(localX(clientX) / view.pxPerBeat, free);
    const span = projection.songs.find((s) => beat >= s.gapStartBeat && beat < s.endBeat) ?? projection.songs[projection.songs.length - 1];
    if (!span) return [{ label: t('command.newSong'), onSelect: () => void cmd.newSong(0) }];
    const doc = set.songs[span.songId]!;
    // Marking needs an unmarked Section under the pointer.
    const at = sourceAt(projection, beat);
    const unmarked = at?.songId === span.songId && doc.song.sections[sectionIndexAt(doc.song, at.sourceBeat)]?.type === null;
    const index = doc.arrangement.items.filter((it) => {
      const s = itemSpan(projection, it.id);
      return s && (s.startBeat + s.endBeat) / 2 < beat;
    }).length;
    const reuse = addSectionEntries(ws, span.songId, index);
    return [
      { kind: 'heading', label: doc.song.title },
      {
        kind: 'submenu',
        label: t('item.newSectionHere'),
        disabled: !unmarked,
        entries: SECTION_TYPES.map((type) => ({
          label: sectionTypeLabel(type),
          swatch: sectionColor(type),
          onSelect: () => at && dispatch({ type: 'section/mark', songId: span.songId, beat: at.sourceBeat, bars: NEW_SECTION_BARS, sectionType: type, idSeed: newId() }),
        })),
      },
      { kind: 'submenu', label: t('item.repeatSectionHere'), disabled: reuse.length === 0, entries: reuse },
      { kind: 'separator' },
      { label: t('command.resetArrangement'), onSelect: () => cmd.resetArrangement(span.songId) },
    ];
  };

  const moving = drag?.kind === 'move' && drag.active ? drag : null;
  const target = moving ? dropTarget(moving.songId, moving.itemId, moving.x) : null;
  const dragged = moving ? spans.find((s) => s.item.id === moving.itemId) : undefined;

  return (
    <div
      ref={rowRef}
      className={`row-global lane${drag?.kind === 'resize' ? ' is-resizing' : moving ? ' is-moving' : ''}`}
      data-accepts="section"
      style={{ position: 'relative', background: 'var(--panel)' }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerDown={(e) => e.target === e.currentTarget && setView({ type: 'set', patch: { selection: null } })}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) menu.open(e, emptyMenu(e.clientX, e.altKey));
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(SECTION_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setSectionDrop(localX(e.clientX));
      }}
      onDragLeave={() => setSectionDrop(null)}
      onDrop={(e) => {
        setSectionDrop(null);
        const raw = e.dataTransfer.getData(SECTION_MIME);
        if (!raw) return;
        e.preventDefault();
        const { songId, sectionId } = JSON.parse(raw) as { songId: string; sectionId: string };
        dispatch({ type: 'item/insert', songId, sectionId, index: dropTarget(songId, null, localX(e.clientX)).copyIndex, idSeed: newId() });
      }}
    >
      {spans.map(({ songId, song, item, span, section }) => {
        const color = sectionColor(section.type);
        const left = geo.x(span.startBeat);
        const width = geo.x(span.endBeat) - left;
        const selected = view.selection?.kind === 'item' && view.selection.id === item.id;
        const range = sectionRange(song, item.sectionId)!;
        const sectionBeats = range.endBeat - range.startBeat;
        // Edges belong to the Section only when the item plays it once, as is.
        const resizable = item.repeats === 1 && item.extensionBars === 0;
        const resizing = drag?.kind === 'resize' && drag.itemId === item.id ? drag : null;
        const shown = resizing
          ? resizing.edge === 'start'
            ? { left: Math.min(geo.x(resizing.beat), left + width - 4), width: Math.max(4, left + width - geo.x(resizing.beat)) }
            : { left, width: Math.max(4, geo.x(resizing.beat) - left) }
          : { left, width };
        const handle = (edge: 'start' | 'end') => (
          <span
            className={`arr-resize ${edge}`}
            title={edge === 'start' ? t('item.resizeStart') : t('item.resizeEnd')}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              capturePointer(rowRef.current, e.pointerId);
              const edgeBeat = edge === 'start' ? span.startBeat : span.endBeat;
              setDrag({ kind: 'resize', edge, songId, itemId: item.id, edgeBeat, beat: edgeBeat });
            }}
          />
        );
        return (
          <div
            key={item.id}
            className={`arr-marker${selected ? ' selected' : ''}${moving?.itemId === item.id && !moving.copy ? ' dragging' : ''}${resizing ? ' resizing' : ''}`}
            style={{ ...shown, background: color, color: textOn(color) }}
            title={`${section.name}${item.repeats > 1 ? ` ×${item.repeats}` : ''}`}
            onPointerDown={(e) => {
              if (e.button !== 0 || renaming === item.id) return;
              e.stopPropagation();
              capturePointer(rowRef.current, e.pointerId);
              const x = localX(e.clientX);
              setDrag({ kind: 'move', songId, itemId: item.id, startX: x, x, active: false, copy: e.altKey });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              select(songId, item.id);
              menu.open(e, itemMenu(ws, cmd, songId, item, () => setRenaming(item.id)));
            }}
          >
            {renaming === item.id ? (
              <input
                autoFocus
                defaultValue={section.name}
                onPointerDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  dispatch({ type: 'section/rename', songId, sectionId: section.id, name: e.target.value });
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                  e.stopPropagation();
                }}
              />
            ) : (
              <>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{section.name}</span>
                {item.repeats > 1 && <span className="badge">×{item.repeats}</span>}
                {item.extensionBars > 0 && <span className="badge">+{item.extensionBars}</span>}
                {item.countInBars !== null && (
                  <span className="badge" title={t('item.countInOverride')}>
                    {item.countInBars === 0 ? t('item.noCount') : t('item.barCount', { count: item.countInBars })}
                  </span>
                )}
              </>
            )}
            {Array.from({ length: item.repeats - 1 }, (_, r) => (
              <span key={r} className="repeat-line" style={{ left: geo.x(sectionBeats * (r + 1)) }} />
            ))}
            {resizable && handle('start')}
            {resizable && handle('end')}
          </div>
        );
      })}
      {target && <div className="drop-caret" style={{ left: target.caretX - 1 }} />}
      {sectionDrop !== null && <div className="drop-caret" style={{ left: sectionDrop - 1 }} />}
      {moving && dragged && (
        <div
          className="drag-ghost"
          style={{
            left: moving.x - (moving.startX - geo.x(dragged.span.startBeat)),
            width: geo.x(dragged.span.endBeat - dragged.span.startBeat),
            background: sectionColor(dragged.section.type),
            color: textOn(sectionColor(dragged.section.type)),
          }}
        >
          {moving.copy ? '+ ' : ''}
          {dragged.section.name}
        </div>
      )}
      {menu.element}
    </div>
  );
}
