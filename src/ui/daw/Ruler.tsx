/**
 * Ruler: bar numbers of the arranged Song.
 * - Top strip: drag to set the Cycle area; click it to turn Cycle on or off.
 * - Lower part: click or drag to move the playhead.
 */
import { useRef, useState } from 'react';
import { barBeatAt, barLines, beatToSec, secToBeat } from '../../domain/tempo';
import { t, tip } from '../../i18n';
import { commands } from './commands';
import { useContextMenu } from './Menu';
import { timelineMenu } from './menus';
import { capturePointer } from './pointer';
import { useGeometry, useWorkspace } from './workspace';

export function Ruler() {
  const ws = useWorkspace();
  const { projection, view, setView, transport, timelineBeats } = ws;
  const menu = useContextMenu();
  const geo = useGeometry();
  const ref = useRef<HTMLDivElement>(null);
  const [cycleDrag, setCycleDrag] = useState<{ anchor: number; beat: number; moved: boolean } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const beatAt = (clientX: number) => Math.max(0, geo.beatAt(clientX, ref.current!));
  const seekTo = (clientX: number) => transport.seek(beatToSec(projection.tempo, Math.min(beatAt(clientX), projection.totalBeats)));

  const lines = barLines(projection.tempo, 0, timelineBeats);
  const barPx = view.pxPerBeat * (projection.tempo.segments[0]?.beatsPerBar ?? 4);
  const every = [1, 2, 4, 8, 16, 32].find((n) => n * barPx >= 34) ?? 64;

  const cycle = cycleDrag
    ? { startBeat: Math.min(cycleDrag.anchor, cycleDrag.beat), endBeat: Math.max(cycleDrag.anchor, cycleDrag.beat) }
    : view.cycle;

  return (
    <div
      className="row-ruler"
      style={{ position: 'relative' }}
      ref={ref}
      onContextMenu={(e) => {
        e.preventDefault();
        const beat = geo.snap(beatAt(e.clientX), e.altKey);
        const cmd = commands(ws);
        menu.open(e, [
          ...(view.cycle
            ? [
                { label: t('control.cycle'), checked: view.cycleOn, shortcut: 'C', onSelect: () => setView({ type: 'toggle', key: 'cycleOn' }) },
                { label: t('timeline.clearCycleArea'), onSelect: () => setView({ type: 'set', patch: { cycle: null, cycleOn: false } }) },
                { kind: 'separator' as const },
              ]
            : []),
          ...timelineMenu(ws, cmd, beat),
        ]);
      }}
    >
      <div className="ruler" />
      <div
        className="cycle-strip"
        title={tip(t('control.cycle'), 'C')}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          capturePointer(e.currentTarget, e.pointerId);
          const b = geo.snap(beatAt(e.clientX), e.altKey);
          setCycleDrag({ anchor: b, beat: b, moved: false });
        }}
        onPointerMove={(e) => cycleDrag && setCycleDrag({ ...cycleDrag, beat: geo.snap(beatAt(e.clientX), e.altKey), moved: true })}
        onPointerUp={(e) => {
          if (!cycleDrag) return;
          setCycleDrag(null);
          const start = Math.min(cycleDrag.anchor, cycleDrag.beat);
          const end = Math.max(cycleDrag.anchor, cycleDrag.beat);
          if (cycleDrag.moved && end > start) {
            setView({ type: 'set', patch: { cycle: { startBeat: start, endBeat: Math.min(end, projection.totalBeats) }, cycleOn: true } });
            return;
          }
          const b = beatAt(e.clientX);
          if (view.cycle && b >= view.cycle.startBeat && b <= view.cycle.endBeat) setView({ type: 'toggle', key: 'cycleOn' });
        }}
      >
        {cycle && cycle.endBeat > cycle.startBeat && (
          <div className={`cycle-area${view.cycleOn || cycleDrag ? ' on' : ''}`} style={{ left: geo.x(cycle.startBeat), width: geo.x(cycle.endBeat - cycle.startBeat) }} />
        )}
      </div>
      {lines.map((b) => {
        const { bar } = barBeatAt(projection.tempo, b);
        if ((bar - 1) % every !== 0) return null;
        return (
          <span key={b} className="bar-number" style={{ left: geo.x(b) }}>
            {bar}
          </span>
        );
      })}
      <div
        className="seek-strip"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          capturePointer(e.currentTarget, e.pointerId);
          setScrubbing(true);
          seekTo(e.clientX);
        }}
        onPointerMove={(e) => scrubbing && seekTo(e.clientX)}
        onPointerUp={() => setScrubbing(false)}
      />
 {menu.element}
      <div className="playhead-handle" style={{ left: geo.x(Math.min(projection.totalBeats, secToBeat(projection.tempo, transport.position))) }} />
    </div>
  );
}
