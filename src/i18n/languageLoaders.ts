import type { Locale } from './locales';

/**
 * How to load one language's messages. Empty here: dev and tests keep every language in the catalogs. The production build
 * (`tools/vite-messages.ts`) replaces this file with one import per language, each its own chunk.
 */
export const languageLoaders: Partial<Record<Locale, () => Promise<unknown>>> = {};
