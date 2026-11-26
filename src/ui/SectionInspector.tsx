/** Edit the selected Section: name and type. Also shows which Guide Vocal sample it will use. */
import { useEffect, useState } from 'react';
import { resolveSectionSample } from '../domain/guideVocal';
import { SECTION_TYPES, isSectionType, sectionTypeLabel } from '../domain/sectionTypes';
import { type Song, sectionEndBeat, sectionIndex } from '../domain/song';
import { barBeatAt, beatToSec } from '../domain/tempo';
import { formatLength } from './format';
import type { GuideLanguage } from './sampleManifest';
import { useProject } from './store';

interface Props {
  song: Song;
  sectionId: string;
  guides: GuideLanguage | null;
  onPlayFrom: (sec: number) => void;
}

export function SectionInspector({ song, sectionId, guides, onPlayFrom }: Props) {
  const { dispatch } = useProject();
  const index = sectionIndex(song, sectionId);
  const section = song.sections[index];
  const [name, setName] = useState(section?.name ?? '');
  useEffect(() => setName(section?.name ?? ''), [section?.name]);
  if (!section) return null;

  const end = sectionEndBeat(song, index);
  const start = barBeatAt(song.tempo, section.startBeat);
  const commitName = () => {
    if (name !== section.name) dispatch({ type: 'section/rename', songId: song.id, sectionId, name });
  };
  const sample = guides ? resolveSectionSample(section.name, section.type, new Set(Object.keys(guides.sections))) : null;

  return (
    <div className="panel inspector">
      <label className="field">
        <span>Name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <label className="field">
        <span>Type</span>
        <select
          value={section.type}
          onChange={(e) => isSectionType(e.target.value) && dispatch({ type: 'section/setType', songId: song.id, sectionId, sectionType: e.target.value })}
        >
          {SECTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {sectionTypeLabel(t)}
            </option>
          ))}
        </select>
      </label>
      <div className="facts">
        <span>
          Bar {start.bar}
          {start.beat > 1 ? ` beat ${start.beat}` : ''}
        </span>
        <span>{formatLength(end - section.startBeat, song.tempo.segments[0]!.beatsPerBar)}</span>
        <span className={sample ? (sample.match === 'name' ? 'ok' : '') : 'warn'} title="Guide Vocal sample">
          🗣 {guides ? (sample ? `"${sample.key}"${sample.match === 'type' ? ' (by type)' : ''}` : 'silent: no sample for this name') : 'samples loading…'}
        </span>
      </div>
      <button onClick={() => onPlayFrom(beatToSec(song.tempo, section.startBeat))}>▶ Play from start of Section</button>
    </div>
  );
}

