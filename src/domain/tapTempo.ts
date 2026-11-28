/**
 * Tap tempo: the tempo from the times of the last taps (ms), like Logic's and
 * the Quad Cortex's. A pause longer than TAP_RESET_MS starts a new run.
 */
export const TAP_RESET_MS = 2000;
/** Taps averaged: the last few, so the tempo can still follow a change. */
export const TAP_WINDOW = 8;
/** Taps needed before a tempo is set; two intervals keep one stray tap from jumping the tempo. */
export const TAPS_TO_SET = 3;

/** The taps of the current run after a tap at `now`. */
export function addTap(taps: readonly number[], now: number): number[] {
  const last = taps[taps.length - 1];
  const run = last !== undefined && now - last <= TAP_RESET_MS && now > last ? taps : [];
  return [...run, now].slice(-TAP_WINDOW);
}

/** Whole bpm from the average interval of the run, or null with too few taps. */
export function tapBpm(taps: readonly number[]): number | null {
  if (taps.length < TAPS_TO_SET) return null;
  const span = taps[taps.length - 1]! - taps[0]!;
  return span > 0 ? Math.round((60000 * (taps.length - 1)) / span) : null;
}
