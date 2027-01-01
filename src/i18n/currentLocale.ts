import { isLocale, type Locale } from './locales';

export const LOCALE_STORAGE_KEY = 'qd_admin_locale';

/** The Console's language now: the one the person chose (kept in this browser), else the browser's, else English. */
export function currentLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // storage unavailable
  }
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang?.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'en';
}
