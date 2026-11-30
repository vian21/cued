import { describe, expect, it } from 'vitest';
import manifest from '../../public/samples/manifest.json';
import { resolveSectionSample, sampleKey } from './guideVocal';
import { SECTION_TYPES, sectionTypeLabel } from './sectionTypes';

describe('guide vocal sample matching', () => {
  const available = new Set(['chorus', 'chorus-2', 'pre-chorus', 'verse']);

  it('prefers the exact Section Name, then the Section Type', () => {
    expect(resolveSectionSample('Chorus 2', 'chorus', available)).toEqual({ key: 'chorus-2', match: 'name' });
    expect(resolveSectionSample('Chorus 7', 'chorus', available)).toEqual({ key: 'chorus', match: 'type' });
    expect(resolveSectionSample('Pre-Chorus', 'pre-chorus', available)).toEqual({ key: 'pre-chorus', match: 'name' });
  });

  it('is silent when nothing matches', () => {
    expect(resolveSectionSample('Spontaneous', 'vamp', available)).toBeNull();
  });

  it('normalizes names the same way the sample importer does', () => {
    expect(sampleKey('  Pre Chorus 2 ')).toBe('pre-chorus-2');
  });

  it('has an English sample for every Section Type in the shipped pack, Key Change Up and Down included', () => {
    const english = new Set(Object.keys(manifest.guides.en.sections));
    const missing = SECTION_TYPES.filter((type) => !resolveSectionSample(sectionTypeLabel(type), type, english));
    expect(missing).toEqual([]);
  });
});
