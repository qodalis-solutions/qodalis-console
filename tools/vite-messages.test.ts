import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseAst, transformWithEsbuild } from 'vite';
import { isMessageFile, languageModule, loadersModule, splitMessages } from './vite-messages';
import { messages } from '../src/i18n/messages';
import kitMessages from '../kit/src/i18n/messages';
import identity from '../kit/src/identity/messages';
import fileMessages from '../kit/src/files/messages';
import connectionMessages from '../kit/src/connections/messages';

const root = resolve(__dirname, '..');
const parse = (code: string) => parseAst(code);
const compile = async (source: string, file: string) => (await transformWithEsbuild(source, file, { loader: 'ts', charset: 'utf8' })).code;
const split = async (source: string, file = 'x/messages.ts') => splitMessages(await compile(source, file), file, parse);
const literal = (source: string) => new Function(`return (${source})`)() as Record<string, unknown>;

describe('isMessageFile', () => {
  it('matches the Console namespaces and the kit catalogs, not tests or the index', () => {
    expect(isMessageFile('src/i18n/messages/nav.ts')).toBe(true);
    expect(isMessageFile('src/i18n/messages/index.ts')).toBe(false);
    expect(isMessageFile('src/i18n/messages/vaultMounts.test.ts')).toBe(false);
    for (const kit of ['i18n', 'identity', 'files', 'connections']) expect(isMessageFile(`kit/src/${kit}/messages.ts`)).toBe(true);
    expect(isMessageFile('modules/ai/src/messages.ts')).toBe(false);
    expect(isMessageFile('kit/src/components/messages.ts')).toBe(false);
  });
});

describe('splitMessages', () => {
  it('keeps English in the file, registers the object and moves the other languages out', async () => {
    const result = await split(`import { defineMessages } from '../locales';
export default defineMessages({ en: { hi: 'Hi {name}' }, es: { hi: 'Hola {name}' }, de: { hi: 'Hallo' } });`);
    expect(result.code).toContain('registerMessages as __qdRegisterMessages');
    expect(result.code).toContain('__qdRegisterMessages("x/messages.ts#0", defineMessages({ en: { hi: "Hi {name}" } }))');
    expect(result.code).not.toContain('Hola');
    expect(literal(result.tables.es['x/messages.ts#0'])).toEqual({ hi: 'Hola {name}' });
    expect(literal(result.tables.de['x/messages.ts#0'])).toEqual({ hi: 'Hallo' });
  });

  it('numbers every defineMessages call of a file', async () => {
    const result = await split(`const a = defineMessages({ en: { a: '1' }, fr: { a: 'un' } });
const b = defineMessages({ en: { b: '2' }, fr: { b: 'deux' } });
export default { a, b };`);
    expect(Object.keys(result.tables.fr)).toEqual(['x/messages.ts#0', 'x/messages.ts#1']);
  });

  it('follows a table that is a top-level const', async () => {
    const result = await split(`const en = { a: 'A' };
const ru = { a: 'А' };
export default defineMessages<keyof typeof en>({ en, ru });`);
    expect(literal(result.tables.ru['x/messages.ts#0'])).toEqual({ a: 'А' });
    expect(result.code).toContain('defineMessages({ en: en })');
  });

  it('refuses a table that depends on something of its file', async () => {
    await expect(split(`const shared = 'x';\nexport default defineMessages({ en: { a: 'A' }, es: { a: shared } });`)).rejects.toThrow(/plain literals/);
    await expect(split("export default defineMessages({ en: { a: 'A' }, es: { a: `x${1}` } });")).rejects.toThrow(/plain literals/);
    await expect(split("export default defineMessages({ en: { a: 'A' }, es: { ...other } });")).rejects.toThrow(/plain literals/);
  });

  it('refuses something that is not a language, or a missing English', async () => {
    await expect(split("export default defineMessages({ en: {}, xx: {} });")).rejects.toThrow(/not a language/);
    await expect(split("export default defineMessages({ es: {} });")).rejects.toThrow(/without English/);
  });

  it('leaves a file without defineMessages alone', async () => {
    const result = await split("export { kitMessages as default } from '@qodalis/console-kit';");
    expect(result.tables).toEqual({});
    expect(result.code).not.toContain('__qdRegisterMessages');
  });
});

describe('the generated modules', () => {
  it('hands a language back through the registry', () => {
    const module = languageModule('es', { 'a#0': "{ hi: 'Hola' }" });
    expect(module).toContain("import { addLanguage } from 'virtual:qd-message-registry'");
    expect(module).toContain('addLanguage("es", {\n"a#0": { hi: \'Hola\' }\n});');
  });

  it('loads each language but English from its own module', () => {
    const loaders = loadersModule();
    expect(loaders).toContain("es: () => import('virtual:qd-messages-es'),");
    expect(loaders).toContain("ro: () => import('virtual:qd-messages-ro'),");
    expect(loaders).not.toContain('en:');
  });
});

describe('every real catalog', () => {
  const namespaces = readdirSync(join(root, 'src/i18n/messages')).filter(name => isMessageFile(`src/i18n/messages/${name}`));

  // For a file holding a single namespace, the moved tables must be exactly the languages of the original object
  const expectSameLanguages = (source: Record<string, unknown>, tables: Record<string, Record<string, string>>, id: string) => {
    for (const [language, table] of Object.entries(source)) {
      if (language === 'en') continue;
      expect(literal(tables[language][id]), `${id} ${language}`).toEqual(table);
    }
    for (const language of Object.keys(tables)) expect(language in source, `${id} has no ${language}`).toBe(true);
  };

  it('moves every language of every Console namespace and nothing else', async () => {
    expect(namespaces.length).toBeGreaterThan(30);
    for (const name of namespaces) {
      const file = `src/i18n/messages/${name}`;
      const result = splitMessages(await compile(readFileSync(join(root, file), 'utf8'), file), file, parse);
      if (name === 'components.ts') {
        expect(result.tables).toEqual({});
        continue;
      }
      const key = name.replace(/\.ts$/, '');
      const original = (messages as Record<string, Record<string, unknown>>)[key === 'identity' ? 'identity' : key];
      expect(original, key).toBeDefined();
      expectSameLanguages(original, result.tables, `${file}#0`);
      expect(result.code).not.toMatch(/\bes: \{/);
    }
  });

  it("moves the kit's catalogs the same way", async () => {
    const cases: Array<[string, Record<string, unknown>[]]> = [
      ['kit/src/i18n/messages.ts', [kitMessages as never]],
      ['kit/src/identity/messages.ts', [identity as never]],
      ['kit/src/files/messages.ts', Object.values(fileMessages) as never],
      ['kit/src/connections/messages.ts', Object.values(connectionMessages) as never],
    ];
    for (const [file, objects] of cases) {
      const result = splitMessages(await compile(readFileSync(join(root, file), 'utf8'), file), file, parse);
      objects.forEach((original, index) => expectSameLanguages(original, result.tables, `${file}#${index}`));
    }
  });
});
