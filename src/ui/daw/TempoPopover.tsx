/**
 * Tempo and grid setup for one Song: its opening BPM (with tap tempo) and where
 * bar 1 falls in the recording. Opened from the LCD tempo, the Tempo track, or
 * a Song's menu. Import sets both from analysis (src/analysis).
 */
import { useEffect, useRef, useState } from 'react';
import { MAX_BPM, MIN_BPM } from '../../domain/tempo';
import { commands } from './commands';
import { Popover } from './Popover';
import { useWorkspace } from './workspace';

export function TempoPopover({ songId, anchor, onClose }: { songId: string; anchor: DOMRect; onClose: () => void }) {
  const ws = useWorkspace();
  const { dispatch } = ws;
  const song = ws.set.songs[songId]!.song;
  const first = song.tempo.segments[0]!;
  const [bpm, setBpm] = useState(String(first.bpm));
  const [origin, setOrigin] = useState(song.tempo.originSec.toFixed(3));
  const taps = useRef<number[]>([]);

  useEffect(() => setBpm(String(first.bpm)), [first.bpm]);
  useEffect(() => setOrigin(song.tempo.originSec.toFixed(3)), [song.tempo.originSec]);

  const commitBpm = (value: number) => {
    if (!Number.isFinite(value) || value < MIN_BPM || value > MAX_BPM || value === first.bpm) return setBpm(String(first.bpm));
    dispatch({ type: 'song/setTempo', songId: song.id, tempo: { ...song.tempo, segments: [{ ...first, bpm: value }, ...song.tempo.segments.slice(1)] } });
  };
  const commitOrigin = (sec: number) => {
    const value = Math.max(0, Math.round(sec * 1000) / 1000);
    if (!Number.isFinite(value) || value === song.tempo.originSec) return setOrigin(song.tempo.originSec.toFixed(3));
    dispatch({ type: 'song/setTempo', songId: song.id, tempo: { ...song.tempo, originSec: value } });
  };
  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now].slice(-6);
    if (taps.current.length >= 3) {
      const intervals = taps.current.slice(1).map((t, i) => t - taps.current[i]!);
      const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const tapped = Math.round((60000 / avg) * 10) / 10;
      setBpm(tapped.toString());
      if (taps.current.length >= 4) commitBpm(tapped);
    }
  };
  // The audio heard at the playhead, as a time in this Song's recording.
  const heard = commands(ws).playheadSourceSec();
  const playheadSourceSec = heard?.songId === songId ? heard.sec : null;

  const field = (value: string, set: (v: string) => void, commit: (n: number) => void, step: number) => (
    <input
      className="field-input"
      type="number"
      step={step}
      value={value}
      onChange={(e) => set(e.target.value)}
      onBlur={() => commit(Number(value))}
      onKeyDown={(e) => e.key === 'Enter' && commit(Number(value))}
    />
  );

  return (
    <Popover anchor={anchor} onClose={onClose} label="Tempo and grid">
      <h3>Tempo &amp; Grid · {song.title}</h3>
      <div className="row">
        <span>Tempo (bpm)</span>
        <span style={{ display: 'flex', gap: 6 }}>
          {field(bpm, setBpm, commitBpm, 0.1)}
          <button className="btn" onClick={tap} title="Tap tempo">Tap</button>
        </span>
      </div>
      <div className="row">
        <span>Bar 1 at (s)</span>
        {field(origin, setOrigin, commitOrigin, 0.001)}
      </div>
      <div className="row">
        <span>Nudge bar 1</span>
        <span className="group">
          <button className="btn" onClick={() => commitOrigin(song.tempo.originSec - 0.01)}>−10 ms</button>
          <button className="btn" onClick={() => commitOrigin(song.tempo.originSec + 0.01)}>+10 ms</button>
        </span>
      </div>
      <button className="btn" disabled={playheadSourceSec === null} onClick={() => playheadSourceSec !== null && commitOrigin(playheadSourceSec)}>
        Set Bar 1 to Playhead
      </button>
    </Popover>
  );
}
