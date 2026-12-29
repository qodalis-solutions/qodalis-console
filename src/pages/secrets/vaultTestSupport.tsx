// @vitest-environment jsdom
import { vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import SecretsPage from './SecretsPage';
import { I18nProvider } from '../../i18n';
import { json } from '../../test/fakes';

export const BASE = '/api/v1/qcli/secrets';

export const OVERVIEW = {
  total: 12,
  byType: { text: 5, login: 3, keyvalue: 1, json: 1, certificate: 1, file: 1 },
  byStatus: { ok: 8, due_soon: 2, overdue: 1, expired: 1 },
  unreadable: 1, neverUsed: 4, plainTextSettings: 2, mounts: [],
  key: { keySource: 'env', kid: 'k1', needsRekey: false },
};
export const STATUS = { backend: 'file', keySource: 'env', kid: 'k1', previousKids: [], unreadable: 1, needsRekey: 0, writable: true, plainTextSettings: 2 };
export const FOLDERS = [
  { path: 'prod', count: 5, explicit: true, description: 'Production' },
  { path: 'prod/db', count: 3, explicit: true, description: 'Databases' },
  { path: 'staging', count: 1 },
  { path: 'config:', count: 2, builtin: 'settings' },
  { path: 'connection:', count: 1, builtin: 'connections' },
];

export const item = (patch: Record<string, unknown> = {}) => ({
  name: 'prod/db/password', type: 'login', fields: ['username', 'password', 'url'], description: 'Main database', owner: null, managed: false, version: 3,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-27T10:00:00Z', rotatedAt: '2026-12-27T10:00:00Z', onExpiry: 'warn', status: 'ok', readable: true,
  lastUsedAt: '2026-12-28T08:00:00Z', usedBy: { settings: 1, connections: 1 }, ...patch,
});
export const ITEMS = [
  item(),
  item({ name: 'prod/api-key', type: 'text', fields: [], status: 'due_soon', expiresAt: '2027-01-05T00:00:00Z', description: '', usedBy: { settings: 0, connections: 0 }, lastUsedAt: undefined }),
  item({ name: 'staging/cert', type: 'certificate', fields: ['certificate', 'privateKey', 'chain', 'passphrase'], status: 'expired', expiresAt: '2026-12-01T00:00:00Z',
    certificate: { subject: 'CN=staging.example.com', issuer: 'CN=Example CA', notBefore: '2026-01-01T00:00:00Z', notAfter: '2026-12-01T00:00:00Z', fingerprint256: 'AB:CD:EF' } }),
  item({ name: 'logo.png', type: 'file', fields: ['content', 'fileName', 'contentType'], file: { fileName: 'logo.png', contentType: 'image/png', size: 2048 } }),
  item({ name: 'old.token', type: 'text', fields: [], readable: false, kid: 'k0', status: 'ok' }),
];
export const VERSIONS = [
  { version: 3, createdAt: '2026-12-27T10:00:00Z', createdBy: 'alice', comment: 'rotated for the audit', current: true, fields: ['username', 'password', 'url'], changedFields: ['password'], readable: true },
  { version: 2, createdAt: '2026-12-10T10:00:00Z', createdBy: 'bob', current: false, fields: ['username', 'password', 'url'], changedFields: ['url'], readable: true },
  { version: 1, createdAt: '2026-12-01T10:00:00Z', createdBy: 'alice', current: false, fields: ['username', 'password'], changedFields: ['username', 'password'], readable: false },
];

export interface Call { method: string; path: string; body?: unknown }
export let calls: Call[] = [];
export function serveVault(over: Record<string, (call: Call) => Response> = {}) {
  calls = [];
  const routes: Record<string, (call: Call) => Response> = {
    [`GET ${BASE}/overview`]: () => json(OVERVIEW),
    [`GET ${BASE}/status`]: () => json(STATUS),
    [`GET ${BASE}/folders`]: () => json(FOLDERS),
    [`GET ${BASE}`]: () => json({ items: ITEMS, total: 5 }),
    [`GET ${BASE}/prod/db/password`]: () => json({ ...item(), usedBy: [{ kind: 'setting', provider: 'mail', section: 'smtp', key: 'password' }, { kind: 'connection', connection: 'main' }] }),
    [`GET ${BASE}/prod/db/password/-/versions`]: () => json({ items: VERSIONS, total: 3 }),
    [`GET ${BASE}/prod/api-key`]: () => json({ ...ITEMS[1], usedBy: [] }),
    [`GET ${BASE}/staging/cert`]: () => json({ ...ITEMS[2], usedBy: [] }),
    [`GET ${BASE}/logo.png`]: () => json({ ...ITEMS[3], usedBy: [] }),
    ...over,
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const call: Call = { method: init?.method ?? 'GET', path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    calls.push(call);
    return routes[`${call.method} ${path.split('?')[0]}`]?.(call) ?? json({ error: 'not found' }, 404);
  }));
}
export const param = (call: Call, name: string) => new URL(call.path, 'http://x').searchParams.get(name);
export const listCalls = () => calls.filter(c => c.method === 'GET' && c.path.split('?')[0] === BASE);
export const callsTo = (method: string, path: string) => calls.filter(c => c.method === method && c.path.split('?')[0] === path);

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
export async function mountVault(path = '/secrets', ready: () => Promise<unknown> = () => screen.findByRole('tree')) {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/secrets" element={<SecretsPage />} /></Routes>
        <Where />
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
  await ready();
}
export const where = () => screen.getByTestId('where').textContent ?? '';

// ---- Part two of the vault, as the Node server answers it (cli-server-node d3c4d851) ----
export const PASSWORD_PATH = `${BASE}/prod/db/password`;
export const FOLDER_ROUTE = `${BASE}/folders`;
export const ACCESS = {
  inherit: true,
  rules: [
    { subject: { kind: 'group', id: 'ops', label: 'Operations' }, actions: ['use', 'read'], origin: { kind: 'folder', path: 'prod' } },
    { subject: { kind: 'user', id: 'alice' }, actions: ['reveal', 'write'], origin: { kind: 'secret', path: 'prod/db/password' } },
  ],
  effective: ['prod/db/password', 'prod/db', 'prod'],
};
export const USAGE_ROW = { kind: 'usage', at: '2026-12-28T08:00:00Z', consumer: 'plugin:mail', firstUsedAt: '2026-11-01T08:00:00Z', lastUsedAt: '2026-12-28T08:00:00Z', count: 42 };
export const ACTIVITY = {
  items: [
    USAGE_ROW,
    { ...USAGE_ROW, consumer: 'setting:mail/smtp/password', count: 7 },
    { ...USAGE_ROW, consumer: 'connection:main', count: 3 },
    { ...USAGE_ROW, consumer: 'flow:nightly', count: 1 },
    { kind: 'audit', at: '2026-12-27T10:00:00Z', event: 'secrets.rotate', actor: 'alice', details: 'prod/db/password v3: after the audit' },
  ],
  total: 5,
};
export const FOLDER_RECORD = {
  path: 'prod/db', description: 'Databases', count: 3, explicit: true,
  rules: [{ subject: { kind: 'user', id: 'alice' }, actions: ['use', 'read'] }],
  inherit: true,
  inherited: [{ subject: { kind: 'group', id: 'ops', label: 'Operations' }, actions: ['read'], origin: { kind: 'folder', path: 'prod' } }],
};
export const PROD_RECORD = { path: 'prod', description: 'Production', count: 5, explicit: true, rules: [{ subject: { kind: 'group', id: 'ops' }, actions: ['read'] }], inherit: true, inherited: [] };
export const ROOT_RECORD = { path: '', description: '', count: 12, rules: [{ subject: { kind: 'group', id: 'all' }, actions: ['use'] }], inherit: true, inherited: [] };
export const ENVIRONMENTS = { current: 'prod', known: ['dev', 'staging', 'prod'] };
export const noFolder = (path: string) => json({ error: `no folder ${path}`, code: 'not_found' }, 404);
/** The routes of a server with the folder records, access rules, activity, environments, import, export and restore. */
export function fullServer(extra: Record<string, (call: Call) => Response> = {}) {
  return {
    [`GET ${FOLDER_ROUTE}/probe`]: () => noFolder('probe'),
    [`GET ${FOLDER_ROUTE}/prod/db`]: () => json(FOLDER_RECORD),
    [`GET ${FOLDER_ROUTE}/prod`]: () => json(PROD_RECORD),
    [`GET ${FOLDER_ROUTE}/-/root`]: () => json(ROOT_RECORD),
    [`GET ${BASE}/environments`]: () => json(ENVIRONMENTS),
    [`GET ${PASSWORD_PATH}/-/access`]: () => json(ACCESS),
    [`GET ${PASSWORD_PATH}/-/activity`]: () => json(ACTIVITY),
    [`POST ${BASE}/import/preview`]: () => json({ items: [], counts: { create: 0, update: 0, same: 0, invalid: 0 } }),
    [`POST ${BASE}/restore/preview`]: () => json({ error: 'the file and the passphrase are required', code: 'invalid', fields: { passphrase: 'is required' } }, 400),
    ...extra,
  };
}

/**
 * The folder actions are one menu on the selected row (a "New folder" button stays above the tree). `folderMenu()` opens it and
 * lists its entries; `folderAction(name)` runs one.
 */
export const folderActionsButton = () => screen.queryByRole('button', { name: 'Folder actions' });
export function folderMenu(): string[] {
  const button = folderActionsButton();
  if (!button) return [];
  fireEvent.click(button);
  return screen.queryAllByRole('menuitem').map(item => item.textContent ?? '');
}
export function closeFolderMenu() {
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
}
export async function folderAction(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Folder actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}
