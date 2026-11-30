// fallow-ignore-file duplicate-export -- sectionTypeLabel here is the English label the Guide Vocal samples are named by; i18n/text.ts has the translated one.
/** Musical categories of Sections. The labels match the Guide Vocal sample names. */
export const SECTION_TYPES = [
  'intro',
  'verse',
  'pre-chorus',
  'chorus',
  'post-chorus',
  'refrain',
  'bridge',
  'interlude',
  'instrumental',
  'solo',
  'breakdown',
  'turnaround',
  'vamp',
  'tag',
  'acapella',
  'rap',
  'exhortation',
  'key-change-up',
  'key-change-down',
  'ending',
  'outro',
] as const;

export type SectionType = (typeof SECTION_TYPES)[number];

const LABELS: Record<SectionType, string> = {
  intro: 'Intro',
  verse: 'Verse',
  'pre-chorus': 'Pre Chorus',
  chorus: 'Chorus',
  'post-chorus': 'Post Chorus',
  refrain: 'Refrain',
  bridge: 'Bridge',
  interlude: 'Interlude',
  instrumental: 'Instrumental',
  solo: 'Solo',
  breakdown: 'Breakdown',
  turnaround: 'Turnaround',
  vamp: 'Vamp',
  tag: 'Tag',
  acapella: 'Acapella',
  rap: 'Rap',
  exhortation: 'Exhortation',
  'key-change-up': 'Key Change Up',
  'key-change-down': 'Key Change Down',
  ending: 'Ending',
  outro: 'Outro',
};

export function sectionTypeLabel(type: SectionType): string {
  return LABELS[type];
}

/** The default name of a Section of `type`; an unmarked Section (null) has none. */
export function defaultSectionName(type: SectionType | null): string {
  return type ? LABELS[type] : '';
}

export function isSectionType(value: string): value is SectionType {
  return (SECTION_TYPES as readonly string[]).includes(value);
}
