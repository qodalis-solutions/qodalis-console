import { describe, expect, it } from 'vitest';
import { createManagedSource, testManagedSource, updateManagedSource, type Fetch } from './api';

/** The sources routes refuse a key they do not take (400 `invalid`): a source read back from the list has `origin`, `state`, `version`, `message`. */
function recorder() {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init?.body)) });
    return new Response('{}', { status: 200 });
  }) as unknown as Fetch;
  return { fetch, keys: () => Object.keys(sent.at(-1)!.body).sort() };
}
const s = (...k: string[]) => k.sort();
const listed = { name: 'n', description: 'd', type: 't', connection: 'c', readOnly: true, timeoutMs: 1, maxRows: 2, masking: 'strict', maskColumns: [], dropColumns: [], allowedObjects: [], requiredPermissions: [], exportPermissions: [], audit: true, origin: 'stored', state: 'ready', message: 'm', version: 4 } as never;

describe('data explorer sources: the keys each call sends', () => {
  it('create and update send what a source takes, and update the expected version', async () => {
    const r = recorder();
    await createManagedSource(r.fetch, listed);
    expect(r.keys()).toEqual(s('name', 'description', 'type', 'connection', 'readOnly', 'timeoutMs', 'maxRows', 'masking', 'maskColumns', 'dropColumns', 'allowedObjects', 'requiredPermissions', 'exportPermissions', 'audit'));
    await updateManagedSource(r.fetch, 'n', { ...(listed as object), expectedVersion: 4 } as never);
    expect(r.keys()).toEqual(s('name', 'description', 'type', 'connection', 'readOnly', 'timeoutMs', 'maxRows', 'masking', 'maskColumns', 'dropColumns', 'allowedObjects', 'requiredPermissions', 'exportPermissions', 'audit', 'expectedVersion'));
  });
  it('the unsaved test sends the connection and the type', async () => {
    const r = recorder();
    await testManagedSource(r.fetch, { connection: 'c', type: 't', origin: 'stored' } as never);
    expect(r.keys()).toEqual(s('connection', 'type'));
  });
});
