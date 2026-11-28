import { describe, expect, it } from 'vitest';
import { accentsOf, accentsText, defaultAccents, meterFields, nextAccent, parseAccents, parseGrouping } from './meter';

describe('meter grouping (metr shorthand)', () => {
  it('parses groups, repeats, and nesting', () => {
    expect(parseGrouping('3+2')).toEqual({ groups: [3, 2] });
    expect(parseGrouping('4*2')).toEqual({ groups: [4, 4] });
    expect(parseGrouping('3*2+2')).toEqual({ groups: [3, 3, 2] });
    expect(parseGrouping('[3+2]*2')).toEqual({ groups: [3, 2, 3, 2] });
    expect(parseGrouping(' 2 + 2 + 3 ')).toEqual({ groups: [2, 2, 3] });
    expect(parseGrouping('7')).toEqual({ groups: [7] });
  });

  it('reports errors', () => {
    expect(parseGrouping('')).toHaveProperty('error');
    expect(parseGrouping('3+')).toHaveProperty('error');
    expect(parseGrouping('[3+2')).toEqual({ error: 'Missing ].' });
    expect(parseGrouping('3:4')).toEqual({ error: 'Tuplets are not supported yet.' });
    expect(parseGrouping('4*')).toEqual({ error: 'Expected a number after *.' });
    expect(parseGrouping('0+3')).toEqual({ error: 'Groups need at least one beat.' });
    expect(parseGrouping('9+9')).toHaveProperty('error');
    expect(parseGrouping('3a')).toHaveProperty('error');
  });
});

describe('accents', () => {
  it('accents the first beat of each group by default', () => {
    expect(accentsText(defaultAccents(7, [2, 2, 3]))).toBe('x.x.x..');
    expect(accentsText(defaultAccents(4))).toBe('x...');
    // A grouping that does not add up is ignored.
    expect(accentsText(defaultAccents(4, [3, 2]))).toBe('x...');
  });

  it('uses custom accents of the right length', () => {
    expect(accentsText(accentsOf({ beatsPerBar: 4, accents: parseAccents('x.-.') }))).toBe('x.-.');
    expect(accentsText(accentsOf({ beatsPerBar: 4, accents: parseAccents('x.') }))).toBe('x...');
  });

  it('stores only what differs from the plain meter', () => {
    expect(meterFields(4, [4], parseAccents('x...'))).toEqual({});
    expect(meterFields(7, [2, 2, 3], parseAccents('x.x.x..'))).toEqual({ grouping: [2, 2, 3] });
    expect(meterFields(7, [2, 2, 3], parseAccents('x.x.x.x'))).toEqual({ grouping: [2, 2, 3], accents: parseAccents('x.x.x.x') });
  });

  it('cycles plain, accented, silent', () => {
    expect([nextAccent('normal'), nextAccent('strong'), nextAccent('off')]).toEqual(['strong', 'off', 'normal']);
  });
});
