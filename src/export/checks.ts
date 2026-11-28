/**
 * Pre-export checks (plan.md, Export): problems that make an export sound
 * different from what the user arranged. They are warnings; the user can
 * export anyway. Pure, so the stem export sheet and tests share them.
 *
 * - A Song with no marked Section has no Count-Ins or Section locators.
 * - A Count-In is silent on a Guide Vocal Track whose language has no sample
 *   for the Section (by name, then by type), the same choice as the plan.
 * - A recording that is not loaded exports as silence.
 */
import { resolveSectionSample } from '../domain/guideVocal';
import type { SetDoc } from '../domain/set';
import type { SetProjection } from '../domain/setProjection';
import { getSection, isMarked } from '../domain/song';

/** The part of the sample library the checks read: each language's Section name samples. */
export interface GuideSamples {
  guides: Record<string, { label?: string; sections: Record<string, string> }>;
}

export type ExportProblem =
  | { kind: 'missingRecording'; songId: string; song: string }
  | { kind: 'noSections'; songId: string; song: string }
  /** `language` is the language's name as the library labels it ("Français"), as in the Guide Track's menu. */
  | { kind: 'silentCountIn'; songId: string; song: string; sectionId: string; section: string; language: string };

/**
 * Problems in Set order, Song by Song. `hasRecording` says whether a recording
 * is loaded. With no `library` (not loaded yet), Guide Vocal samples are not checked.
 */
export function exportProblems(set: SetDoc, sp: SetProjection, library: GuideSamples | null, hasRecording: (audioId: string) => boolean): ExportProblem[] {
  // Like the plan, a language missing from the library falls back to English.
  const languages = [...new Set(set.tracks.flatMap((t) => (t.kind === 'guide' ? [t.language] : [])))].map((code) => ({
    language: library?.guides[code]?.label ?? languageName(code),
    available: new Set(Object.keys((library?.guides[code] ?? library?.guides['en'])?.sections ?? {})),
  }));

  const problems: ExportProblem[] = [];
  for (const { songId } of set.order) {
    const doc = set.songs[songId];
    if (!doc) continue;
    const { song } = doc;
    const title = song.title;
    if (song.audioId && !hasRecording(song.audioId)) problems.push({ kind: 'missingRecording', songId, song: title });
    if (!song.sections.some(isMarked)) {
      problems.push({ kind: 'noSections', songId, song: title });
      continue;
    }
    if (!library) continue;
    const seen = new Set<string>();
    for (const c of sp.countIns) {
      if (c.songId !== songId) continue;
      const section = getSection(song, c.sectionId);
      if (!section?.type) continue;
      for (const { language, available } of languages) {
        const key = `${section.id}\n${language}`;
        if (seen.has(key) || resolveSectionSample(section.name, section.type, available)) continue;
        seen.add(key);
        problems.push({ kind: 'silentCountIn', songId, song: title, sectionId: section.id, section: section.name, language });
      }
    }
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
    case 'silentCountIn':
      return `${p.song} · ${p.section} · No ${p.language} Sample`;
  }
}

/** A language code in English: "fr" → "French". */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}
