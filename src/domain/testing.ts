/** Builders shared by the domain tests. */
import type { SectionType } from './sectionTypes';
import { type Song, addCut, createSong, setSectionType } from './song';
import { type TempoMap, beatToSec, constantTempo } from './tempo';

/**
 * A Song at 120 bpm in 4/4 (2 s per bar) with Sections of the given bar
 * lengths and types. Section ids are s0, s1, ...
 */
export function songWithSections(spec: Array<[SectionType, number]>, tempo: TempoMap = constantTempo(120)): Song {
  const totalBars = spec.reduce((n, [, bars]) => n + bars, 0);
  let song = createSong({ id: 'song', title: 'Test', durationSec: beatToSec(tempo, totalBars * 4), tempo, firstSectionId: 's0' });
  let beat = 0;
  spec.forEach(([, bars], i) => {
    beat += bars * 4;
    if (i < spec.length - 1) song = addCut(song, beat, `s${i + 1}`)!.song;
  });
  spec.forEach(([type], i) => {
    song = setSectionType(song, `s${i}`, type);
  });
  return song;
}
