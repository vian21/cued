/**
 * UI languages (i18next). On a first visit the browser's language decides:
 * French for a French browser, English for everything else. The choice made
 * in View ▸ Language is remembered in this browser and wins after that.
 *
 * Only the UI is translated. Names stored in a Set (Songs, Sections, Tracks)
 * are the user's data and keep the language they were written in, and a Guide
 * Vocal Track's language is its own setting. The domain core never imports this.
 */
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from './en';
import { fr } from './fr';

export const LANGUAGES = ['en', 'fr'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Each language under its own name, the same in every UI language. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', fr: 'Français' };

const STORAGE_KEY = 'cued.language';

export function isLanguage(value: unknown): value is Language {
  return (LANGUAGES as readonly unknown[]).includes(value);
}

/** The stored choice wins; otherwise French when the browser's first language is French, else English. */
export function pickLanguage(stored: string | null, browserLanguages: readonly string[]): Language {
  if (isLanguage(stored)) return stored;
  return browserLanguages[0]?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

function storedLanguage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fr: { translation: fr } },
  // Tests read English, whatever the machine's language.
  lng: import.meta.env.MODE === 'test' ? 'en' : pickLanguage(storedLanguage(), browserLanguages()),
  fallbackLng: 'en',
  supportedLngs: LANGUAGES,
  interpolation: { escapeValue: false },
  initAsync: false,
});

/** Translates outside React components (commands, menus). Components use `useTranslation()` so they re-render on a change. */
export const t = i18n.t.bind(i18n) as typeof i18n.t;

export function language(): Language {
  return isLanguage(i18n.resolvedLanguage) ? i18n.resolvedLanguage : 'en';
}

/** Switches the UI language now and remembers it in this browser. */
export function setLanguage(lang: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Private windows and blocked storage: the choice lasts until reload.
  }
  void i18n.changeLanguage(lang);
}

const syncDocumentLanguage = () => {
  if (typeof document !== 'undefined') document.documentElement.lang = language();
};
syncDocumentLanguage();
i18n.on('languageChanged', syncDocumentLanguage);

/** The locale for numbers and dates: the browser's own variant of the UI language (en-GB, fr-CA), else the language. */
export function locale(): string {
  const lang = language();
  return browserLanguages().find((l) => l.toLowerCase().split('-')[0] === lang) ?? lang;
}

/** A number as the UI language writes it ("120.5", "120,5"), without digit grouping. */
export function formatNumber(n: number, maxDecimals = 2, minDecimals = 0): string {
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: minDecimals, maximumFractionDigits: maxDecimals, useGrouping: false }).format(n);
}

/** A tempo as the LCD and the Tempo track show it: whole, or with two decimals ("120", "92.50"). */
export function formatBpm(bpm: number): string {
  return Number.isInteger(bpm) ? formatNumber(bpm, 0) : formatNumber(bpm, 2, 2);
}

/** A tooltip: the control's name and its shortcut, "Metronome (K)". Shortcuts are never translated. */
export const tip = (name: string, shortcut: string) => `${name} (${shortcut})`;
