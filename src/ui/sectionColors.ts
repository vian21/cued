/**
 * Section colors from the region palette measured from Logic Pro's main window
 * (shared with the muvolution DAW). Each Section Type gets a fixed color, so a
 * Chorus always looks like a Chorus.
 */
import type { SectionType } from '../domain/sectionTypes';

const PALETTE = {
  gold: '#c9a410',
  lime: '#91b811',
  green: '#21b83a',
  teal: '#0fb57a',
  cyan: '#0fabb5',
  blue: '#1f86d6',
  indigo: '#4b66dc',
  violet: '#8355dc',
  magenta: '#bf4bc4',
  rose: '#d94a7d',
  red: '#d94c3f',
  orange: '#d97b22',
} as const;

const BY_TYPE: Record<SectionType, keyof typeof PALETTE> = {
  intro: 'teal',
  verse: 'blue',
  'pre-chorus': 'indigo',
  chorus: 'red',
  'post-chorus': 'rose',
  refrain: 'magenta',
  bridge: 'orange',
  interlude: 'cyan',
  instrumental: 'green',
  solo: 'lime',
  breakdown: 'violet',
  turnaround: 'cyan',
  vamp: 'gold',
  tag: 'gold',
  acapella: 'magenta',
  rap: 'lime',
  exhortation: 'green',
  'key-change-up': 'orange',
  'key-change-down': 'violet',
  ending: 'indigo',
  outro: 'teal',
};

/** Unmarked Sections are neutral. */
export const UNMARKED_COLOR = '#5d6670';

export function sectionColor(type: SectionType | null): string {
  return type ? PALETTE[BY_TYPE[type]] : UNMARKED_COLOR;
}

/** Black or white text, whichever reads better on `hex`. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.22 ? '#111' : '#fff';
}
