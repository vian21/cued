/** Small stroke icons drawn for Cued (16×16 grid). */
import type { ReactNode } from 'react';

const Svg = ({ children, fill = false }: { children: ReactNode; fill?: boolean }) => (
  <svg viewBox="0 0 16 16" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

export const Icon = {
  toStart: () => <Svg fill><path d="M3 3h1.6v10H3zM13 3v10L5.5 8z" /></Svg>,
  rewind: () => <Svg fill><path d="M8 3v10L1.5 8zM14.5 3v10L8 8z" /></Svg>,
  forward: () => <Svg fill><path d="M1.5 3v10L8 8zM8 3v10l6.5-5z" /></Svg>,
  stop: () => <Svg fill><rect x="3.5" y="3.5" width="9" height="9" rx="1" /></Svg>,
  play: () => <Svg fill><path d="M4 2.5v11l9.5-5.5z" /></Svg>,
  cycle: () => <Svg><path d="M3 6.5A4.5 4.5 0 0 1 11.6 5M13 9.5A4.5 4.5 0 0 1 4.4 11" /><path d="M11.8 2.2v3h-3M4.2 13.8v-3h3" /></Svg>,
  metronome: () => <Svg><path d="M5.5 2h5l2.5 12H3z" /><path d="M8 11l3.5-6.5" /></Svg>,
  pointer: () => <Svg fill><path d="M4 2l8 7.2-3.6.4 2 4.2-1.6.8-2-4.3L4 13z" /></Svg>,
  scissors: () => <Svg><circle cx="4" cy="4.5" r="2" /><circle cx="4" cy="11.5" r="2" /><path d="M5.6 5.6L14 12M5.6 10.4L14 4" /></Svg>,
  browser: () => <Svg><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M10 2.5v11" /></Svg>,
  globals: () => <Svg><path d="M2 4h12M2 8h12M2 12h7" /></Svg>,
  undo: () => <Svg><path d="M5 3L2 6l3 3" /><path d="M2 6h7.5a4 4 0 0 1 0 8H7" /></Svg>,
  redo: () => <Svg><path d="M11 3l3 3-3 3" /><path d="M14 6H6.5a4 4 0 0 0 0 8H9" /></Svg>,
  open: () => <Svg><path d="M2 4.5h4l1.5 1.5H14v7H2z" /></Svg>,
  wave: () => <Svg><path d="M1.5 8h1.5M4.5 5v6M7 3v10M9.5 5.5v5M12 6.5v3M14.5 8h0" /></Svg>,
  drone: () => <Svg><path d="M1.5 8c1.5-4 3-4 4.5 0s3 4 4.5 0 3-4 4 0" /></Svg>,
  voice: () => <Svg><rect x="6" y="1.5" width="4" height="8" rx="2" /><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5" /></Svg>,
  speaker: () => <Svg><path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" /><path d="M11 5.5a3.5 3.5 0 0 1 0 5" /></Svg>,
  plus: () => <Svg><path d="M8 3v10M3 8h10" /></Svg>,
  close: () => <Svg><path d="M4 4l8 8M12 4l-8 8" /></Svg>,
  chevron: () => <Svg><path d="M4.5 6l3.5 3.5L11.5 6" /></Svg>,
  disclosure: () => <Svg fill><path d="M5.5 3.5L11 8l-5.5 4.5z" /></Svg>,
  folder: () => <Svg><path d="M2 4.5h4l1.5 1.5H14v7H2z" /></Svg>,
  search: () => <Svg><circle cx="7" cy="7" r="4.25" /><path d="M10.2 10.2L14 14" /></Svg>,
  note: () => <Svg><path d="M6 12.5V3.5l7-1.5v9" /><circle cx="4.5" cy="12.5" r="1.75" /><circle cx="11.5" cy="11" r="1.75" /></Svg>,
  list: () => <Svg><path d="M5.5 4h8.5M5.5 8h8.5M5.5 12h8.5" /><path d="M2.5 4h.5M2.5 8h.5M2.5 12h.5" /></Svg>,
  cue: () => <Svg><path d="M3 2.5h7.5l2.5 3-2.5 3H3z" /><path d="M3 2.5V14" /></Svg>,
};
