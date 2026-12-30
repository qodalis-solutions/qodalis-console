import { describe, expect, it } from 'vitest';
import { LOCALES } from '@qodalis/console-kit';
import { messages } from './messages';

const en = messages.ai.en as Record<string, string>;
const table = (code: string) => (messages.ai as unknown as Record<string, Record<string, string>>)[code];
const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('assistant messages', () => {
  it('every message key exists in all 11 languages with the same placeholders', () => {
    expect(LOCALES).toHaveLength(11);
    const base = (key: string) => key.replace(/_(zero|one|two|few|many)$/, '');
    const isPlural = (key: string) => /_(zero|one|two|few|many|other)$/.test(key);
    for (const { code } of LOCALES) {
      const texts = table(code);
      expect(Object.keys(en).filter(key => !texts[key] && !/_(zero|one|two|few|many)$/.test(key)), `${code} lacks`).toEqual([]);
      expect(Object.keys(texts).filter(key => !(key in en) && !(isPlural(key) && base(key) + '_other' in en)), `${code} extra`).toEqual([]);
      for (const [key, text] of Object.entries(texts)) {
        const source = key in en ? en[key] : en[base(key) + '_other'];
        expect(names(text), `${code} ${key}`).toEqual(names(source));
      }
    }
  });

  it('translates for real: no language but English repeats the English text of a sentence', () => {
    for (const { code } of LOCALES) {
      if (code === 'en') continue;
      const same = Object.entries(en).filter(([key, text]) => text.length > 20 && table(code)[key] === text);
      expect(same.map(([key]) => key), code).toEqual([]);
    }
  });

  it('never says dashboard, and never names a provider or a model', () => {
    for (const { code } of LOCALES) {
      const all = Object.values(table(code));
      expect(all.filter(text => /dashboard/i.test(text)), code).toEqual([]);
      expect(all.filter(text => /anthropic|openai|ollama|claude|gpt|gemini|mistral/i.test(text)), code).toEqual([]);
    }
  });
});
