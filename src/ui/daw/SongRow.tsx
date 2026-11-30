/**
 * Songs row: one block per Song in the Set, with its Gap before it.
 * - Click selects; Option-click moves the playhead to the Song.
 * - Drag to reorder the Songs; double-click for the Song settings.
 * - Right-click for key, Gap, Song boundaries (split, start, end), and more.
 * - Drop a key from the Browser on a Song to set its key.
 * - Double-click or right-click empty space to add a Song there; it needs no recording.
 */
import { useMemo, useRef, useState } from 'react';
import { segmentAt } from '../../domain/tempo';
import { meterText } from '../../domain/meter';
import { formatNumber, t } from '../../i18n';
import { commands } from './commands';
import { useContextMenu } from './Menu';
import { songMenu } from './menus';
import { capturePointer, createDoubleClick } from './pointer';
import { useGeometry, useWorkspace } from './workspace';

export const KEY_MIME = 'application/x-cued-key';

type Drag = { songId: string; startX: number; x: number; active: boolean };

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
  const moving = drag?.active ? drag : null;
  const target = moving ? dropTarget(moving.songId, moving.x) : null;

  return (
    <div
      ref={rowRef}
      className={`row-global lane song-row${keyDrop ? ' drop-target' : ''}`}
      data-accepts="key"
      onPointerMove={(e) => {
        if (!drag) return;
        const x = localX(e.clientX);
        setDrag({ ...drag, x, active: drag.active || Math.abs(x - drag.startX) > 4 });
      }}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && !songUnder(e.clientX)) void cmd.newSong(cmd.insertIndexAt(beatAt(e.clientX)));
      }}
      onPointerUp={(e) => {
        if (!drag) return;
        setDrag(null);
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
        const selected = view.selection?.kind === 'song' && view.selection.id === span.songId;
        const seg = segmentAt(span.local.tempo, 0);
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
              className={`song-block${selected ? ' selected' : ''}${keyDrop === span.songId ? ' key-target' : ''}${moving?.songId === span.songId ? ' dragging' : ''}`}
              style={{ left: geo.x(span.startBeat), width: geo.x(span.endBeat - span.startBeat) }}
              title={doc.song.title}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                capturePointer(rowRef.current, e.pointerId);
                const x = localX(e.clientX);
                setDrag({ songId: span.songId, startX: x, x, active: false });
              }}
            >
              <span className="song-index">{i + 1}</span>
              <span className="song-name">{doc.song.title}</span>
              <span className="song-meta">
                {doc.song.key ? `${doc.song.key} · ` : ''}
                {t('tempo.bpm', { bpm: formatNumber(seg.bpm, 1) })} · {meterText(seg)}
              </span>
              {doc.song.audioId && ws.audio.get(doc.song.audioId)?.status === 'missing' && <span className="song-meta warn">{t('song.recordingMissing')}</span>}
            </div>
          </div>
        );
      })}
      {target && <div className="drop-caret" style={{ left: target.caretX - 1 }} />}
      {menu.element}
    </div>
  );
}
