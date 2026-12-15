/**
 * Languages. The English text is the key: t('Undo') shows "Undo" in English and its
 * translation in Arabic, so the code stays readable and English is always the fallback.
 * Values go in {braces}: t('Fold {n} of {total}: {text}', { n: 2, total: 4, text }).
 */
import { AR } from './lang-ar';
import { settings, updateSettings } from './settings';

export type Lang = 'en' | 'ar';

export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'ar', name: 'العربية' },
];

const TABLES: Record<Lang, Record<string, string> | null> = { en: null, ar: AR };

/** new players start in Arabic; a language they picked before is kept */
export const DEFAULT_LANG: Lang = 'ar';

export function startLang(saved: string): Lang {
  return saved === 'ar' || saved === 'en' ? saved : DEFAULT_LANG;
}

let current: Lang = startLang(settings.lang);

export function lang(): Lang {
  return current;
}

export function isRtl(): boolean {
  return current === 'ar';
}

export function fill(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function t(en: string, vars?: Record<string, string | number>): string {
  const table = TABLES[current];
  return fill((table && table[en]) || en, vars);
}

/** is there a translation for this text? (used by the tests) */
export function hasTranslation(en: string, l: Lang = 'ar'): boolean {
  const table = TABLES[l];
  return !table || typeof table[en] === 'string';
}

/** put the page in the right language and direction */
export function applyLang(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.lang = current;
  root.dir = isRtl() ? 'rtl' : 'ltr';
  document.title = t('Paper Sky');
}

export function setLang(l: Lang): void {
  current = l;
  updateSettings({ lang: l });
  applyLang();
}
