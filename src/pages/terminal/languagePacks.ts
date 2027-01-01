import type { ICliModule } from '@qodalis/cli-core';
import type { Locale } from '../../i18n';

/** A CLI language pack: the module that registers it at start, and its translations to add to a terminal that already runs. */
export interface LanguagePack {
  module: ICliModule;
  translations: Record<string, string>;
}

/**
 * The CLI's language packs, one for every Console language but English (built into the CLI): the embedded terminal
 * follows the Console's language. Each is its own chunk, loaded only for the language in use. Adding a Console language
 * means adding its pack here (languagePacks.test.ts checks it).
 */
export const languagePackLoaders: Record<Exclude<Locale, 'en'>, () => Promise<LanguagePack>> = {
  de: () => import('@qodalis/cli-lang-de').then(m => ({ module: m.langDeModule, translations: m.deTranslations })),
  es: () => import('@qodalis/cli-lang-es').then(m => ({ module: m.langEsModule, translations: m.esTranslations })),
  fr: () => import('@qodalis/cli-lang-fr').then(m => ({ module: m.langFrModule, translations: m.frTranslations })),
  it: () => import('@qodalis/cli-lang-it').then(m => ({ module: m.langItModule, translations: m.itTranslations })),
  ja: () => import('@qodalis/cli-lang-ja').then(m => ({ module: m.langJaModule, translations: m.jaTranslations })),
  ko: () => import('@qodalis/cli-lang-ko').then(m => ({ module: m.langKoModule, translations: m.koTranslations })),
  pt: () => import('@qodalis/cli-lang-pt').then(m => ({ module: m.langPtModule, translations: m.ptTranslations })),
  ro: () => import('@qodalis/cli-lang-ro').then(m => ({ module: m.langRoModule, translations: m.roTranslations })),
  ru: () => import('@qodalis/cli-lang-ru').then(m => ({ module: m.langRuModule, translations: m.ruTranslations })),
  zh: () => import('@qodalis/cli-lang-zh').then(m => ({ module: m.langZhModule, translations: m.zhTranslations })),
};

/** The pack of `locale` (none for English, which the CLI has built in). A failed load can be tried again. */
export function loadLanguagePack(locale: string): Promise<LanguagePack | undefined> {
  const load = (languagePackLoaders as Record<string, (() => Promise<LanguagePack>) | undefined>)[locale];
  return load ? load() : Promise.resolve(undefined);
}
