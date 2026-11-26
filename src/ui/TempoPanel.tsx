/**
 * Manual tempo setup: BPM, beats per bar, and where bar 1 starts in the audio.
 * Automatic detection and tempo changes come in iteration 4.
 */
import type { Song } from '../domain/song';
import type { TempoMap } from '../domain/tempo';
import { NumberField } from './NumberField';
import { useProject } from './store';

interface Props {
  song: Song;
  playheadSec: number;
}

export function TempoPanel({ song, playheadSec }: Props) {
  const { dispatch } = useProject();
  const first = song.tempo.segments[0]!;
  const setTempo = (tempo: TempoMap) => dispatch({ type: 'song/setTempo', songId: song.id, tempo });
  const setFirst = (patch: Partial<typeof first>) =>
    setTempo({ ...song.tempo, segments: [{ ...first, ...patch }, ...song.tempo.segments.slice(1)] });
  const setOrigin = (sec: number) => setTempo({ ...song.tempo, originSec: Math.max(0, Math.round(sec * 1000) / 1000) });

  return (
    <div className="panel tempo-panel">
      <NumberField label="BPM" value={first.bpm} min={30} max={300} step={0.01} onCommit={(bpm) => setFirst({ bpm })} />
      <label className="field">
        <span>Meter</span>
        <select value={first.beatsPerBar} onChange={(e) => setFirst({ beatsPerBar: Number(e.target.value) })}>
          {[2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {n}/4
            </option>
          ))}
        </select>
      </label>
      <NumberField label="Bar 1 at (s)" value={song.tempo.originSec} min={0} step={0.001} onCommit={setOrigin} />
      <div className="nudge">
        <button title="Move bar 1 10 ms earlier" onClick={() => setOrigin(song.tempo.originSec - 0.01)}>
          −10ms
        </button>
        <button title="Move bar 1 10 ms later" onClick={() => setOrigin(song.tempo.originSec + 0.01)}>
          +10ms
        </button>
        <button title="Put bar 1 at the playhead" onClick={() => setOrigin(playheadSec)}>
          Bar 1 = playhead
        </button>
      </div>
    </div>
  );
}
