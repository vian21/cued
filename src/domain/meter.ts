/**
 * Meters as metric trees: how a bar is built (7 as 2+2+3, a triplet as 3:2)
 * and which of its pulses the click accents, like the Quad Cortex metronome.
 *
 * A meter is written in the metr shorthand (metr.ts):
 * - a number is a group of that many beats: `3+2`
 * - `+` joins groups, `*` repeats: `4*2` is 4+4, `3*2+2` is 3+3+2
 * - `[ ]` nests: `[3+2]*2` is 3+2+3+2
 * - `:` makes a tuplet: `3:2` is 3 pulses in the time of 2 beats, so `3:2+2`
 *   is a bar of 4 beats with 5 pulses.
 *
 * The bar's beats are the tree's width; its pulses are the tree's leaves, and
 * the click plays every pulse.
 */
import { MetricTree, createTreeFromMts } from './metr';

/** How the click plays a pulse: the accent sample, the beat sample, or nothing. */
export type Accent = 'strong' | 'normal' | 'off';

export const MAX_BEATS = 16;
export const MAX_PULSES = 32;

export interface ParsedMeter {
  /** Beats in the bar: the tree's width. */
  beats: number;
  /** Where each pulse sits, in beats from the start of the bar. */
  pulses: number[];
  /** The pulses that start a group (the first leaf under its parent). */
  groupStarts: number[];
}

/** Parses a meter like `7`, `2+2+3`, `[3+2]*2`, or `3:2+2`. */
export function parseMeter(text: string): ParsedMeter | null {
  let tree: MetricTree;
  try {
    tree = createTreeFromMts(text);
  } catch {
    return null;
  }
  if (tree.isLeaf()) return null;
  const beats = tree.getTrueWidth();
  // Rounded, so whole beats stay whole (0.9999999999999999 is 1).
  const pulses = tree.getLeafNodeCyclePortionValues().map((p) => Math.round(p * beats * 1e9) / 1e9);
  if (beats < 1 || beats > MAX_BEATS || pulses.length > MAX_PULSES) return null;
  return { beats, pulses, groupStarts: groupStartsOf(tree) };
}

function groupStartsOf(root: MetricTree): number[] {
  const starts: number[] = [];
  let leaf = 0;
  const walk = (node: MetricTree) =>
    node.children.forEach((child, i) => {
      if (child.isLeaf()) {
        if (i === 0) starts.push(leaf);
        leaf++;
      } else walk(child);
    });
  walk(root);
  return starts;
}

/** A plain meter (one group of whole beats) needs no stored grouping. */
const isPlain = (text: string) => /^\s*\d+\s*$/.test(text);

/** The meter fields a Tempo Map segment may carry. */
export interface MeterFields {
  beatsPerBar: number;
  /** The meter in metr shorthand, when it is more than a plain number of beats. */
  grouping?: string;
  /** The click's accent on each pulse; the grouping's default when not set. */
  accents?: readonly Accent[];
  /**
   * Only in a projection: a partial bar (a pickup, or the pre-roll before one)
   * starts this many beats into a bar of its meter.
   */
  phase?: number;
}

/** The meter of a segment, parsed; a plain bar of its beats when it has no (valid) grouping. */
export function meterOf(meter: Pick<MeterFields, 'beatsPerBar' | 'grouping'>): ParsedMeter {
  const parsed = meter.grouping ? parseMeter(meter.grouping) : null;
  if (parsed) return parsed;
  return { beats: meter.beatsPerBar, pulses: Array.from({ length: meter.beatsPerBar }, (_, i) => i), groupStarts: [0] };
}

/** The first pulse of every group is accented; the rest are plain. */
export function defaultAccents(meter: ParsedMeter): Accent[] {
  const starts = new Set(meter.groupStarts);
  return meter.pulses.map((_, i) => (starts.has(i) ? 'strong' : 'normal'));
}

/** The accent of every pulse of a bar of this meter. */
export function accentsOf(meter: MeterFields): readonly Accent[] {
  const parsed = meterOf(meter);
  return meter.accents?.length === parsed.pulses.length ? meter.accents : defaultAccents(parsed);
}

/** The pulses heard in one bar of a segment, in beats from its bar line, with their accents. */
export function barPulses(meter: MeterFields): { at: number; accent: Accent }[] {
  const accents = accentsOf(meter);
  const phase = meter.phase ?? 0;
  return meterOf(meter).pulses.flatMap((p, i) => {
    const at = p - phase;
    return at > -EPS && at < meter.beatsPerBar - EPS ? [{ at: Math.max(0, at), accent: accents[i]! }] : [];
  });
}

const EPS = 1e-9;

/** The meter as the shorthand to edit: the grouping, or the plain number of beats. */
export const meterShorthand = (meter: Pick<MeterFields, 'beatsPerBar' | 'grouping'>): string =>
  meter.grouping && parseMeter(meter.grouping) ? meter.grouping : String(meter.beatsPerBar);

/**
 * The fields worth storing for a meter typed as shorthand: its beats, the
 * grouping unless it is a plain number, and accents that differ from the
 * default. Null when the shorthand does not parse.
 */
export function meterFields(shorthand: string, accents?: readonly Accent[]): Pick<MeterFields, 'beatsPerBar' | 'grouping' | 'accents'> | null {
  const parsed = parseMeter(shorthand);
  if (!parsed) return null;
  const grouping = isPlain(shorthand) ? undefined : shorthand.trim();
  const a = accents && accents.length === parsed.pulses.length && !sameAccents(accents, defaultAccents(parsed)) ? [...accents] : undefined;
  return { beatsPerBar: parsed.beats, ...(grouping ? { grouping } : {}), ...(a ? { accents: a } : {}) };
}

/** Same beats, grouping, accents, and phase. */
export const sameMeter = (a: MeterFields, b: MeterFields): boolean =>
  a.beatsPerBar === b.beatsPerBar &&
  a.grouping === b.grouping &&
  (a.phase ?? 0) === (b.phase ?? 0) &&
  (a.accents && b.accents ? sameAccents(a.accents, b.accents) : !a.accents && !b.accents);

export const sameAccents = (a: readonly Accent[], b: readonly Accent[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Accents as compact text, one character per pulse: `x` strong, `.` normal, `-` off. */
export const ACCENT_CHARS: Record<Accent, string> = { strong: 'x', normal: '.', off: '-' };
export const accentsText = (accents: readonly Accent[]): string => accents.map((a) => ACCENT_CHARS[a]).join('');
export const parseAccents = (text: string): Accent[] => [...text].map((c): Accent => (c === 'x' ? 'strong' : c === '-' ? 'off' : 'normal'));
/** Clicking a pulse cycles plain → accented → silent. */
export const nextAccent = (a: Accent): Accent => (a === 'normal' ? 'strong' : a === 'strong' ? 'off' : 'normal');
