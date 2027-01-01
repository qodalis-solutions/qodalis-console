/**
 * Where the production build hands over the messages of one language at a time.
 *
 * The authoring format keeps every language of a namespace in one file (`defineMessages({ en, es, … })`). The build plugin
 * (`tools/vite-messages.ts`) rewrites each of those files so it holds English only and registers the object here; every
 * other language lives in its own chunk, which calls `addLanguage` once it is loaded and puts its tables into the objects.
 * The objects are filled in place, so anything that holds one (`useTranslations`, `useKitText`, the Console's `t`) sees the
 * language as soon as it arrives. Dev and tests never call this: they keep the eager catalogs.
 */
type Tables = Record<string, unknown>;

const objects = new Map<string, Tables>();
const languages = new Map<string, Record<string, unknown>>();

/** A namespace object (or the kit's whole catalog) as its file built it: English, plus any language already loaded. */
export function registerMessages<T extends object>(id: string, messages: T): T {
  objects.set(id, messages as Tables);
  for (const [language, tables] of languages) {
    if (id in tables) (messages as Tables)[language] = tables[id];
  }
  return messages;
}

/** One language's tables, by the id the files registered under; objects that register later get theirs on registration. */
export function addLanguage(language: string, tables: Record<string, unknown>): void {
  languages.set(language, tables);
  for (const [id, table] of Object.entries(tables)) {
    const target = objects.get(id);
    if (target) target[language] = table;
  }
}
