import { describe, expect, it } from 'vitest';
import { LOCALES } from '@qodalis/console-kit';
import { messages } from './messages';

type Table = Record<string, string>;
const NAMESPACES = Object.keys(messages) as (keyof typeof messages)[];
const others = LOCALES.map(l => l.code).filter(code => code !== 'en');
const table = (ns: keyof typeof messages, code: string): Table => (messages[ns] as unknown as Record<string, Table>)[code];
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

const SUFFIX = /_(zero|one|two|few|many|other)$/;
const base = (key: string) => key.replace(SUFFIX, '');
/** The plural categories the integers 0 to 1000 take in a language, and `other` (the fractions): the forms it needs. */
function formsOf(code: string): string[] {
  const rules = new Intl.PluralRules(code);
  const forms = new Set<string>(['other']);
  for (let n = 0; n <= 1000; n++) forms.add(rules.select(n));
  return [...forms].sort();
}
/** The English keys that are plural (`rows_one` and `rows_other`): their base names. */
const pluralBases = (en: Table) => new Set(Object.keys(en).filter(k => k.endsWith('_one') && `${base(k)}_other` in en).map(base));
/** The keys a language must have: English's plain keys, and a plural base once per form the language has. */
function expectedKeys(en: Table, code: string): string[] {
  const plural = pluralBases(en);
  const forms = formsOf(code);
  const keys = new Set<string>();
  for (const key of Object.keys(en)) {
    if (SUFFIX.test(key) && plural.has(base(key))) forms.forEach(form => keys.add(`${base(key)}_${form}`));
    else keys.add(key);
  }
  return [...keys].sort();
}

describe('the data explorer messages', () => {
  it('has the eight namespaces, each with the 11 languages', () => {
    expect(NAMESPACES.sort()).toEqual(['access', 'dataExplorer', 'diagram', 'editor', 'results', 'saved', 'sources', 'tree']);
    for (const ns of NAMESPACES) for (const { code } of LOCALES) expect(Object.keys(table(ns, code)).length, `${ns} ${code}`).toBeGreaterThan(0);
  });

  it('every language has exactly the keys of English, with the plural forms of its own rules', () => {
    for (const ns of NAMESPACES) {
      const en = table(ns, 'en');
      for (const code of others) {
        const own = Object.keys(table(ns, code)).sort();
        const wanted = expectedKeys(en, code);
        expect({ ns, code, missing: wanted.filter(k => !own.includes(k)) }, `${ns} ${code}`).toEqual({ ns, code, missing: [] });
        expect({ ns, code, extra: own.filter(k => !wanted.includes(k)) }, `${ns} ${code}`).toEqual({ ns, code, extra: [] });
      }
    }
  });

  it('English has the `_other` form of every `_one` one', () => {
    for (const ns of NAMESPACES) {
      const en = table(ns, 'en');
      for (const key of Object.keys(en)) if (key.endsWith('_one')) expect(en, `${ns}.${key}`).toHaveProperty(`${base(key)}_other`);
    }
  });

  it('no text is empty', () => {
    for (const ns of NAMESPACES) for (const { code } of LOCALES) {
      const empty = Object.entries(table(ns, code)).filter(([, text]) => !text.trim()).map(([key]) => key);
      expect(empty, `${ns} ${code}`).toEqual([]);
    }
  });

  it('every text keeps the {placeholders} of the English one (a plural form is compared with the `_other` of English)', () => {
    const wrong: string[] = [];
    for (const ns of NAMESPACES) {
      const en = table(ns, 'en');
      const plural = pluralBases(en);
      for (const code of others) {
        const own = table(ns, code);
        for (const [key, text] of Object.entries(own)) {
          // A plural form (`rows_few`) is compared with English's `rows_other`; any other key with its own
          const english = plural.has(base(key)) && SUFFIX.test(key) ? en[`${base(key)}_other`] : en[key];
          if (JSON.stringify(placeholders(text)) !== JSON.stringify(placeholders(english))) wrong.push(`${ns}.${code}.${key}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('has the noun of every term a source can name: singular, plural and the bare plural for labels', () => {
    for (const term of ['table', 'collection', 'key', 'index', 'object', 'column', 'field', 'schema', 'database']) {
      expect(messages.tree.en).toHaveProperty(`term_${term}_one`);
      expect(messages.tree.en).toHaveProperty(`term_${term}_other`);
      expect(messages.tree.en).toHaveProperty(`termList_${term}`);
    }
  });

  it('the bare plural of a noun differs from the form a number takes where the language declines by number (Russian)', () => {
    const ru = table('tree', 'ru');
    expect(ru.termList_table).toBe('таблицы');
    expect(ru.term_table_many).toBe('таблиц');
  });

  it('has a text and a hint for every refusal the results area words itself, and a label for every write kind', () => {
    for (const code of ['timeout', 'single_statement', 'not_supported', 'unknown_object']) {
      expect(messages.editor.en).toHaveProperty(`refused_${code}`);
      expect(messages.editor.en).toHaveProperty(`refusedHint_${code}`);
    }
    for (const kind of ['insert', 'update', 'delete', 'ddl', 'other']) expect(messages.editor.en).toHaveProperty(`confirmKind_${kind}`);
  });

  it('has the texts the saved queries, history and shortcuts build keys for', () => {
    const wanted = [
      ...['mine', 'shared', 'all'].map(s => `scope_${s}`),
      ...['ok', 'failed', 'refused', 'cancelled'].map(o => `outcome_${o}`),
      ...['run', 'runStatement', 'cancel', 'save', 'newTab', 'closeTab', 'gotoTab', 'format', 'explain', 'help'].map(s => `sc_${s}`),
    ];
    expect(wanted.filter(key => !(key in messages.saved.en))).toEqual([]);
  });
});
