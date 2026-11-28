/**
 * Pre-export checks (plan.md, Export): problems that make an export sound
 * different from what the user arranged. They are warnings; the user can
 * export anyway. Pure, so the stem export sheet and tests share them.
 *
 * - A Song with no marked Section has no Count-Ins or Section locators.
 * - A recording that is not loaded exports as silence.
 */
import type { SetDoc } from '../domain/set';
import { isMarked } from '../domain/song';

export type ExportProblem =
  | { kind: 'missingRecording'; songId: string; song: string }
  | { kind: 'noSections'; songId: string; song: string };

/** Problems in Set order, Song by Song. `hasRecording` says whether a recording is loaded. */
export function exportProblems(set: SetDoc, hasRecording: (audioId: string) => boolean): ExportProblem[] {
  const problems: ExportProblem[] = [];
  for (const { songId } of set.order) {
    const song = set.songs[songId]?.song;
    if (!song) continue;
    if (song.audioId && !hasRecording(song.audioId)) problems.push({ kind: 'missingRecording', songId, song: song.title });
    if (!song.sections.some(isMarked)) problems.push({ kind: 'noSections', songId, song: song.title });
  }
  return problems;
}

/** A problem as a short value for the sheet: "Song 2 · No Sections". */
export function problemLabel(p: ExportProblem): string {
  switch (p.kind) {
    case 'missingRecording':
      return `${p.song} · Missing Recording`;
    case 'noSections':
      return `${p.song} · No Sections`;
  }
}
