import { describe, expect, it } from 'vitest';
import {
  barBeatAt,
  barLines,
  beatToSec,
  constantTempo,
  nearestBarLine,
  removeTempoChange,
  secToBeat,
  setTempoChange,
} from './tempo';

describe('tempo map', () => {
  const t120 = constantTempo(120, 4, 0.5);

  it('converts beats and seconds at a constant tempo', () => {
    expect(beatToSec(t120, 0)).toBe(0.5);
    expect(beatToSec(t120, 4)).toBe(2.5);
    expect(beatToSec(t120, -1)).toBe(0);
    expect(secToBeat(t120, 2.5)).toBe(4);
    expect(secToBeat(t120, 0)).toBe(-1);
  });

  it('handles tempo changes in both directions', () => {
    // 8 beats at 120 (4 s), then 60 bpm in 3/4.
    const map = setTempoChange(constantTempo(120), 8, 60, 3);
    expect(beatToSec(map, 8)).toBe(4);
    expect(beatToSec(map, 11)).toBe(7);
    expect(secToBeat(map, 7)).toBe(11);
    for (const beat of [-2, 0, 3.5, 8, 9.25, 20]) expect(secToBeat(map, beatToSec(map, beat))).toBeCloseTo(beat);
  });

  it('lists bar lines across meter changes and before bar 1', () => {
    const map = setTempoChange(constantTempo(120), 8, 60, 3);
    expect(barLines(map, -4, 15)).toEqual([-4, 0, 4, 8, 11, 14]);
  });

  it('snaps to the nearest bar line', () => {
    expect(nearestBarLine(constantTempo(120), 5.9)).toBe(4);
    expect(nearestBarLine(constantTempo(120), 6)).toBe(8);
    const map = setTempoChange(constantTempo(120), 6, 120, 3); // bar 2 is cut short to 2 beats
    expect(nearestBarLine(map, 5.5)).toBe(6);
  });

  it('numbers bars from 1 and counts pickup bars down from there', () => {
    const map = setTempoChange(constantTempo(120), 8, 60, 3);
    expect(barBeatAt(map, 0)).toEqual({ bar: 1, beat: 1 });
    expect(barBeatAt(map, 9)).toEqual({ bar: 3, beat: 2 });
    expect(barBeatAt(map, 14)).toEqual({ bar: 5, beat: 1 });
    expect(barBeatAt(map, -1)).toEqual({ bar: 0, beat: 4 });
  });

  it('cannot remove the first segment', () => {
    const map = constantTempo(100);
    expect(removeTempoChange(map, 0)).toBe(map);
    expect(removeTempoChange(setTempoChange(map, 8, 90, 4), 8).segments).toHaveLength(1);
  });
});

describe('beatAtBar', () => {
  it('reads back the bar numbers barBeatAt gives', async () => {
    const { beatAtBar, barBeatAt, setTempoChange: change, constantTempo: c } = await import('./tempo');
    const map = change(c(120), 8, 60, 3);
    for (const beat of [0, 4, 8, 11, 14]) expect(beatAtBar(map, barBeatAt(map, beat).bar)).toBe(beat);
  });
});
