/**
 * Tracks area: headers on the left, the timeline on the right. Rows from top
 * to bottom: Songs, Arrangement, global tracks (Tempo, Signature), ruler, then
 * one lane per Track.
 *
 * Drag a Track header up or down to reorder Tracks, and the column's right
 * edge to resize it (double-click for the default width).
 *
 * Pinch (or ⌘/⌥-scroll) zooms around the pointer. Audio files dropped anywhere
 * on the timeline become Songs at that place in the Set, on the Audio Track
 * they were dropped on (the first one elsewhere).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { barLines, beatToSec, secToBeat } from '../../domain/tempo';
import { t } from '../../i18n';
import { isAudioFile } from '../importAudio';
import { ArrangementRow } from './ArrangementRow';
import { commands } from './commands';
import { GlobalRowHeaders, GlobalRows } from './GlobalRows';
import { Icon } from './icons';
import { TrackLane } from './Lanes';
import { useContextMenu } from './Menu';
import { newTrackEntries, timelineMenu } from './menus';
import { Ruler } from './Ruler';
import { SongRow } from './SongRow';
import { TrackHeader } from './TrackHeader';
import { HEADER_WIDTH, clampZoom } from './view';
import { useGeometry, useWorkspace } from './workspace';

export function TracksArea() {
  const ws = useWorkspace();
  const { set, view, setView, transport, projection, timelineBeats } = ws;
  const geo = useGeometry();
  const scrollRef = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scroll, setScroll] = useState({ left: 0, width: 800 });
  const [fileDrop, setFileDrop] = useState<number | null>(null);
  const headersRef = useRef<HTMLDivElement>(null);
  const [reorder, setReorder] = useState<{ trackId: string; lineY: number } | null>(null);
  const menu = useContextMenu();
  const cmd = commands(ws);

  useLayoutEffect(() => {
    const el = scrollRef.current!;
    const update = () => setScroll({ left: el.scrollLeft, width: el.clientWidth });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, []);

  // Zoom around the pointer: trackpad pinch arrives as ctrl+wheel; ⌘ or ⌥ with the scroll wheel also zooms.
  const zoomAnchor = useRef<{ beat: number; x: number } | null>(null);
  const pxRef = useRef(view.pxPerBeat);
  pxRef.current = view.pxPerBeat;
  useEffect(() => {
    const el = scrollRef.current!;
    const zoomAt = (clientX: number, factor: number) => {
      const x = clientX - el.getBoundingClientRect().left;
      zoomAnchor.current = { beat: (el.scrollLeft + x) / pxRef.current, x };
      setView({ type: 'set', patch: { pxPerBeat: clampZoom(pxRef.current * factor) } });
    };
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.003)));
    };
    // Safari reports pinches as gesture events.
    let lastScale = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      lastScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number };
      zoomAt(g.clientX, g.scale / lastScale);
      lastScale = g.scale;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
    };
  }, [setView]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = zoomAnchor.current;
    if (!el || !anchor) return;
    zoomAnchor.current = null;
    el.scrollLeft = Math.max(0, anchor.beat * view.pxPerBeat - anchor.x);
  }, [view.pxPerBeat]);

  // Catch: keep the playhead in view while playing.
  const playheadX = geo.x(secToBeat(projection.tempo, transport.position));
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !view.catchPlayhead || !transport.playing) return;
    if (playheadX > el.scrollLeft + el.clientWidth - 60 || playheadX < el.scrollLeft) el.scrollLeft = Math.max(0, playheadX - 80);
  }, [playheadX, view.catchPlayhead, transport.playing]);

  // Grid behind the lanes, drawn for the visible part only.
  useEffect(() => {
    const canvas = canvasRef.current;
    const lanes = lanesRef.current;
    if (!canvas || !lanes) return;
    const dpr = window.devicePixelRatio || 1;
    const h = lanes.offsetHeight;
    canvas.width = Math.round(scroll.width * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${scroll.width}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const from = scroll.left / view.pxPerBeat;
    const to = (scroll.left + scroll.width) / view.pxPerBeat;
    const toX = (b: number) => Math.round(b * view.pxPerBeat - scroll.left);
    if (view.pxPerBeat >= 6) {
      ctx.fillStyle = '#383838';
      for (let b = Math.ceil(from); b <= to; b++) ctx.fillRect(toX(b), 0, 1, h);
    }
    ctx.fillStyle = '#494949';
    for (const b of barLines(projection.tempo, Math.max(0, from), to)) ctx.fillRect(toX(b), 0, 1, h);
    // Gaps between Songs, and the space past the end of the Set.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (const s of projection.songs) if (s.startBeat > s.gapStartBeat) ctx.fillRect(toX(s.gapStartBeat), 0, toX(s.startBeat) - toX(s.gapStartBeat), h);
    const endX = toX(projection.totalBeats);
    if (endX < scroll.width) ctx.fillRect(Math.max(0, endX), 0, scroll.width, h);
  }, [scroll, view.pxPerBeat, projection, set.tracks.length]);

  /** Where a Track dragged to `clientY` lands: an index among the Tracks, and the drop line's offset in the header column. */
  const reorderTarget = (clientY: number) => {
    const column = headersRef.current!;
    const rows = Array.from(column.querySelectorAll<HTMLElement>('[data-track-header]')).map((el) => el.getBoundingClientRect());
    const index = rows.findIndex((r) => clientY < r.top + r.height / 2);
    const at = index < 0 ? rows.length : index;
    const lineY = (at < rows.length ? rows[at]!.top : (rows[rows.length - 1]?.bottom ?? 0)) - column.getBoundingClientRect().top;
    return { index: at, lineY };
  };

  const grabTrack = (e: React.PointerEvent, track: { id: string }) => {
    if (e.button !== 0 || (e.target as Element).closest('button, input, select, .knob, .track-resize')) return;
    const startY = e.clientY;
    let active = false;
    const move = (ev: PointerEvent) => {
      if (!active && Math.abs(ev.clientY - startY) < 4) return;
      active = true;
      setReorder({ trackId: track.id, lineY: reorderTarget(ev.clientY).lineY });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setReorder(null);
      if (!active) return;
      const from = set.tracks.findIndex((t) => t.id === track.id);
      const { index } = reorderTarget(ev.clientY);
      const to = index > from ? index - 1 : index;
      if (from >= 0 && to !== from) ws.dispatch({ type: 'track/move', trackId: track.id, toIndex: to });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const resizeHeaders = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = headersRef.current!.offsetWidth;
    const move = (ev: PointerEvent) =>
      setView({ type: 'set', patch: { headerWidth: Math.round(Math.min(HEADER_WIDTH.max, Math.max(HEADER_WIDTH.min, start + ev.clientX - startX))) } });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('is-col-resizing');
    };
    document.body.classList.add('is-col-resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const width = geo.x(timelineBeats);
  const beatAtClient = (clientX: number) => Math.max(0, geo.beatAt(clientX, lanesRef.current!));
  /** The Audio Track lane under an event, if any. */
  const audioTrackAt = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-track-id]')?.dataset['trackId'];

  return (
    <section
      className={`tracks${view.tool === 'scissors' ? ' scissors' : ''}${reorder ? ' is-reordering' : ''}`}
      style={view.headerWidth ? ({ '--header-w': `${view.headerWidth}px` } as React.CSSProperties) : undefined}
    >
      <div className="headers" ref={headersRef}>
        <div className="row-global global-header">
          <strong style={{ color: 'var(--text)' }}>{t('tracksArea.songs')}</strong>
          <span className="grow" />
          <span title={t('tracksArea.setLength')}>{formatLength(beatToSec(projection.tempo, projection.totalBeats))}</span>
        </div>
        <div className="row-global global-header">{t('tracksArea.arrangement')}</div>
        {view.showGlobalTracks && <GlobalRowHeaders />}
        <div className="row-ruler ruler-header">
          <span className="grow">{t('tracksArea.tracks')}</span>
          <button
            className="btn mini"
            title={t('command.newTrack')}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              menu.open({ clientX: r.left, clientY: r.bottom + 2 }, newTrackEntries(cmd));
            }}
          >
            <Icon.plus />
          </button>
        </div>
        {set.tracks.map((track) => (
          <TrackHeader key={track.id} track={track} onGrab={grabTrack} dragging={reorder?.trackId === track.id} />
        ))}
        {reorder && <div className="track-drop-line" style={{ top: reorder.lineY - 1 }} />}
        <div className="headers-resize" onPointerDown={resizeHeaders} onDoubleClick={() => setView({ type: 'set', patch: { headerWidth: null } })} />
        <div
          className="headers-rest"
          onContextMenu={(e) => {
            e.preventDefault();
            menu.open(e, newTrackEntries(cmd));
          }}
        />
      </div>

      <div className="content" ref={scrollRef} onScroll={(e) => setScroll({ left: e.currentTarget.scrollLeft, width: e.currentTarget.clientWidth })}>
        <div className="content-inner" style={{ width }}>
          <SongRow />
          <ArrangementRow />
          {view.showGlobalTracks && <GlobalRows />}
          <Ruler />
          <div
            ref={lanesRef}
            style={{ position: 'relative' }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              setFileDrop(beatAtClient(e.clientX));
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setFileDrop(null)}
            onDrop={(e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              setFileDrop(null);
              const files = Array.from(e.dataTransfer.files).filter(isAudioFile);
              if (files.length) void ws.insertFiles(files, cmd.insertIndexAt(beatAtClient(e.clientX)), audioTrackAt(e.target));
            }}
            onContextMenu={(e) => {
              if (e.defaultPrevented) return;
              e.preventDefault();
              menu.open(e, timelineMenu(ws, cmd, geo.snap(beatAtClient(e.clientX), e.altKey), audioTrackAt(e.target)));
            }}
          >
            <canvas ref={canvasRef} className="grid-canvas" style={{ left: scroll.left }} />
            {set.tracks.map((track) => (
              <TrackLane key={track.id} track={track} />
            ))}
            {set.order.length === 0 && !view.emptyHintHidden && (
              <div className="empty-set" role="dialog" aria-label={t('tracksArea.startSet')}>
                <button className="btn mini close" title={t('common.close')} aria-label={t('common.close')} onClick={() => setView({ type: 'set', patch: { emptyHintHidden: true } })}>
                  <Icon.close />
                </button>
                <strong>{t('tracksArea.noSongsYet')}</strong>
                <span>{t('tracksArea.emptyLine')}</span>
                <div className="actions">
                  <button className="btn" onClick={() => void cmd.newSong(0)}>
                    <Icon.plus /> {t('command.newSong')}
                  </button>
                  <button className="btn" onClick={() => void cmd.insertAudio(0)}>
                    {t('command.insertAudioFile')}
                  </button>
                </div>
              </div>
            )}
            {fileDrop !== null && <FileDropCaret beat={fileDrop} />}
          </div>
          <div className="playhead" style={{ left: playheadX }} />
        </div>
      </div>
      {menu.element}
    </section>
  );
}

/** Where dropped files will go: before or after the Song under the pointer. */
function FileDropCaret({ beat }: { beat: number }) {
  const ws = useWorkspace();
  const geo = useGeometry();
  const index = commands(ws).insertIndexAt(beat);
  const after = ws.projection.songs[index - 1];
  const at = index === 0 ? 0 : (after?.endBeat ?? ws.projection.totalBeats);
  return <div className="file-drop-caret" style={{ left: geo.x(at) }} />;
}

function formatLength(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${String(Math.round(sec - m * 60)).padStart(2, '0')}`;
}
