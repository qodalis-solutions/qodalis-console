import { languageLoaders } from './languageLoaders';
import type { Locale } from './locales';

export type LanguageLoaders = Partial<Record<Locale, () => Promise<unknown>>>;

export interface Languages {
  /** Whether the language's messages are in memory (English always; every language when the build keeps the catalogs eager). */
  isLoaded(locale: Locale): boolean;
  /** Loads the language's chunk once; a failed load can be tried again. Rejects when the chunk cannot be loaded. */
  load(locale: Locale): Promise<void>;
}

export function createLanguages(loaders: LanguageLoaders): Languages {
  const loaded = new Set<Locale>();
  const pending = new Map<Locale, Promise<void>>();
  const isLoaded = (locale: Locale) => locale === 'en' || !loaders[locale] || loaded.has(locale);
  return {
    isLoaded,
    load(locale) {
      if (isLoaded(locale)) return Promise.resolve();
      let request = pending.get(locale);
      if (!request) {
        request = loaders[locale]!().then(
          () => {
            loaded.add(locale);
            pending.delete(locale);
          },
          error => {
            pending.delete(locale);
            throw error;
          },
        );
        pending.set(locale, request);
      }
      return request;
    },
  };
}

/** The Console's languages: English is in the entry chunk, each other language loads on demand in the production build. */
export const languages = createLanguages(languageLoaders);
