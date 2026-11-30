import { describe, expect, it } from 'vitest';
import { accentsOf, accentsText, barPulses, defaultAccents, meterFields, nextAccent, parseAccents, parseSignature, signatureText } from './meter';
import { createTreeFromMts } from './metr';

const round = (xs: number[]) => xs.map((x) => Math.round(x * 1000) / 1000);
const sig = (text: string) => {
  const p = parseSignature(text);
  return p && `${p.beatsPerBar}/${p.beatUnit}${p.grouping ? ` ${p.grouping}` : ''}`;
};

describe('metr shorthand', () => {
  it('measures trees as metr does', () => {
    expect(createTreeFromMts('1*3').getTrueWidth()).toBe(3);
    expect(createTreeFromMts('[2+3]*3').getTrueWidth()).toBe(15);
    const triplets = createTreeFromMts('3:4*2');
    expect([triplets.getTrueWidth(), triplets.getLeafNodeCount()]).toEqual([8, 6]);
  });

  it('works out the signature of a tree as metr does', () => {
    expect(['3+2', '2+2+3', '3+3', '4+4+4', '4', '1*4'].map((t) => createTreeFromMts(t).getTimeSignature())).toEqual(['5/8', '7/8', '6/8', '3/4', '1/4', '4/4']);
  });
});

describe('time signatures', () => {
  it('reads a signature, a grouped one, or metr alone', () => {
    expect(['4/4', '7/8', ' 6 / 8 ', '2+2+3/8', '3+2', '2+2+3', '4+4+4', '[3+2]*2', '3:2+2'].map(sig)).toEqual([
      '4/4',
      '7/8',
      '6/8',
      '7/8 2+2+3',
      '5/8 3+2',
      '7/8 2+2+3',
      '3/4 4+4+4',
      '10/16 [3+2]*2',
      '2/4 3:2+2',
    ]);
  });

  it('places pulses, tuplets and subdivisions included', () => {
    expect(parseSignature('2+2+3/8')).toMatchObject({ pulses: [0, 1, 2, 3, 4, 5, 6], groupStarts: [0, 2, 4] });
    // A triplet in the time of two eighths, then two eighths: 2/4.
    const tuplet = parseSignature('3:2+2')!;
    expect([round(tuplet.pulses), tuplet.groupStarts]).toEqual([[0, 0.333, 0.667, 1, 1.5], [0, 3]]);
    // 4+4+4 is three beats of four sixteenths each.
    expect(round(parseSignature('4+4+4')!.pulses).slice(0, 5)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('rejects what does not parse or does not fit a bar', () => {
    // Dorico or metr, never a mix: `3+2*4/8` and `3:2+2/4` are neither.
    for (const bad of ['', '7/7', '7/0', '7/', '/8', '7/8/8', '3++2', '4*', '0+3', '3a/4', '33/4', '3+2*4/8', '3:2+2/4', '[3+2]/8', 'x']) expect([bad, parseSignature(bad)]).toEqual([bad, null]);
  });

  it('gives the text to edit back with its bottom number, unless only metr can say it', () => {
    const texts = ['4/4', '7/8', '2+2+3/8', '3+2', '3:2+2', '4+4+4', '[3+2]*2'];
    expect(texts.map((t) => signatureText(meterFields(t)!))).toEqual(['4/4', '7/8', '2+2+3/8', '3+2/8', '3:2+2', '4+4+4', '[3+2]*2']);
  });
});

describe('accents', () => {
  it('accents the first pulse of each group by default', () => {
    expect(accentsText(defaultAccents(parseSignature('2+2+3/8')!))).toBe('x.x.x..');
    expect(accentsText(defaultAccents(parseSignature('4/4')!))).toBe('x...');
    expect(accentsText(defaultAccents(parseSignature('3:2+2')!))).toBe('x..x.');
  });

  it('uses custom accents of the right length', () => {
    expect(accentsText(accentsOf({ beatsPerBar: 4, accents: parseAccents('x.-.') }))).toBe('x.-.');
    expect(accentsText(accentsOf({ beatsPerBar: 4, accents: parseAccents('x.') }))).toBe('x...');
  });

  it('stores only what differs from a plain n/4', () => {
    expect(meterFields('4/4', parseAccents('x...'))).toEqual({ beatsPerBar: 4 });
    expect(meterFields('7/8')).toEqual({ beatsPerBar: 7, beatUnit: 8 });
    expect(meterFields('2+2+3/8', parseAccents('x.x.x..'))).toEqual({ beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' });
    expect(meterFields('2+2+3/8', parseAccents('x.x.x.x'))).toEqual({ beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3', accents: parseAccents('x.x.x.x') });
    expect(meterFields('3a')).toBeNull();
  });

  it('places the pulses of a partial bar from where it starts in the bar', () => {
    const pickup = barPulses({ beatsPerBar: 3, grouping: '3:2+2', part: { of: 4, from: 1 } });
    expect(pickup.map((p) => [Math.round(p.at * 1000) / 1000, p.accent])).toEqual([[0.333, 'normal'], [1, 'strong'], [2, 'normal']]);
  });

  it('cycles plain, accented, silent', () => {
    expect([nextAccent('normal'), nextAccent('strong'), nextAccent('off')]).toEqual(['strong', 'off', 'normal']);
  });
});
