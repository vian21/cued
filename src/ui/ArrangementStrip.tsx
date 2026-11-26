/**
 * Read-only Arrangement preview for iteration 1. It shows how the Arrangement
 * follows cut edits automatically. Editing (order, repeats, extensions) comes in iteration 2.
 */
import type { Arrangement } from '../domain/arrangement';
import { projectArrangement } from '../domain/projection';
import { type Song, getSection, sectionRange } from '../domain/song';
import { beatToSec } from '../domain/tempo';
import { formatLength, formatTime } from './format';
import { sectionColor } from './sectionColors';

export function ArrangementStrip({ song, arrangement }: { song: Song; arrangement: Arrangement }) {
  const projection = projectArrangement(song, arrangement);
  const totalSec = beatToSec(projection.tempo, projection.totalBeats);
  const beatsPerBar = song.tempo.segments[0]!.beatsPerBar;

  return (
    <div className="arrangement">
      <div className="arrangement-head">
        <h2>Arrangement</h2>
        <span className="muted">
          {arrangement.items.length} items · {formatTime(totalSec)} with Count-In pre-roll · follows your cuts automatically (editing comes next iteration)
        </span>
      </div>
      <div className="blocks">
        {arrangement.items.map((item) => {
          const section = getSection(song, item.sectionId);
          const range = sectionRange(song, item.sectionId);
          if (!section || !range) return null;
          const beats = range.endBeat - range.startBeat;
          return (
            <div key={item.id} className="block" style={{ background: sectionColor(section.type, 0.8), flexGrow: beats * item.repeats }}>
              <strong>{section.name}</strong>
              <span>
                {formatLength(beats, beatsPerBar)}{item.repeats > 1 ? ` ×${item.repeats}` : ''}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

