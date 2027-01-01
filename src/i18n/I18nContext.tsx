import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KitProvider, numberFormat } from '@qodalis/console-kit';
import { messages } from './messages';
import { LOCALES, type Locale, type StripPlural } from './locales';
import { currentLocale, LOCALE_STORAGE_KEY } from './currentLocale';
import { languages as defaultLanguages, type Languages } from './languages';

type Registry = typeof messages;
/**
 * Every valid message key, e.g. `nav.overview` (checked at compile time). Plural keys are
 * used without their suffix: `items_one` / `items_other` → `t('ns.items', { count })`.
 */
export type MessageKey = {
  [N in keyof Registry]: `${N & string}.${StripPlural<keyof Registry[N]['en'] & string>}`;
}[keyof Registry];

export type MessageParams = Record<string, string | number>;

export { currentLocale };

function lookup(locale: Locale, namespace: string, key: string): string | undefined {
  const ns = (messages as Record<string, Record<string, Record<string, string> | undefined>>)[namespace];
  return ns?.[locale]?.[key] ?? ns?.en?.[key];
}

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /**
   * Translate `namespace.key`. `{name}` placeholders are replaced from `params`.
   * With a numeric `count`, `key_one` / `key_few` / `key_many` / `key_other`
   * are used when defined (plural rules of the active locale).
   */
  t: (key: MessageKey, params?: MessageParams) => string;
  formatDate: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** "5 minutes ago" / "in 30 seconds" in the active locale */
  formatRelative: (value: string | number | Date) => string;
}

const I18nCtx = createContext<I18nValue | null>(null);

/** How long the notice of a language that could not be loaded stays. */
export const LANGUAGE_FAILURE_MS = 8000;

/**
 * `languages` is for tests; the app uses the Console's own. A language whose messages are not loaded yet is never
 * shown: the first render starts in English if its chunk is missing, and `setLocale` loads the chunk first and
 * switches after (a failed load keeps the current language and shows a notice).
 */
export function I18nProvider({ children, languages = defaultLanguages }: { children: ReactNode; languages?: Languages }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const wanted = currentLocale();
    return languages.isLoaded(wanted) ? wanted : 'en';
  });
  const [failed, setFailed] = useState<Locale | null>(null);
  // The language shown, and the latest one asked for: an earlier request that finishes later is dropped
  const shown = useRef(locale);
  const requested = useRef(locale);

  const apply = useCallback((next: Locale) => {
    shown.current = next;
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // storage unavailable: keep it for this page only
    }
  }, []);

  const setLocale = useCallback((next: Locale) => {
    requested.current = next;
    setFailed(null);
    if (languages.isLoaded(next)) {
      apply(next);
      return;
    }
    languages.load(next).then(
      () => {
        if (requested.current === next) apply(next);
      },
      () => {
        if (requested.current === next) {
          requested.current = shown.current;
          setFailed(next);
        }
      },
    );
  }, [languages, apply]);

  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(null), LANGUAGE_FAILURE_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nValue>(() => {
    const plural = new Intl.PluralRules(locale);
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

    const t = (key: MessageKey, params?: MessageParams): string => {
      const dot = key.indexOf('.');
      const namespace = key.slice(0, dot);
      const name = key.slice(dot + 1);
      if (params && 'count' in params && typeof params.count !== 'number') {
        // A missing / non-numeric count (e.g. a field absent from the API response)
        // must not leak `{count}` or "undefined" into the text: use a number.
        const n = Number(params.count);
        params = { ...params, count: Number.isFinite(n) ? n : 0 };
      }
      let text: string | undefined;
      if (params && typeof params.count === 'number') {
        const form = plural.select(params.count);
        text = lookup(locale, namespace, `${name}_${form}`) ?? lookup(locale, namespace, `${name}_other`);
      }
      text ??= lookup(locale, namespace, name) ?? lookup(locale, namespace, `${name}_other`) ?? key;
      if (!params) return text;
      return text.replace(/\{(\w+)\}/g, (match, p: string) =>
        params[p] != null ? String(typeof params[p] === 'number' ? new Intl.NumberFormat(locale).format(params[p] as number) : params[p]) : match,
      );
    };

    const formatRelative = (value: string | number | Date): string => {
      const time = new Date(value).getTime();
      if (Number.isNaN(time)) return '—';
      const seconds = Math.round((time - Date.now()) / 1000);
      const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
        ['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60],
      ];
      for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
      }
      return relative.format(seconds, 'second');
    };

    return {
      locale,
      setLocale,
      t,
      formatDate: (v, options) => {
        const d = new Date(v);
        return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(locale, options);
      },
      formatNumber: (v, options) => numberFormat(locale, options).format(v),
      formatRelative,
    };
  }, [locale, setLocale]);

  // The kit's components (shared with extensions) speak the same language
  return (
    <I18nCtx.Provider value={value}>
      <KitProvider locale={locale}>{children}</KitProvider>
      {failed && <LanguageLoadNotice language={failed} />}
    </I18nCtx.Provider>
  );
}

/** Said (in the language still shown) when the chunk of the language the person picked could not be loaded. */
function LanguageLoadNotice({ language }: { language: Locale }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg border border-error/30 bg-popover px-4 py-2 text-sm text-error shadow-lg">
      {t('common.languageLoadFailed', { language: LOCALES.find(l => l.code === language)?.name ?? language })}
    </div>
  );
}

/** Like useI18n, but `null` outside the provider (error fallbacks). */
export function useOptionalI18n(): I18nValue | null {
  return useContext(I18nCtx);
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nCtx);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}

export { LOCALES };
