/**
 * Insert Audio File: each recording becomes a new Song in the Set. The file is
 * kept in local storage so the Set reopens with it, and decoded once for
 * playback and waveforms. Its tempo, bar 1, meter, and key are detected on the
 * way in; a recording without a steady beat starts at 120 bpm with bar 1 at 0 s.
 */
import { analyzeChannels } from '../analysis';
import { channelsOf, decodeAudioFile } from '../audio/context';
import { DEMO, renderDemoSong } from '../audio/demoSong';
import type { HistoryAction } from '../domain/history';
import { type Action, idFactory, reduce } from '../domain/project';
import { isSectionType } from '../domain/sectionTypes';
import { type SetDoc, createSet } from '../domain/set';
import { constantTempo } from '../domain/tempo';
import { putAudio } from '../storage/db';
import { addAudio } from './audioLibrary';
import { newId } from './store';

export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.aac,.aif,.aiff,.flac';

export function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|aiff?|flac)$/i.test(file.name);
}

/** Decodes and stores the files, then inserts them as Songs from `index` on, in the order given, on `trackId` (the first Audio Track by default). */
export async function insertRecordings(files: readonly File[], setId: string, index: number, dispatch: (a: HistoryAction) => void, trackId?: string): Promise<string[]> {
  const songIds: string[] = [];
  for (const [i, file] of files.entries()) {
    const buffer = await decodeAudioFile(file);
    const songId = newId();
    const [analysis] = await Promise.all([analyzeChannels(channelsOf(buffer), buffer.sampleRate), putAudio(setId, songId, file)]);
    addAudio(songId, buffer);
    dispatch({
      type: 'song/insert',
      songId,
      title: file.name.replace(/\.[^.]+$/, ''),
      durationSec: buffer.duration,
      tempo: analysis ? constantTempo(analysis.detected.bpm, analysis.detected.beatsPerBar, analysis.originSec) : constantTempo(120),
      source: { kind: 'file', fileName: file.name },
      key: analysis?.detected.key ?? null,
      detected: analysis?.detected,
      trackId,
      index: index + i,
      idSeed: newId(),
    });
    songIds.push(songId);
  }
  return songIds;
}

/** A Set with two synthetic demo Songs, already cut into their Sections, with a Gap between them. */
export async function createDemoSet(): Promise<SetDoc> {
  const ids = idFactory(newId());
  let set = createSet(newId(), 'Demo Set', ids);
  const apply = (action: Action) => {
    set = reduce(set, action).state;
  };
  const totalBars = DEMO.sections.reduce((n, [, bars]) => n + bars, 0);

  const addSong = async (title: string, key: string) => {
    const songId = newId();
    addAudio(songId, await renderDemoSong());
    apply({
      type: 'song/insert',
      songId,
      title,
      durationSec: totalBars * DEMO.beatsPerBar * (60 / DEMO.bpm) + DEMO.originSec + 1,
      tempo: constantTempo(DEMO.bpm, DEMO.beatsPerBar, DEMO.originSec),
      source: { kind: 'demo' },
      idSeed: ids(),
    });
    // The recording has half a second of silence before bar 1 and a short tail.
    apply({ type: 'song/trim', songId, edge: 'start', beat: 0, idSeed: ids() });
    apply({ type: 'song/trim', songId, edge: 'end', beat: totalBars * DEMO.beatsPerBar, idSeed: ids() });
    let beat = 0;
    for (const [i, [name, bars]] of DEMO.sections.entries()) {
      if (i > 0) apply({ type: 'cut/add', songId, beat, idSeed: ids() });
      const section = set.songs[songId]!.song.sections[i]!;
      const type = name.toLowerCase();
      if (isSectionType(type)) apply({ type: 'section/setType', songId, sectionId: section.id, sectionType: type });
      beat += bars * DEMO.beatsPerBar;
    }
    apply({ type: 'song/setKey', songId, key });
    return songId;
  };

  await addSong('Demo Song', 'A');
  const second = await addSong('Demo Song 2', 'D');
  // A shorter arrangement for the second Song: Intro, Verse, Chorus, Bridge, Chorus ×2, Outro.
  const items = set.songs[second]!.arrangement.items;
  apply({ type: 'item/remove', songId: second, itemId: items[3]!.id });
  apply({ type: 'item/remove', songId: second, itemId: items[4]!.id });
  apply({ type: 'item/update', songId: second, itemId: items[6]!.id, patch: { repeats: 2 } });
  apply({ type: 'song/setGap', songId: second, gap: { unit: 'bars', value: 2 } });
  return set;
}
