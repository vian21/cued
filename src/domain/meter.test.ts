import { describe, expect, it } from 'vitest';
import { accentsOf, accentsText, barPulses, defaultAccents, meterFields, meterShorthand, nextAccent, parseAccents, parseMeter } from './meter';
import { createTreeFromMts } from './metr';

const round = (xs: number[]) => xs.map((x) => Math.round(x * 1000) / 1000);

describe('metr shorthand', () => {
  it('measures trees as metr does', () => {
    expect(createTreeFromMts('1*3').getTrueWidth()).toBe(3);
    expect(createTreeFromMts('[2+3]*3').getTrueWidth()).toBe(15);
    const triplets = createTreeFromMts('3:4*2');
    expect([triplets.getTrueWidth(), triplets.getLeafNodeCount()]).toEqual([8, 6]);
  });

  it('reads groups, repeats, nesting, and tuplets', () => {
    expect(parseMeter('3+2')).toEqual({ beats: 5, pulses: [0, 1, 2, 3, 4], groupStarts: [0, 3] });
    expect(parseMeter('3*2+2')?.groupStarts).toEqual([0, 3, 6]);
    expect(parseMeter('[3+2]*2')?.groupStarts).toEqual([0, 3, 5, 8]);
    expect(parseMeter(' 2 + 2 + 3 ')?.beats).toBe(7);
    expect(parseMeter('7')).toEqual({ beats: 7, pulses: [0, 1, 2, 3, 4, 5, 6], groupStarts: [0] });
    const tuplet = parseMeter('3:2+2')!;
    expect([tuplet.beats, round(tuplet.pulses), tuplet.groupStarts]).toEqual([4, [0, 0.667, 1.333, 2, 3], [0, 3]]);
  });

  it('rejects what does not parse or does not fit a bar', () => {
    for (const bad of ['', '3++2', '4*', '0+3', '3a', '3:', '9+9', '17', '3*0']) expect(parseMeter(bad)).toBeNull();
  });
});

describe('accents', () => {
  it('accents the first pulse of each group by default', () => {
    expect(accentsText(defaultAccents(parseMeter('2+2+3')!))).toBe('x.x.x..');
    expect(accentsText(defaultAccents(parseMeter('4')!))).toBe('x...');
    expect(accentsText(defaultAccents(parseMeter('3:2+2')!))).toBe('x..x.');
  });

  it('uses custom accents of the right length', () => {
    expect(accentsText(accentsOf({ beatsPerBar: 4, accents: parseAccents('x.-.') }))).toBe('x.-.');
    expect(accentsText(accentsOf({ beatsPerBar: 4, accents: parseAccents('x.') }))).toBe('x...');
  });

  it('stores only what differs from the plain meter', () => {
    expect(meterFields('4', parseAccents('x...'))).toEqual({ beatsPerBar: 4 });
    expect(meterFields('2+2+3', parseAccents('x.x.x..'))).toEqual({ beatsPerBar: 7, grouping: '2+2+3' });
    expect(meterFields('2+2+3', parseAccents('x.x.x.x'))).toEqual({ beatsPerBar: 7, grouping: '2+2+3', accents: parseAccents('x.x.x.x') });
    expect(meterFields('3a')).toBeNull();
    expect([meterShorthand({ beatsPerBar: 7, grouping: '2+2+3' }), meterShorthand({ beatsPerBar: 4 })]).toEqual(['2+2+3', '4']);
  });

  it('places the pulses of a partial bar from where it starts in the meter', () => {
    const pickup = barPulses({ beatsPerBar: 3, grouping: '3:2+2', phase: 1 });
    expect(pickup.map((p) => [Math.round(p.at * 1000) / 1000, p.accent])).toEqual([[0.333, 'normal'], [1, 'strong'], [2, 'normal']]);
  });

  it('cycles plain, accented, silent', () => {
    expect([nextAccent('normal'), nextAccent('strong'), nextAccent('off')]).toEqual(['strong', 'off', 'normal']);
  });
});
