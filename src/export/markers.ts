/**
 * The markers every exporter writes (Live locators, MIDI markers): one at each
 * Song, with its title, and one at each marked Section item, with its Section
 * Name. Positions are output beats of the Set projection.
 */
import type { SetDoc } from '../domain/set';
import type { SetProjection } from '../domain/setProjection';
import { getSection } from '../domain/song';

export interface ExportMarker {
  beat: number;
  name: string;
}

/** The markers in timeline order. A Song that opens on a marked Section without pre-roll gets one marker for both, "Song - Section". */
export function exportMarkers(set: SetDoc, sp: SetProjection): ExportMarker[] {
  const markers: ExportMarker[] = [];
  for (const span of sp.songs) {
    const song = set.songs[span.songId]?.song;
    if (!song) continue;
    const seen = new Set<string>();
    const sections: ExportMarker[] = [];
    for (const p of sp.placements) {
      if (p.songId !== span.songId || !p.itemId || !p.sectionId || seen.has(p.itemId)) continue;
      seen.add(p.itemId);
      const section = getSection(song, p.sectionId);
      if (section?.type != null) sections.push({ beat: p.outStartBeat, name: section.name });
    }
    const first = sections[0];
    if (first && first.beat === span.startBeat) first.name = `${song.title} - ${first.name}`;
    else markers.push({ beat: span.startBeat, name: song.title });
    markers.push(...sections);
  }
  return markers;
}
