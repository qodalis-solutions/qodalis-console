import { describe, expect, it } from 'vitest';
import { addLanguage, registerMessages } from './messageRegistry';

describe('message registry', () => {
  it('puts a loaded language into the objects, in place', () => {
    const ns = registerMessages('a.ts#0', { en: { hi: 'Hi' } } as Record<string, unknown>);
    addLanguage('es', { 'a.ts#0': { hi: 'Hola' } });
    expect(ns.es).toEqual({ hi: 'Hola' });
  });

  it('gives a file that is evaluated after the language loaded its table at once', () => {
    addLanguage('fr', { 'late.ts#0': { hi: 'Salut' } });
    const ns = registerMessages('late.ts#0', { en: { hi: 'Hi' } } as Record<string, unknown>);
    expect(ns.fr).toEqual({ hi: 'Salut' });
  });

  it('leaves objects without a table for the language as they are (English is used for their keys)', () => {
    const ns = registerMessages('b.ts#0', { en: { hi: 'Hi' } } as Record<string, unknown>);
    addLanguage('de', { 'other.ts#0': { hi: 'Hallo' } });
    expect('de' in ns).toBe(false);
  });
});
