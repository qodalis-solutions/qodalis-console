import { describe, expect, it } from 'vitest';
import type { KitApi } from './connections/api';
import { createConnection, testConnection, updateConnection } from './connections/api';
import {
  createSecretFolder, createSecretMount, exportSecrets, previewImport, previewRestore, putSecret, putSecretFolder, renameSecretFolder, rotateSecret, runImport,
  runRestore, setSecretRules, testSecretMountDraft, updateSecretMount,
} from './secrets/api';

/**
 * The server refuses a key a route does not take (400 `invalid`, `fields.<key>`), so a body with a stray key (a field read back from
 * an answer, a leftover of a form) would break a call that used to work. Each call here is given a body with a `stray` key on top of
 * what it takes and must send exactly the keys of the server's list (cli-server-node: `refuseUnknownKeys`).
 */
const STRAY = { stray: 1, origin: 'stored', version: 3 };

function recorder() {
  const sent: { method: string; url: string; body: Record<string, unknown> | undefined }[] = [];
  const record = (method: string) => async (url: string, body?: unknown) => {
    sent.push({ method, url, body: body as Record<string, unknown> | undefined });
    return {} as never;
  };
  const api = { get: record('GET'), post: record('POST'), put: record('PUT'), del: record('DELETE') } as unknown as KitApi;
  const keys = () => Object.keys(sent.at(-1)?.body ?? {}).sort();
  return { api, keys, last: () => sent.at(-1)! };
}
const s = (...k: string[]) => k.sort();
const any = <T,>(body: object) => ({ ...body, ...STRAY }) as unknown as T;

describe('secrets: the keys each call sends', () => {
  it('PUT /{name}', async () => {
    const r = recorder();
    await putSecret(r.api, 'a/b', any({ value: 'v', fields: {}, type: 'text', description: 'd', owner: null, expiresAt: null, rotateEveryDays: 3, onExpiry: 'warn', comment: 'c', expectedVersion: 1 }));
    expect(r.keys()).toEqual(s('value', 'fields', 'type', 'description', 'owner', 'expiresAt', 'rotateEveryDays', 'onExpiry', 'comment', 'expectedVersion'));
  });
  it('POST /{name}/-/rotate', async () => {
    const r = recorder();
    await rotateSecret(r.api, 'a/b', any({ generate: { kind: 'password' }, value: 'v', field: 'f', comment: 'c' }));
    expect(r.keys()).toEqual(s('generate', 'value', 'field', 'comment'));
  });
  it('PUT /{name}/-/rules', async () => {
    const r = recorder();
    await setSecretRules(r.api, 'a/b', any({ rules: [{ subject: { kind: 'group', id: 'g', label: 'Group' }, actions: ['use'] }], inherit: true }));
    expect(r.keys()).toEqual(s('rules', 'inherit'));
  });
  it('a rule sends its subject as kind and id only, never the label the server resolved', async () => {
    const r = recorder();
    await setSecretRules(r.api, 'a/b', { rules: [{ subject: { kind: 'group', id: 'g', label: 'Group' }, actions: ['use'] }], inherit: true });
    expect(r.last().body).toEqual({ rules: [{ subject: { kind: 'group', id: 'g' }, actions: ['use'] }], inherit: true });
  });
  it('POST /folders and PUT /folders/{path}', async () => {
    const r = recorder();
    await createSecretFolder(r.api, 'f', 'd');
    expect(r.keys()).toEqual(s('path', 'description'));
    await putSecretFolder(r.api, 'f', any({ description: 'd', rules: [], inherit: true }));
    expect(r.keys()).toEqual(s('description', 'rules', 'inherit'));
  });
  it('POST /folders/{path}/-/rename', async () => {
    const r = recorder();
    await renameSecretFolder(r.api, 'f', 'g');
    expect(r.last().body).toEqual({ to: 'g' });
  });
  it('POST /import/preview and /import', async () => {
    const r = recorder();
    const request = { format: 'env', content: 'A=1', folder: 'f', env: 'dev', type: 'keyvalue', name: 'n', keepNames: true };
    await previewImport(r.api, any(request));
    expect(r.keys()).toEqual(s('format', 'content', 'folder', 'env', 'type', 'name', 'keepNames'));
    await runImport(r.api, any({ ...request, names: ['a'], comment: 'c' }));
    expect(r.keys()).toEqual(s('format', 'content', 'folder', 'env', 'type', 'name', 'keepNames', 'names', 'comment'));
  });
  it('POST /export', async () => {
    const r = recorder();
    await exportSecrets(r.api, any({ paths: ['a'], passphrase: 'p', history: true }));
    expect(r.keys()).toEqual(s('paths', 'passphrase', 'history'));
  });
  it('POST /restore/preview and /restore', async () => {
    const r = recorder();
    await previewRestore(r.api, any({ file: 'f', passphrase: 'p' }));
    expect(r.keys()).toEqual(s('file', 'passphrase'));
    await runRestore(r.api, any({ file: 'f', passphrase: 'p', names: ['a'], comment: 'c' }));
    expect(r.keys()).toEqual(s('file', 'passphrase', 'names', 'comment'));
  });
  it('POST, PUT and the draft test of a mount', async () => {
    const r = recorder();
    await createSecretMount(r.api, any({ path: 'm', backend: 'b', description: 'd', settings: {}, refreshSeconds: 1, maxStaleSeconds: 2, readOnly: true, id: 'm' }));
    expect(r.keys()).toEqual(s('path', 'backend', 'description', 'settings', 'refreshSeconds', 'maxStaleSeconds', 'readOnly', 'id'));
    await updateSecretMount(r.api, 'm', any({ description: 'd', settings: {}, refreshSeconds: 1, maxStaleSeconds: 2, readOnly: true, expectedVersion: 1, path: 'x', backend: 'y' }));
    expect(r.keys()).toEqual(s('description', 'settings', 'refreshSeconds', 'maxStaleSeconds', 'readOnly', 'expectedVersion'));
    await testSecretMountDraft(r.api, any({ backend: 'b', settings: {}, id: 'm' }));
    expect(r.keys()).toEqual(s('backend', 'settings', 'id'));
  });
});

describe('connections: the keys each call sends', () => {
  it('POST, PUT and the unsaved test', async () => {
    const r = recorder();
    await createConnection(r.api, any({ name: 'n', type: 't', description: 'd', settings: {}, default: true, kind: 'sql', secrets: {} }));
    expect(r.keys()).toEqual(s('name', 'type', 'description', 'settings', 'default'));
    await updateConnection(r.api, 'n', any({ description: 'd', settings: {}, expectedVersion: 1, name: 'n', type: 't' }));
    expect(r.keys()).toEqual(s('description', 'settings', 'expectedVersion'));
    await testConnection(r.api, any({ type: 't', settings: {}, name: 'n' }));
    expect(r.keys()).toEqual(s('type', 'settings', 'name'));
  });
});
