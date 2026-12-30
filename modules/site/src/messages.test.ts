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

describe('the site messages', () => {
  it('has the namespace with the 11 languages', () => {
    expect(NAMESPACES).toEqual(['site']);
    for (const { code } of LOCALES) expect(Object.keys(table('site', code)).length, code).toBeGreaterThan(0);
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

  it('has a text for every block, field and option of the catalogue', async () => {
    const { catalog } = await import('@qodalis/site-engine');
    const missing: string[] = [];
    const walk = (type: string, fields: typeof catalog.blocks[number]['fields'], prefix: string) => {
      for (const f of fields) {
        if (!(`field.${prefix}${f.name}` in messages.site.en)) missing.push(`field.${prefix}${f.name}`);
        for (const o of f.options ?? []) if (!(`option.${prefix}${f.name}.${o.value}` in messages.site.en)) missing.push(`option.${prefix}${f.name}.${o.value}`);
        if (f.itemFields) walk(type, f.itemFields, `${prefix}${f.name}.`);
      }
    };
    for (const b of catalog.blocks) {
      if (!(`block.${b.type}` in messages.site.en)) missing.push(`block.${b.type}`);
      walk(b.type, b.fields, `${b.type}.`);
    }
    expect(missing).toEqual([]);
  });
});
