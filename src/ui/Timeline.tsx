/**
 * Timeline View in Cut Mode: waveform on a bar grid, Sections, and Cut Markers.
 *
 * - Click the waveform to place a Cut Marker on the nearest bar (hold Alt for the nearest beat).
 * - Drag a marker handle to move it. Click a handle to select it; Delete or double-click removes it.
 * - Click a Section to select it. Click the ruler to move the playhead.
 *
 * The canvas only draws the visible part, so long Songs stay fast at any zoom.
 */
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Peaks, peakRange } from '../audio/peaks';
import { type SectionId, type Song, moveCut, sectionEndBeat } from '../domain/song';
import { barBeatAt, barLines, beatToSec, nearestBarLine, secToBeat } from '../domain/tempo';
import { sectionColor } from './sectionColors';
import { newId, useProject } from './store';

export type Selection = { kind: 'section'; id: SectionId } | { kind: 'marker'; sectionId: SectionId } | null;

interface Props {
  song: Song;
  peaks: Peaks;
  pxPerBeat: number;
  playheadSec: number;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onSeek: (sec: number) => void;
}

const RULER_H = 22;
const SECTIONS_H = 28;
const WAVE_H = 150;
const HEIGHT = RULER_H + SECTIONS_H + WAVE_H;

export function Timeline({ song, peaks, pxPerBeat, playheadSec, selection, onSelect, onSeek }: Props) {
  const { dispatch } = useProject();
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewWidth, setViewWidth] = useState(800);
  const [hoverBeat, setHoverBeat] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ sectionId: SectionId; beat: number; moved: boolean } | null>(null);

  // While dragging, draw the Song as it would look after the move.
  const shown = drag ? moveCut(song, drag.sectionId, drag.beat) : song;
  const x = (beat: number) => (beat - song.startBeat) * pxPerBeat;
  const beatAtClientX = (clientX: number) => {
    const rect = scrollRef.current!.getBoundingClientRect();
    return (clientX - rect.left + scrollRef.current!.scrollLeft) / pxPerBeat + song.startBeat;
  };
  const snap = (beat: number, free: boolean) => (free ? Math.round(beat) : nearestBarLine(song.tempo, beat));
  const contentWidth = (song.endBeat - song.startBeat) * pxPerBeat;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setViewWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep the playhead in view while playing.
  const playheadX = x(secToBeat(song.tempo, playheadSec));
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (playheadX > el.scrollLeft + el.clientWidth - 40 || playheadX < el.scrollLeft) el.scrollLeft = Math.max(0, playheadX - 40);
  }, [playheadX]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawWave(canvas, { song: shown, peaks, pxPerBeat, scrollLeft, width: viewWidth, selectedId: selection?.kind === 'section' ? selection.id : null });
  }, [shown, peaks, pxPerBeat, scrollLeft, viewWidth, selection]);

  const onWavePointerMove = (e: ReactPointerEvent) => setHoverBeat(snap(beatAtClientX(e.clientX), e.altKey));
  const onWaveClick = (e: React.MouseEvent) => {
    dispatch({ type: 'cut/add', songId: song.id, beat: snap(beatAtClientX(e.clientX), e.altKey), idSeed: newId() });
  };

  const onHandleDown = (e: ReactPointerEvent, sectionId: SectionId) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const start = song.sections.find((s) => s.id === sectionId)!.startBeat;
    setDrag({ sectionId, beat: start, moved: false });
    onSelect({ kind: 'marker', sectionId });
  };
  const onHandleMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    const beat = snap(beatAtClientX(e.clientX), e.altKey);
    if (beat !== drag.beat) setDrag({ ...drag, beat, moved: true });
  };
  const onHandleUp = () => {
    if (drag?.moved) dispatch({ type: 'cut/move', songId: song.id, sectionId: drag.sectionId, beat: drag.beat });
    setDrag(null);
  };

  const bars = barLines(song.tempo, song.startBeat, song.endBeat);
  const barPx = (bars[1] ?? 4) - (bars[0] ?? 0);
  const labelEvery = Math.max(1, Math.ceil(36 / (barPx * pxPerBeat)));

  return (
    <div className="timeline" ref={scrollRef} onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}>
      <div className="timeline-content" style={{ width: contentWidth, height: HEIGHT }}>
        <canvas ref={canvasRef} className="timeline-canvas" style={{ left: scrollLeft, top: RULER_H + SECTIONS_H }} />

        <div className="ruler" style={{ height: RULER_H }} onClick={(e) => onSeek(beatToSec(song.tempo, beatAtClientX(e.clientX)))}>
          {bars.map((b) => {
            const { bar } = barBeatAt(song.tempo, b);
            if ((bar - 1) % labelEvery !== 0) return null;
            return (
              <span key={b} className="ruler-label" style={{ left: x(b) }}>
                {bar}
              </span>
            );
          })}
        </div>

        <div className="section-row" style={{ top: RULER_H, height: SECTIONS_H }}>
          {shown.sections.map((s, i) => {
            const left = x(s.startBeat);
            const width = x(sectionEndBeat(shown, i)) - left;
            const selected = selection?.kind === 'section' && selection.id === s.id;
            return (
              <button
                key={s.id}
                className={`section-chip${selected ? ' selected' : ''}`}
                style={{ left, width, background: sectionColor(s.type, selected ? 0.95 : 0.7) }}
                onClick={() => onSelect({ kind: 'section', id: s.id })}
                title={s.name}
              >
                {s.name}
              </button>
            );
          })}
        </div>

        <div
          className="wave-hit"
          style={{ top: RULER_H + SECTIONS_H, height: WAVE_H }}
          onPointerMove={onWavePointerMove}
          onPointerLeave={() => setHoverBeat(null)}
          onClick={onWaveClick}
        />

        {hoverBeat !== null && !drag && <div className="ghost-marker" style={{ left: x(hoverBeat), top: RULER_H + SECTIONS_H, height: WAVE_H }} />}

        {shown.sections.slice(1).map((s) => {
          const selected = selection?.kind === 'marker' && selection.sectionId === s.id;
          return (
            <div key={s.id} className={`cut-marker${selected ? ' selected' : ''}`} style={{ left: x(s.startBeat), top: RULER_H, height: SECTIONS_H + WAVE_H }}>
              <div
                className="cut-handle"
                role="slider"
                aria-label={`Cut Marker before ${s.name}`}
                aria-valuenow={s.startBeat}
                onPointerDown={(e) => onHandleDown(e, s.id)}
                onPointerMove={onHandleMove}
                onPointerUp={onHandleUp}
                onDoubleClick={() => dispatch({ type: 'cut/remove', songId: song.id, sectionId: s.id })}
              />
            </div>
          );
        })}

        <div className="playhead" style={{ left: playheadX, height: HEIGHT }} />
      </div>
    </div>
  );
}

interface DrawParams {
  song: Song;
  peaks: Peaks;
  pxPerBeat: number;
  scrollLeft: number;
  width: number;
  selectedId: SectionId | null;
}

function drawWave(canvas: HTMLCanvasElement, { song, peaks, pxPerBeat, scrollLeft, width, selectedId }: DrawParams) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(WAVE_H * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${WAVE_H}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, WAVE_H);

  const beatAt = (px: number) => (scrollLeft + px) / pxPerBeat + song.startBeat;
  const toPx = (beat: number) => (beat - song.startBeat) * pxPerBeat - scrollLeft;
  const fromBeat = beatAt(0);
  const toBeat = beatAt(width);

  // Selected Section tint.
  const selIndex = song.sections.findIndex((s) => s.id === selectedId);
  if (selIndex >= 0) {
    const s = song.sections[selIndex]!;
    ctx.fillStyle = sectionColor(s.type, 0.12);
    ctx.fillRect(toPx(s.startBeat), 0, (sectionEndBeat(song, selIndex) - s.startBeat) * pxPerBeat, WAVE_H);
  }

  // Beat and bar grid.
  if (pxPerBeat >= 8) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let b = Math.ceil(fromBeat); b <= toBeat; b++) ctx.fillRect(Math.round(toPx(b)), 0, 1, WAVE_H);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  for (const b of barLines(song.tempo, fromBeat, toBeat)) ctx.fillRect(Math.round(toPx(b)), 0, 1, WAVE_H);

  // Waveform: one column per pixel, from the audio between that pixel's beats.
  const mid = WAVE_H / 2;
  ctx.fillStyle = 'hsl(200 15% 78%)';
  for (let px = 0; px < width; px++) {
    const [lo, hi] = peakRange(peaks, beatToSec(song.tempo, beatAt(px)), beatToSec(song.tempo, beatAt(px + 1)));
    const top = mid - hi * mid * 0.95;
    ctx.fillRect(px, top, 1, Math.max(1, (hi - lo) * mid * 0.95));
  }
}
