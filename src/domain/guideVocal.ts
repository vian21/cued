/**
 * Picks the Guide Vocal sample for a Section: an exact Section Name match
 * first ("Chorus 2"), then the Section Type ("Chorus"). With neither, the cue
 * is silent. There is no text-to-speech.
 */
import { type SectionType, sectionTypeLabel } from './sectionTypes';

export const sampleKey = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export type SampleMatch = { key: string; match: 'name' | 'type' } | null;

export function resolveSectionSample(name: string, type: SectionType | null, available: ReadonlySet<string>): SampleMatch {
  const byName = sampleKey(name);
  if (byName && available.has(byName)) return { key: byName, match: 'name' };
  if (!type) return null;
  const byType = sampleKey(sectionTypeLabel(type));
  if (available.has(byType)) return { key: byType, match: 'type' };
  return null;
}
