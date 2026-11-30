/**
 * Global tracks, as in Logic: Tempo and Signature. They show the arranged Set;
 * edits go to the Tempo Map of the Song heard there, at the matching bar of
 * its recording.
 * - Tempo: the tempo as a stepped line. Drag a point up or down to change the
 *   tempo (Shift for tenths), sideways to move the change to another bar.
 *   Double-click to add a change; right-click for Edit, Remove, Tempo & Grid.
 * - Signature: one pill per meter change. Double-click to add; right-click to
 *   edit or remove.
 */
import { meterText } from '../../domain/meter';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SetProjection } from '../../domain/setProjection';
import { sourceNear } from '../../domain/setProjection';
import {
  MAX_BPM,
  MIN_BPM,
  moveTempoChange,
  nearestBarLine,
  segmentAt,
  setTempoChange,
} from '../../domain/tempo';
import { formatNumber } from '../../i18n';
import { commands } from './commands';
import { useContextMenu } from './Menu';
import { capturePointer, createDoubleClick } from './pointer';
import { TempoPopover } from './TempoPopover';
import { useGeometry, useWorkspace } from './workspace';

export const TEMPO_ROW_HEIGHT = 56;
const PAD = 7;

export function GlobalRowHeaders() {
  const { t } = useTranslation();
  return (
    <>
      <div className="row-tempo global-header">{t('tempo.tempo')}</div>
      <div className="row-global global-header">{t('tempo.signature')}</div>
    </>
  );
}

interface TempoPoint {
  songId: string;
  outBeat: number;
  bpm: number;
  /** The Song's own change this point edits. */
  sourceStart: number;
  opening: boolean;
}

/** One point per tempo heard inside each Song: its opening tempo and every change after it. */
function tempoPoints(sp: SetProjection, songs: ReturnType<typeof useWorkspace>['set']['songs']): TempoPoint[] {
  const points: TempoPoint[] = [];
  for (const span of sp.songs) {
    const song = songs[span.songId]?.song;
    if (!song) continue;
    let last: number | null = null;
    for (const seg of span.local.tempo.segments) {
      if (seg.bpm === last) continue;
      last = seg.bpm;
      const outBeat = span.startBeat + seg.startBeat;
      const at = sourceNear(sp, outBeat);
      const src = at && at.songId === span.songId ? segmentAt(song.tempo, at.sourceBeat) : song.tempo.segments[0]!;
      points.push({ songId: span.songId, outBeat, bpm: seg.bpm, sourceStart: src.startBeat, opening: src === song.tempo.segments[0] });
    }
  }
  return points;
}

function tempoRange(points: TempoPoint[]): [number, number] {
  if (points.length === 0) return [100, 140];
  const lo = Math.min(...points.map((p) => p.bpm));
  const hi = Math.max(...points.map((p) => p.bpm));
  const mid = (lo + hi) / 2;
  const half = Math.max(20, (hi - lo) / 2 + 10);
  return [Math.max(MIN_BPM - 10, Math.floor((mid - half) / 5) * 5), Math.min(MAX_BPM + 10, Math.ceil((mid + half) / 5) * 5)];
}

const pointKey = (p: TempoPoint) => `${p.songId}:${p.sourceStart}:${p.outBeat}`;

type PointDrag = { point: TempoPoint; key: string; startY: number; startX: number; bpm: number; beat: number; range: [number, number]; moved: boolean };

export function GlobalRows() {
  const ws = useWorkspace();
  const { set, projection, dispatch } = ws;
  const geo = useGeometry();
  const cmd = commands(ws);
  const tempoRef = useRef<HTMLDivElement>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const menu = useContextMenu();
  const { t } = useTranslation();
  const [drag, setDrag] = useState<PointDrag | null>(null);
  const [grid, setGrid] = useState<{ songId: string; anchor: DOMRect } | null>(null);
  const [isDouble] = useState(() => createDoubleClick());

  const points = tempoPoints(projection, set.songs);
  const range = drag?.range ?? tempoRange(points);
  const y = (bpm: number) => PAD + (1 - (bpm - range[0]) / (range[1] - range[0])) * (TEMPO_ROW_HEIGHT - 2 * PAD);
  const bpmAtDy = (start: number, dy: number, fine: boolean) => {
    const per = (range[1] - range[0]) / (TEMPO_ROW_HEIGHT - 2 * PAD);
    const raw = start - dy * per;
    const stepped = fine ? Math.round(raw * 10) / 10 : Math.round(raw);
    return Math.min(MAX_BPM, Math.max(MIN_BPM, stepped));
  };
  const beatAt = (clientX: number, el: HTMLElement | null) => Math.max(0, geo.beatAt(clientX, el!));

  // The line, per Song: horizontal at each tempo, vertical at each change. A held point shows where it would land.
  const shown = points.map((p) => {
    const key = pointKey(p);
    return drag?.key === key ? { ...p, key, held: true, bpm: drag.bpm, outBeat: drag.beat } : { ...p, key, held: false };
  });
  const paths = projection.songs.map((span) => {
    const own = shown.filter((p) => p.songId === span.songId).sort((a, b) => a.outBeat - b.outBeat);
    let d = '';
    own.forEach((p, i) => {
      const x0 = geo.x(i === 0 ? span.startBeat : p.outBeat);
      const x1 = geo.x(own[i + 1]?.outBeat ?? span.endBeat);
      d += `${i === 0 ? 'M' : 'L'}${x0},${y(p.bpm)} L${x1},${y(p.bpm)} `;
    });
    return { songId: span.songId, d };
  });

  const commitDrag = (dr: PointDrag) => {
    const doc = set.songs[dr.point.songId];
    if (!doc || !dr.moved) return;
    let tempo = doc.song.tempo;
    const src = tempo.segments.find((s) => s.startBeat === dr.point.sourceStart);
    if (!src) return;
    if (dr.bpm !== src.bpm) tempo = setTempoChange(tempo, src.startBeat, dr.bpm, src.beatsPerBar, src);
    if (!dr.point.opening && dr.beat !== dr.point.outBeat) {
      const to = cmd.sourceBarNear(dr.beat);
      if (to && to.songId === dr.point.songId) tempo = moveTempoChange(tempo, src.startBeat, to.bar);
    }
    if (tempo !== doc.song.tempo) dispatch({ type: 'song/setTempo', songId: dr.point.songId, tempo });
  };

  // One pill per meter change; a pill too close to the one before it (a short pickup bar) is left out.
  let lastX = -Infinity;
  const meters = projection.songs.flatMap((span) => {
    let last = '';
    return span.local.tempo.segments.flatMap((seg) => {
      // A partial bar (a pickup) shows its beats alone.
      const text = seg.grouping && !seg.part ? `${meterText(seg)} ${seg.grouping}` : meterText(seg);
      const outBeat = span.startBeat + seg.startBeat;
      if (text === last) return [];
      last = text;
      if (geo.x(outBeat) - lastX < 30) return [];
      lastX = geo.x(outBeat);
      return [{ songId: span.songId, outBeat, text }];
    });
  });

  return (
    <>
      <div
        ref={tempoRef}
        className="row-tempo lane tempo-lane"
        title={t('tempo.tempo')}
        onPointerMove={(e) => {
          if (!drag) return;
          const bpm = bpmAtDy(drag.point.bpm, e.clientY - drag.startY, e.shiftKey);
          const beat = drag.point.opening ? drag.point.outBeat : nearestBarLine(projection.tempo, beatAt(e.clientX, tempoRef.current));
          const span = projection.songs.find((s) => s.songId === drag.point.songId)!;
          const inside = Math.min(span.endBeat - 1, Math.max(span.startBeat + 1, beat));
          setDrag({ ...drag, bpm, beat: drag.point.opening ? drag.point.outBeat : nearestBarLine(projection.tempo, inside), moved: true });
        }}
        onPointerUp={(e) => {
          if (drag) {
            commitDrag(drag);
            setDrag(null);
            return;
          }
          if (e.target === e.currentTarget && e.button === 0 && isDouble('tempo-lane')) void cmd.editTempoAt(beatAt(e.clientX, tempoRef.current));
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const beat = beatAt(e.clientX, tempoRef.current);
          const span = projection.songs.find((s) => beat >= s.gapStartBeat && beat < s.endBeat);
          menu.open(e, [
            { label: t('tempo.addTempoChange'), disabled: !span, onSelect: () => void cmd.editTempoAt(beat) },
            { label: t('command.tempoGrid'), disabled: !span, onSelect: () => span && setGrid({ songId: span.songId, anchor: anchorAt(e) }) },
          ]);
        }}
      >
        <svg className="tempo-line" style={{ width: geo.x(ws.timelineBeats), height: TEMPO_ROW_HEIGHT }} aria-hidden>
          {paths.map((p) => (
            <path key={p.songId} d={p.d} />
          ))}
        </svg>
        {shown.map((p) => {
          return (
            <div key={p.key} className="tempo-point-wrap" style={{ left: geo.x(p.outBeat), top: y(p.bpm) }}>
              <button
                className={`tempo-point${p.held ? ' held' : ''}`}
                aria-label={t('tempo.pointLabel', { bpm: round(p.bpm) })}
                title={t('tempo.bpm', { bpm: formatNumber(p.bpm, 6) })}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  capturePointer(tempoRef.current, e.pointerId);
                  const original = points.find((q) => pointKey(q) === p.key) ?? p;
                  setDrag({ point: original, key: p.key, startY: e.clientY, startX: e.clientX, bpm: p.bpm, beat: p.outBeat, range, moved: false });
                }}
                onDoubleClick={() => void cmd.editTempoAt(p.outBeat)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  menu.open(e, [
                    { kind: 'heading', label: `${t('tempo.bpm', { bpm: round(p.bpm) })} · ${set.songs[p.songId]?.song.title ?? ''}` },
                    { label: t('tempo.edit'), onSelect: () => void cmd.editTempoAt(p.outBeat) },
                    { label: t('tempo.removeChange'), disabled: p.opening, onSelect: () => cmd.removeTempoChangeAt(p.outBeat) },
                    { kind: 'separator' },
                    { label: t('command.tempoGrid'), onSelect: () => setGrid({ songId: p.songId, anchor: anchorAt(e) }) },
                  ]);
                }}
              />
              <span className="tempo-value">{round(p.bpm)}</span>
            </div>
          );
        })}
        {menu.element}
      </div>

      <div
        ref={meterRef}
        className="row-global lane"
        style={{ position: 'relative' }}
        title={t('tempo.signature')}
        onDoubleClick={(e) => e.target === e.currentTarget && void cmd.editSignatureAt(beatAt(e.clientX, meterRef.current))}
        onContextMenu={(e) => {
          e.preventDefault();
          const beat = beatAt(e.clientX, meterRef.current);
          menu.open(e, [{ label: t('tempo.addSignature'), disabled: !projection.songs.length, onSelect: () => void cmd.editSignatureAt(beat) }]);
        }}
      >
        {meters.map((m) => (
          <button
            key={`${m.songId}:${m.outBeat}`}
            className="global-label meter"
            style={{ left: geo.x(m.outBeat) }}
            onDoubleClick={() => void cmd.editSignatureAt(m.outBeat)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              menu.open(e, [
                { label: t('tempo.editSignature'), onSelect: () => void cmd.editSignatureAt(m.outBeat) },
                { label: t('tempo.removeSignature'), disabled: !cmd.tempoChangeAt(m.outBeat), onSelect: () => cmd.removeSignatureAt(m.outBeat) },
              ]);
            }}
          >
            {m.text}
          </button>
        ))}
      </div>
      {grid && <TempoPopover songId={grid.songId} anchor={grid.anchor} onClose={() => setGrid(null)} />}
    </>
  );
}

const anchorAt = (e: { clientX: number; clientY: number }) => new DOMRect(e.clientX, e.clientY, 0, 0);
const round = (n: number) => (Number.isInteger(n) ? formatNumber(n, 0) : formatNumber(n, 2, 1));
