import { describe, expect, it } from 'vitest';
import type { ExtensionApi } from '@qodalis/console-kit';
import { loadDatabaseChoices } from './blockChoices';

const api = (answer: unknown): ExtensionApi => ({ get: async () => answer }) as unknown as ExtensionApi;
const ask = (answer: unknown, q = '') => loadDatabaseChoices({ q, api: api(answer), values: {} });

describe('the database picker (older servers, no choices in the schema)', () => {
  const rows = [{ name: 'main', dialect: 'postgres' }, { name: 'audit', dialect: 'sqlite' }];
  it('reads the Node server\u2019s { databases }', async () => {
    expect(await ask({ databases: rows })).toEqual([{ value: 'main', label: 'main', description: 'postgres' }, { value: 'audit', label: 'audit', description: 'sqlite' }]);
  });
  it('reads a bare array and { items }', async () => {
    expect((await ask(rows)).map(c => c.value)).toEqual(['main', 'audit']);
    expect((await ask({ items: rows })).map(c => c.value)).toEqual(['main', 'audit']);
  });
  it('searches by the typed text', async () => {
    expect((await ask({ databases: rows }, 'aud')).map(c => c.value)).toEqual(['audit']);
  });
});
