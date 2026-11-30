import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from './en';
import { fr } from './fr';
import { i18n, language, pickLanguage, setLanguage, t } from './index';

type Tree = { [key: string]: string | Tree };

/** Every key path with its text: "common.ok" → "OK". */
function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(path, v);
    else for (const [p, s] of flatten(v, path)) out.set(p, s);
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe('resources', () => {
  const english = flatten(en);
  const french = flatten(fr);

  it('have the same keys in English and French', () => {
    expect([...french.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it('use the same placeholders in both languages', () => {
    for (const [key, text] of english) expect([key, placeholders(french.get(key) ?? '')]).toEqual([key, placeholders(text)]);
  });

  it('put a no-break space before French “:” and “?”', () => {
    for (const [key, text] of french) expect([key, /[^\u00a0][:?](\s|$)/.test(text)]).toEqual([key, false]);
  });

  it('have no empty text', () => {
    for (const [key, text] of [...english, ...french]) expect([key, text.trim().length > 0]).toEqual([key, true]);
  });
});

describe('pickLanguage', () => {
  it('follows a French browser', () => {
    expect(pickLanguage(null, ['fr-FR', 'en-US'])).toBe('fr');
    expect(pickLanguage(null, ['fr'])).toBe('fr');
    expect(pickLanguage(null, ['FR-ca'])).toBe('fr');
  });

  it('uses English for every other browser language', () => {
    expect(pickLanguage(null, ['en-GB', 'fr-FR'])).toBe('en');
    expect(pickLanguage(null, ['de-DE'])).toBe('en');
    expect(pickLanguage(null, [])).toBe('en');
  });

  it('lets the stored choice win', () => {
    expect(pickLanguage('en', ['fr-FR'])).toBe('en');
    expect(pickLanguage('fr', ['en-US'])).toBe('fr');
  });

  it('ignores a stored value that is not a language', () => {
    expect(pickLanguage('de', ['fr-FR'])).toBe('fr');
    expect(pickLanguage('', ['en-US'])).toBe('en');
  });
});

describe('setLanguage', () => {
  afterEach(() => {
    void i18n.changeLanguage('en');
    vi.unstubAllGlobals();
  });

  it('switches the UI language and remembers the choice', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
    setLanguage('fr');
    expect(language()).toBe('fr');
    expect(t('menu.file')).toBe('Fichier');
    expect(t('common.bars', { count: 2 })).toBe('2 mesures');
    expect(pickLanguage(stored.get('cued.language') ?? null, ['en-US'])).toBe('fr');
  });

  it('still switches when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => setLanguage('fr')).not.toThrow();
    expect(language()).toBe('fr');
  });

  it('reads English in tests', () => {
    expect(t('menu.file')).toBe('File');
    expect(t('common.bars', { count: 1 })).toBe('1 bar');
  });
});
