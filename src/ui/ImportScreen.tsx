/** Import: drop or choose an audio file, or try the synthetic demo Song. */
import { useState } from 'react';
import { decodeAudioFile } from '../audio/context';
import { DEMO, renderDemoSong } from '../audio/demoSong';
import { constantTempo } from '../domain/tempo';
import { registerSongAudio } from './songAudio';
import { newId, useProject } from './store';

export function ImportScreen({ onImported }: { onImported: (songId: string) => void }) {
  const { dispatch } = useProject();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const importBuffer = async (title: string, load: () => Promise<AudioBuffer>, tempo = constantTempo(120)) => {
    setBusy(true);
    setError(null);
    try {
      const buffer = await load();
      const songId = newId();
      registerSongAudio(songId, buffer);
      dispatch({ type: 'song/create', songId, title, durationSec: buffer.duration, tempo, idSeed: newId() });
      onImported(songId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    void importBuffer(file.name.replace(/\.[^.]+$/, ''), () => decodeAudioFile(file));
  };

  return (
    <div
      className={`import${dragOver ? ' drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        importFile(e.dataTransfer.files[0]);
      }}
    >
      <h1>Cued</h1>
      <p className="muted">Drop a Song's audio file here (WAV, MP3, M4A). It never leaves your computer.</p>
      <div className="import-actions">
        <label className="button primary">
          Choose audio file…
          <input type="file" accept="audio/*,.wav,.mp3,.m4a,.aac" hidden onChange={(e) => importFile(e.target.files?.[0])} />
        </label>
        <button
          onClick={() =>
            void importBuffer(DEMO.title, renderDemoSong, constantTempo(DEMO.bpm, DEMO.beatsPerBar, DEMO.originSec))
          }
        >
          Try the demo Song
        </button>
      </div>
      {busy && <p>Decoding…</p>}
      {error && <p className="warn">{error}</p>}
      <p className="muted small">Next comes BPM/key detection. For now, set BPM and bar 1 by hand after import.</p>
    </div>
  );
}

