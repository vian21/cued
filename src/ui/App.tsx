/** App shell: Import first, then Cut Mode for the active Song. */
import { useCallback, useEffect, useState } from 'react';
import { getSection } from '../domain/song';
import { ArrangementStrip } from './ArrangementStrip';
import { ImportScreen } from './ImportScreen';
import { SectionInspector } from './SectionInspector';
import { useSampleManifest } from './sampleManifest';
import { getSongAudio } from './songAudio';
import { ProjectProvider, useProject } from './store';
import { TempoPanel } from './TempoPanel';
import { type Selection, Timeline } from './Timeline';
import { Toast } from './Toast';
import { useSourcePlayer } from './useSourcePlayer';

export function App() {
  return (
    <ProjectProvider>
      <Shell />
      <Toast />
    </ProjectProvider>
  );
}

function Shell() {
  const [songId, setSongId] = useState<string | null>(null);
  const { history } = useProject();
  const doc = songId ? history.present.songs[songId] : undefined;
  if (!doc || !songId) return <ImportScreen onImported={setSongId} />;
  return <CutMode songId={songId} onClose={() => setSongId(null)} />;
}

function CutMode({ songId, onClose }: { songId: string; onClose: () => void }) {
  const { history, dispatch } = useProject();
  const doc = history.present.songs[songId]!;
  const { song, arrangement } = doc;
  const audio = getSongAudio(songId);
  const player = useSourcePlayer(audio?.buffer ?? null);
  const manifest = useSampleManifest();
  const [selection, setSelection] = useState<Selection>(null);
  const [pxPerBeat, setPxPerBeat] = useState(10);

  // Drop a selection whose Section no longer exists (after merge or undo).
  const selectedId = selection?.kind === 'section' ? selection.id : selection?.sectionId;
  useEffect(() => {
    if (selectedId && !getSection(song, selectedId)) setSelection(null);
  }, [song, selectedId]);

  const removeSelectedMarker = useCallback(() => {
    if (selection?.kind === 'marker') dispatch({ type: 'cut/remove', songId, sectionId: selection.sectionId });
  }, [dispatch, selection, songId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.code === 'Space') {
        e.preventDefault();
        player.toggle();
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'history/redo' : 'history/undo' });
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'history/redo' });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        removeSelectedMarker();
      } else if (e.key === '=' || e.key === '+') {
        setPxPerBeat((z) => Math.min(80, z * 1.25));
      } else if (e.key === '-') {
        setPxPerBeat((z) => Math.max(2, z / 1.25));
      } else if (e.key === 'Escape') {
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, player, removeSelectedMarker]);

  if (!audio) return <p className="warn">Audio for this Song is missing. Import it again.</p>;

  return (
    <div className="app">
      <header className="topbar">
        <button className="ghost" onClick={onClose} title="Back to import">
          ←
        </button>
        <h1>{song.title}</h1>
        <span className="mode-pill">Cut Mode</span>
        <div className="spacer" />
        <button onClick={player.toggle} className="primary" title="Space">
          {player.playing ? '❚❚ Pause' : '▶ Play'}
        </button>
        <span className="time">{player.position.toFixed(2)} s</span>
        <button disabled={!history.past.length} onClick={() => dispatch({ type: 'history/undo' })} title="⌘Z">
          ↶ Undo
        </button>
        <button disabled={!history.future.length} onClick={() => dispatch({ type: 'history/redo' })} title="⇧⌘Z">
          ↷ Redo
        </button>
        <label className="field zoom">
          <span>Zoom</span>
          <input type="range" min={2} max={80} step={1} value={pxPerBeat} onChange={(e) => setPxPerBeat(Number(e.target.value))} />
        </label>
      </header>

      <TempoPanel song={song} playheadSec={player.position} />

      <p className="hint">
        Click the waveform to cut on a bar · <kbd>Alt</kbd>+click cuts on a beat (pickups) · drag a handle to move it · double-click or{' '}
        <kbd>Delete</kbd> removes it · <kbd>Space</kbd> play · <kbd>⌘Z</kbd> undo
      </p>

      <Timeline
        song={song}
        peaks={audio.peaks}
        pxPerBeat={pxPerBeat}
        playheadSec={player.position}
        selection={selection}
        onSelect={setSelection}
        onSeek={player.seek}
      />

      {selection?.kind === 'section' && (
        <SectionInspector song={song} sectionId={selection.id} guides={manifest?.guides['en'] ?? null} onPlayFrom={player.play} />
      )}
      {selection?.kind === 'marker' && (
        <div className="panel">
          Cut Marker selected. <button onClick={removeSelectedMarker}>Remove (Delete)</button>
        </div>
      )}

      <ArrangementStrip song={song} arrangement={arrangement} />
    </div>
  );
}
