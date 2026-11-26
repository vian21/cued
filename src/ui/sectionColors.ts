import type { SectionType } from '../domain/sectionTypes';

const HUES: Record<SectionType, number> = {
  intro: 200,
  verse: 215,
  'pre-chorus': 265,
  chorus: 352,
  'post-chorus': 330,
  refrain: 10,
  bridge: 40,
  interlude: 170,
  instrumental: 160,
  solo: 140,
  breakdown: 290,
  turnaround: 185,
  vamp: 25,
  tag: 55,
  acapella: 310,
  rap: 90,
  exhortation: 120,
  ending: 230,
  outro: 240,
};

export function sectionColor(type: SectionType, alpha = 1): string {
  return `hsl(${HUES[type]} 65% 58% / ${alpha})`;
}
