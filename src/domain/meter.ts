/**
 * Time signatures, typed either the Dorico way or in the metr shorthand
 * (metr.ts), never a mix of the two:
 * - Dorico: `7/8`, `4/4`, or an additive top such as `2+2+3/8`
 * - metr: `3+2` (5/8), with `*` to repeat (`3*2+2`), `[ ]` to nest
 *   (`[3+2]*2`), and `:` for tuplets (`3:2+2` puts 3 pulses in the time of 2,
 *   then 2); metr works out the signature from the tree
 *
 * The tree's leaves are the bar's pulses, spread over the bar as metr spreads
 * them, and the click plays every pulse with its own accent, like the Quad
 * Cortex metronome.
 */
import { MetricTree, createTreeFromMts } from './metr';

/** How the click plays a pulse: the accent sample, the beat sample, or nothing. */
export type Accent = 'strong' | 'normal' | 'off';

export const BEAT_UNITS = [1, 2, 4, 8, 16, 32] as const;
export const MAX_BEATS = 32;
export const MAX_PULSES = 32;

/** The meter fields a Tempo Map segment may carry. */
export interface MeterFields {
  beatsPerBar: number;
  /** The note value of one beat (4 when not set); the tempo counts these. */
  beatUnit?: number;
  /** The bar in metr shorthand, when it is more than a plain number of beats. */
  grouping?: string;
  /** The click's accent on each pulse; the grouping's default when not set. */
  accents?: readonly Accent[];
  /**
   * Only in a projection: a partial bar (a pickup, or the pre-roll before one)
   * plays beats `from` to `from + beatsPerBar` of a bar of `of` beats.
   */
  part?: { of: number; from: number };
}

export interface ParsedSignature {
  beatsPerBar: number;
  beatUnit: number;
  /** The metr shorthand of the bar, unless it is a plain number of beats. */
  grouping?: string;
  /** Where each pulse sits, in beats from the bar line. */
  pulses: number[];
  /** The pulses that start a group (the first leaf under its parent). */
  groupStarts: number[];
}

/** A Dorico time signature: a number, or numbers joined by `+`, over a number. */
const DORICO = /^\s*(\d+(?:\s*\+\s*\d+)*)\s*\/\s*(\d+)\s*$/;

/** Parses a time signature, Dorico (`7/8`, `2+2+3/8`) or metr (`3+2`, `3:2+2`). */
export function parseSignature(text: string): ParsedSignature | null {
  const dorico = DORICO.exec(text);
  if (!dorico && text.includes('/')) return null;
  const top = dorico ? dorico[1]! : text;
  const tree = treeOf(top);
  if (!tree) return null;
  let beatsPerBar: number;
  let beatUnit: number;
  if (dorico) {
    beatsPerBar = tree.getTrueWidth();
    beatUnit = Number(dorico[2]);
  } else {
    [beatsPerBar, beatUnit] = tree.getTimeSignature().split('/').map(Number) as [number, number];
  }
  if (!Number.isInteger(beatsPerBar) || beatsPerBar < 1 || beatsPerBar > MAX_BEATS) return null;
  if (!(BEAT_UNITS as readonly number[]).includes(beatUnit)) return null;
  const pulses = pulsesOf(tree, beatsPerBar);
  if (pulses.length > MAX_PULSES) return null;
  const plain = /^\s*\d+\s*$/.test(top) && Number(top) === beatsPerBar;
  return { beatsPerBar, beatUnit, ...(plain ? {} : { grouping: top.trim() }), pulses, groupStarts: groupStartsOf(tree) };
}

function treeOf(shorthand: string): MetricTree | null {
  try {
    const tree = createTreeFromMts(shorthand);
    return tree.isLeaf() ? null : tree;
  } catch {
    return null;
  }
}

/** The leaves spread over a bar of `beats`; rounded, so whole beats stay whole. */
const pulsesOf = (tree: MetricTree, beats: number) => tree.getLeafNodeCyclePortionValues().map((p) => Math.round(p * beats * 1e9) / 1e9);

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

/** The pulses and groups of a whole bar of this meter; one group of whole beats without a grouping. */
export function meterOf(meter: Pick<MeterFields, 'beatsPerBar' | 'grouping' | 'part'>): { pulses: number[]; groupStarts: number[] } {
  const beats = meter.part?.of ?? meter.beatsPerBar;
  const tree = treeOf(meter.grouping ?? String(beats)) ?? treeOf(String(beats))!;
  return { pulses: pulsesOf(tree, beats), groupStarts: groupStartsOf(tree) };
}

/** The first pulse of every group is accented; the rest are plain. */
export function defaultAccents(meter: Pick<ParsedSignature, 'pulses' | 'groupStarts'>): Accent[] {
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
  const from = meter.part?.from ?? 0;
  return meterOf(meter).pulses.flatMap((p, i) => {
    const at = p - from;
    return at > -EPS && at < meter.beatsPerBar - EPS ? [{ at: Math.max(0, at), accent: accents[i]! }] : [];
  });
}

const EPS = 1e-9;

/** A meter as text, e.g. "7/8". */
export const meterText = (meter: Pick<MeterFields, 'beatsPerBar' | 'beatUnit'>): string => `${meter.beatsPerBar}/${meter.beatUnit ?? 4}`;

/**
 * The time signature to edit: Dorico (`7/8`, `2+2+3/8`) when it can say it,
 * else the metr shorthand (`3:2+2`, `4` is 1/4 in metr).
 */
export function signatureText(meter: Pick<MeterFields, 'beatsPerBar' | 'beatUnit' | 'grouping'>): string {
  const sig = meterText(meter);
  if (!meter.grouping) return sig;
  const explicit = `${meter.grouping}/${meter.beatUnit ?? 4}`;
  const same = (p: ParsedSignature | null) => p !== null && meterText(p) === sig;
  return same(parseSignature(explicit)) ? explicit : same(parseSignature(meter.grouping)) ? meter.grouping : sig;
}

/**
 * The fields worth storing for a typed time signature: beats, a beat unit
 * other than 4, a grouping that is more than a plain number of beats, and
 * accents that differ from the default. Null when it does not parse.
 */
export function meterFields(text: string, accents?: readonly Accent[]): Pick<MeterFields, 'beatsPerBar' | 'beatUnit' | 'grouping' | 'accents'> | null {
  const sig = parseSignature(text);
  if (!sig) return null;
  const a = accents && accents.length === sig.pulses.length && !sameAccents(accents, defaultAccents(sig)) ? [...accents] : undefined;
  return {
    beatsPerBar: sig.beatsPerBar,
    ...(sig.beatUnit !== 4 ? { beatUnit: sig.beatUnit } : {}),
    ...(sig.grouping ? { grouping: sig.grouping } : {}),
    ...(a ? { accents: a } : {}),
  };
}

/** Same beats, beat unit, grouping, accents, and part of a bar. */
export const sameMeter = (a: MeterFields, b: MeterFields): boolean =>
  a.beatsPerBar === b.beatsPerBar &&
  (a.beatUnit ?? 4) === (b.beatUnit ?? 4) &&
  a.grouping === b.grouping &&
  a.part?.of === b.part?.of &&
  a.part?.from === b.part?.from &&
  (a.accents && b.accents ? sameAccents(a.accents, b.accents) : !a.accents && !b.accents);

export const sameAccents = (a: readonly Accent[], b: readonly Accent[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Accents as compact text, one character per pulse: `x` strong, `.` normal, `-` off. */
export const ACCENT_CHARS: Record<Accent, string> = { strong: 'x', normal: '.', off: '-' };
export const accentsText = (accents: readonly Accent[]): string => accents.map((a) => ACCENT_CHARS[a]).join('');
export const parseAccents = (text: string): Accent[] => [...text].map((c): Accent => (c === 'x' ? 'strong' : c === '-' ? 'off' : 'normal'));
/** Clicking a pulse cycles plain → accented → silent. */
export const nextAccent = (a: Accent): Accent => (a === 'normal' ? 'strong' : a === 'strong' ? 'off' : 'normal');
