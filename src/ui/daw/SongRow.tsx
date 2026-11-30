/**
 * Songs row: one block per Song in the Set, with its Gap before it.
 * - Click selects; Option-click moves the playhead to the Song.
 * - Drag to reorder the Songs; double-click for the Song settings.
 * - Drag the end of a Song without a recording to set how many bars it plays (`song/setLength`).
 * - Right-click for key, Gap, Song boundaries (split, start, end), and more.
 * - Drop a key from the Browser on a Song to set its key.
 * - Double-click or right-click empty space to add a Song there; it needs no recording.
 */
import { useMemo, useRef, useState } from 'react';
import { minPlayedBars } from '../../domain/project';
import { playedBars } from '../../domain/projection';
import type { SongSpan } from '../../domain/setProjection';
import { hasAudio } from '../../domain/song';
import { segmentAt } from '../../domain/tempo';
import { meterText } from '../../domain/meter';
import { formatNumber, t } from '../../i18n';
import { newId } from '../store';
import { commands } from './commands';
import { useContextMenu } from './Menu';
import { songMenu } from './menus';
import { capturePointer, createDoubleClick } from './pointer';
import { useGeometry, useWorkspace } from './workspace';

export const KEY_MIME = 'application/x-cued-key';

type Drag =
  | { kind: 'move'; songId: string; startX: number; x: number; active: boolean }
  | { kind: 'resize'; songId: string; edgeBeat: number; beat: number; minBeat: number };

/** A Song being moved, once past the threshold. */
const movingOf = (drag: Drag | null) => (drag?.kind === 'move' && drag.active ? drag : null);
const resizingOf = (drag: Drag | null) => (drag?.kind === 'resize' ? drag : null);

export function SongRow() {
  const ws = useWorkspace();
  const { set, projection, view, setView } = ws;
  const geo = useGeometry();
  const rowRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [keyDrop, setKeyDrop] = useState<string | null>(null);
  const menu = useContextMenu();
  const isDoubleClick = useMemo(() => createDoubleClick(), []);
  const cmd = commands(ws);
  const localX = (clientX: number) => clientX - rowRef.current!.getBoundingClientRect().left;
  const beatAt = (clientX: number) => localX(clientX) / view.pxPerBeat;
  const songUnder = (clientX: number) => {
    const beat = beatAt(clientX);
    return projection.songs.find((s) => beat >= s.gapStartBeat && beat < s.endBeat) ?? null;
  };

  /** Index among the other Songs where the dragged one would land, and the caret position. */
  const dropTarget = (songId: string, x: number) => {
    const beat = x / view.pxPerBeat;
    const others = projection.songs.filter((s) => s.songId !== songId);
    const index = others.filter((s) => (s.startBeat + s.endBeat) / 2 < beat).length;
    const caretBeat = index < others.length ? others[index]!.gapStartBeat : (others[others.length - 1]?.endBeat ?? 0);
    return { index, caretX: geo.x(caretBeat) };
  };
  const moving = movingOf(drag);
  const resizing = resizingOf(drag);
  const target = moving ? dropTarget(moving.songId, moving.x) : null;

  const startDrag = (e: React.PointerEvent, next: Drag) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    capturePointer(rowRef.current, e.pointerId);
    setDrag(next);
  };
  /** Starts dragging a Song's end; it stops where the Sections leave no bars to remove. */
  const startResize = (e: React.PointerEvent, span: SongSpan) => {
    const doc = set.songs[span.songId]!;
    const spare = playedBars(doc.song, doc.arrangement) - minPlayedBars(doc.song, doc.arrangement);
    const minBeat = span.endBeat - spare * segmentAt(projection.tempo, span.endBeat - 1).beatsPerBar;
    startDrag(e, { kind: 'resize', songId: span.songId, edgeBeat: span.endBeat, beat: span.endBeat, minBeat });
  };
  /** The Song plays as many more or fewer bars as its end moved. */
  const endResize = (r: Extract<Drag, { kind: 'resize' }>) => {
    const doc = set.songs[r.songId];
    const bars = Math.round((r.beat - r.edgeBeat) / segmentAt(projection.tempo, r.edgeBeat - 1).beatsPerBar);
    if (doc && bars !== 0) ws.dispatch({ type: 'song/setLength', songId: r.songId, bars: playedBars(doc.song, doc.arrangement) + bars, idSeed: newId() });
  };
  const blockStyle = (span: SongSpan) => {
    const left = geo.x(span.startBeat);
    const end = resizing?.songId === span.songId ? Math.max(left + 4, geo.x(resizing.beat)) : geo.x(span.endBeat);
    return { left, width: end - left };
  };

  return (
    <div
      ref={rowRef}
      className={`row-global lane song-row${keyDrop ? ' drop-target' : ''}${resizing ? ' is-resizing' : ''}`}
      data-accepts="key"
      onPointerMove={(e) => {
        if (!drag) return;
        if (drag.kind === 'resize') return setDrag({ ...drag, beat: Math.max(drag.minBeat, geo.snap(beatAt(e.clientX), e.altKey)) });
        const x = localX(e.clientX);
        setDrag({ ...drag, x, active: drag.active || Math.abs(x - drag.startX) > 4 });
      }}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && !songUnder(e.clientX)) void cmd.newSong(cmd.insertIndexAt(beatAt(e.clientX)));
      }}
      onPointerUp={(e) => {
        if (!drag) return;
        setDrag(null);
        if (drag.kind === 'resize') return endResize(drag);
        if (drag.active) return cmd.moveSong(drag.songId, dropTarget(drag.songId, drag.x).index);
        if (e.altKey) return cmd.goTo(projection.songs.find((s) => s.songId === drag.songId)?.startBeat ?? 0);
        setView({ type: 'set', patch: { selection: { kind: 'song', id: drag.songId } } });
        if (isDoubleClick(drag.songId)) void cmd.editSong(drag.songId);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const span = songUnder(e.clientX);
        const beat = geo.snap(beatAt(e.clientX), e.altKey);
        if (span) {
          setView({ type: 'set', patch: { selection: { kind: 'song', id: span.songId } } });
          menu.open(e, songMenu(ws, cmd, span.songId, beat));
        } else {
          const index = cmd.insertIndexAt(beat);
          menu.open(e, [
            { label: t('song.newHere'), onSelect: () => void cmd.newSong(index) },
            { label: t('command.insertAudioFile'), onSelect: () => void cmd.insertAudio(index) },
          ]);
        }
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(KEY_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setKeyDrop(songUnder(e.clientX)?.songId ?? null);
      }}
      onDragLeave={() => setKeyDrop(null)}
      onDrop={(e) => {
        const key = e.dataTransfer.getData(KEY_MIME);
        const span = songUnder(e.clientX);
        setKeyDrop(null);
        if (!key || !span) return;
        e.preventDefault();
        cmd.setKey(span.songId, key);
      }}
    >
      {projection.songs.map((span, i) => {
        const doc = set.songs[span.songId];
        if (!doc) return null;
        const seg = segmentAt(span.local.tempo, 0);
        const selected = view.selection?.kind === 'song' && view.selection.id === span.songId;
        const gap = set.order.find((e) => e.songId === span.songId)?.gapBefore;
        return (
          <div key={span.songId} style={{ display: 'contents' }}>
            {span.startBeat > span.gapStartBeat && gap && (
              <div
                className="song-gap"
                style={{ left: geo.x(span.gapStartBeat), width: geo.x(span.startBeat - span.gapStartBeat) }}
                title={t('gap.gap')}
                onDoubleClick={() => void cmd.editGap(span.songId)}
              >
                {cmd.gapLabel(gap)}
              </div>
            )}
            <div
              className={`song-block${selected ? ' selected' : ''}${keyDrop === span.songId ? ' key-target' : ''}${moving?.songId === span.songId ? ' dragging' : ''}${resizing?.songId === span.songId ? ' resizing' : ''}`}
              style={blockStyle(span)}
              title={doc.song.title}
              onPointerDown={(e) => {
                const x = localX(e.clientX);
                startDrag(e, { kind: 'move', songId: span.songId, startX: x, x, active: false });
              }}
            >
              <span className="song-index">{i + 1}</span>
              <span className="song-name">{doc.song.title}</span>
              <span className="song-meta">
                {doc.song.key ? `${doc.song.key} · ` : ''}
                {t('tempo.bpm', { bpm: formatNumber(seg.bpm, 1) })} · {meterText(seg)}
              </span>
              {doc.song.audioId && ws.audio.get(doc.song.audioId)?.status === 'missing' && <span className="song-meta warn">{t('song.recordingMissing')}</span>}
              {!hasAudio(doc.song) && (
                <span
                  className="arr-resize end"
                  title={t('song.end')}
                  onPointerDown={(e) => startResize(e, span)}
                />
              )}
            </div>
          </div>
        );
      })}
      {target && <div className="drop-caret" style={{ left: target.caretX - 1 }} />}
      {menu.element}
    </div>
  );
}
