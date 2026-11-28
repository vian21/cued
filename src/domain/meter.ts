/**
 * Meter grouping and accents: how the beats of a bar are grouped (7/8 as
 * 2+2+3) and which ones the click accents, like the Quad Cortex metronome.
 *
 * Groupings are written in the metric-tree shorthand of metr
 * (https://github.com/apc518/metr), with our own parser:
 * - a number is a group of that many beats: `3+2`
 * - `+` joins groups, `*` repeats: `4*2` is 4+4, `3*2+2` is 3+3+2
 * - `[ ]` nests: `[3+2]*2` is 3+2+3+2
 * Tuplets (`3:4`) are not supported yet.
 */

/** How the click plays a beat: the accent sample, the beat sample, or nothing. */
export type Accent = 'strong' | 'normal' | 'off';

export const MAX_GROUPED_BEATS = 16;

export type GroupingResult = { groups: number[] } | { error: string };

/** Parses a grouping like `2+2+3` or `[3+2]*2` into beat groups. */
export function parseGrouping(text: string): GroupingResult {
  const tokens = text.replace(/\s+/g, '').match(/\d+|[+*[\]:]|./g) ?? [];
  let i = 0;
  const fail = (error: string): never => {
    throw new GroupingError(error);
  };
  const peek = () => tokens[i];
  const next = () => tokens[i++];

  // expr := term ('+' term)* ; term := factor ('*' number)* ; factor := number | '[' expr ']'
  const expr = (): number[] => {
    const groups = term();
    while (peek() === '+') {
      next();
      groups.push(...term());
    }
    return groups;
  };
  const term = (): number[] => {
    let groups = factor();
    while (peek() === '*') {
      next();
      const n = next();
      if (!n || !/^\d+$/.test(n)) fail('Expected a number after *.');
      groups = Array.from({ length: Number(n) }, () => groups).flat();
    }
    return groups;
  };
  const factor = (): number[] => {
    const t = next();
    if (t === undefined) return fail('Enter a grouping, e.g. 2+2+3.');
    if (/^\d+$/.test(t)) {
      const n = Number(t);
      return n > 0 ? [n] : fail('Groups need at least one beat.');
    }
    if (t === '[') {
      const inner = expr();
      if (next() !== ']') fail('Missing ].');
      return inner;
    }
    if (t === ':') return fail('Tuplets are not supported yet.');
    return fail(`Unexpected “${t}”.`);
  };

  try {
    const groups = expr();
    if (i < tokens.length) fail(tokens[i] === ':' ? 'Tuplets are not supported yet.' : `Unexpected “${tokens[i]}”.`);
    const total = groups.reduce((a, b) => a + b, 0);
    if (total < 1 || total > MAX_GROUPED_BEATS) fail(`A bar holds 1 to ${MAX_GROUPED_BEATS} beats.`);
    return { groups };
  } catch (e) {
    if (e instanceof GroupingError) return { error: e.message };
    throw e;
  }
}

class GroupingError extends Error {}

/** A grouping as text: `2+2+3`. */
export const groupingText = (groups: readonly number[]): string => groups.join('+');

/** The first beat of every group is accented; the rest are plain. */
export function defaultAccents(beatsPerBar: number, grouping?: readonly number[]): Accent[] {
  const groups = grouping && sum(grouping) === beatsPerBar ? grouping : [beatsPerBar];
  return groups.flatMap((n) => Array.from({ length: n }, (_, k): Accent => (k === 0 ? 'strong' : 'normal')));
}

/** The meter fields a Tempo Map segment may carry. */
export interface MeterFields {
  beatsPerBar: number;
  grouping?: readonly number[];
  accents?: readonly Accent[];
}

/** The accent of every beat in a bar of this meter. */
export function accentsOf(meter: MeterFields): readonly Accent[] {
  if (meter.accents?.length === meter.beatsPerBar) return meter.accents;
  return defaultAccents(meter.beatsPerBar, meter.grouping);
}

/** The grouping of a bar of this meter: one group of every beat when none is set. */
export function groupingOf(meter: MeterFields): readonly number[] {
  return meter.grouping && sum(meter.grouping) === meter.beatsPerBar ? meter.grouping : [meter.beatsPerBar];
}

/**
 * Meter fields worth storing: a grouping of more than one group, and accents
 * that differ from the grouping's default. Plain meters store neither.
 */
export function meterFields(beatsPerBar: number, grouping?: readonly number[], accents?: readonly Accent[]): Pick<MeterFields, 'grouping' | 'accents'> {
  const g = grouping && sum(grouping) === beatsPerBar && grouping.length > 1 ? [...grouping] : undefined;
  const a = accents && accents.length === beatsPerBar && !sameAccents(accents, defaultAccents(beatsPerBar, g)) ? [...accents] : undefined;
  return { ...(g ? { grouping: g } : {}), ...(a ? { accents: a } : {}) };
}

export const sameAccents = (a: readonly Accent[], b: readonly Accent[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Accents as compact text, one character per beat: `x` strong, `.` normal, `-` off. */
export const ACCENT_CHARS: Record<Accent, string> = { strong: 'x', normal: '.', off: '-' };
export const accentsText = (accents: readonly Accent[]): string => accents.map((a) => ACCENT_CHARS[a]).join('');
export const parseAccents = (text: string): Accent[] => [...text].map((c): Accent => (c === 'x' ? 'strong' : c === '-' ? 'off' : 'normal'));
/** Clicking a beat cycles plain → accented → silent. */
export const nextAccent = (a: Accent): Accent => (a === 'normal' ? 'strong' : a === 'strong' ? 'off' : 'normal');

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
