import { describe, expect, it } from 'vitest';
import vaultMounts from './vaultMounts';

const PLURALS = ['summary', 'testFound', 'errTestsLimited'];
const keysOf = (lang: string) => Object.keys((vaultMounts as unknown as Record<string, Record<string, string>>)[lang]);

describe('vaultMounts plural forms', () => {
  it.each(PLURALS)('Russian has one, few, many and other of %s', base => {
    for (const form of ['one', 'few', 'many', 'other']) expect(keysOf('ru')).toContain(`${base}_${form}`);
  });
  it.each(PLURALS)('Romanian has one, few and other of %s, the last with "de"', base => {
    for (const form of ['one', 'few', 'other']) expect(keysOf('ro')).toContain(`${base}_${form}`);
    expect((vaultMounts as unknown as Record<string, Record<string, string>>).ro[`${base}_other`]).toMatch(/ de /);
  });
});
