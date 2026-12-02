import { describe, expect, it } from 'vitest';
import { LOCALES } from '../locales';
import dependencies from './dependencies';

describe('dependencies messages', () => {
  const english = dependencies.en as Record<string, string>;
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

  it.each(LOCALES.map(l => l.code))('%s has every key with the same placeholders', code => {
    const messages = (dependencies as Record<string, Record<string, string> | undefined>)[code];
    expect(messages, code).toBeDefined();
    for (const [key, text] of Object.entries(english)) {
      expect(messages![key], `${code}.${key}`).toBeTruthy();
      expect(placeholders(messages![key]), `${code}.${key}`).toEqual(placeholders(text));
    }
    expect(Object.keys(messages!).sort()).toEqual(Object.keys(english).sort());
  });
});
