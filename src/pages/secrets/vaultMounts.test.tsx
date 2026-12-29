// @vitest-environment jsdom
// Connected vaults (spec 1b.8, 1b.10). Built against MOCKS shaped as cli-server-node 728a1369 answers (secrets-mounts-api.test.ts):
// the demo server on port 8047 has no mount routes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, FOLDERS, ITEMS, OVERVIEW, callsTo, calls, fullServer, mountVault, param, serveVault, where, type Call } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const BACKENDS_ROUTE = `${BASE}/-/backends`;
const MOUNTS_ROUTE = `${BASE}/-/mounts`;
const TOKEN = 'hvs.CAESIPrivateToken-0123456789';

/** What `GET /-/backends` answers: the server's `fieldData` (key, label, description, type, default, validation, placeholder, advanced). */
const HASHICORP = {
  id: 'hashicorp', title: 'HashiCorp Vault', description: 'KV version 2 or 1, token or AppRole',
  capabilities: { write: true, versions: true, list: true },
  fields: [
    { key: 'address', label: 'Address', description: 'The Vault server', type: 'string', default: '', validation: { required: true, max: 500 }, placeholder: 'https://vault.example.com:8200', endpoint: true },
    { key: 'namespace', label: 'Namespace', description: 'A Vault Enterprise namespace', type: 'string', default: '', validation: { max: 200 }, advanced: true },
    { key: 'auth', label: 'Authentication', description: 'A token, or an AppRole', type: 'enum', default: 'token', validation: { options: ['token', 'approle'] } },
    { key: 'token', label: 'Token', description: 'A Vault token', type: 'secret', default: null, validation: {}, visibleWhen: { key: 'auth', equals: 'token' } },
    { key: 'roleId', label: 'Role id', description: 'The role id of the AppRole', type: 'string', default: '', validation: {}, visibleWhen: { key: 'auth', equals: 'approle' } },
    { key: 'skipTlsVerify', label: 'Skip TLS verification', description: 'For a test Vault only', type: 'boolean', default: false, validation: {}, advanced: true, endpoint: true },
  ],
};
const AWS = {
  id: 'aws', title: 'AWS Secrets Manager', capabilities: { write: true, versions: true, list: true },
  fields: [{ key: 'region', label: 'Region', type: 'string', default: '', validation: { required: true, max: 40 } }, { key: 'secretAccessKey', label: 'Secret access key', type: 'secret', default: null, validation: {} }],
};
const AZURE = {
  id: 'azure', title: 'Azure Key Vault', capabilities: { write: true, versions: false, list: true },
  fields: [{ key: 'vaultUrl', label: 'Vault URL', type: 'string', default: '', validation: { required: true } }, { key: 'clientSecret', label: 'Client secret', type: 'secret', default: null, validation: {} }],
};
const BACKENDS = [HASHICORP, AWS, AZURE];

const mount = (patch: Record<string, unknown> = {}) => ({
  id: 'prod', path: 'vault/prod', backend: 'hashicorp', backendTitle: 'HashiCorp Vault', description: 'Production vault', origin: 'stored',
  settings: { address: 'https://v.example', auth: 'token', namespace: '', skipTlsVerify: false, roleId: '' }, secrets: { token: { isSet: true } },
  refreshSeconds: 300, maxStaleSeconds: 86400, writable: true, readOnly: false, state: 'ok', lastRefreshAt: '2026-12-29T09:00:00Z', lastAttemptAt: '2026-12-29T09:00:00Z',
  count: 12, skipped: 2, capabilities: HASHICORP.capabilities, version: 3, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', ...patch,
});
const PROD = mount();
const STALE = mount({ id: 'eu', path: 'vault/eu', backend: 'aws', backendTitle: 'AWS Secrets Manager', state: 'stale', readOnly: true, writable: false, count: 4, skipped: 0, lastError: 'ThrottlingException: rate exceeded', settings: { region: 'eu-north-1' }, secrets: { secretAccessKey: { isSet: true } }, capabilities: AWS.capabilities, version: 1 });
const FAILED = mount({ id: 'az', path: 'vault/az', backend: 'azure', backendTitle: 'Azure Key Vault', state: 'error', count: 0, skipped: 0, lastError: 'the client secret has expired', settings: { vaultUrl: 'https://kv.vault.azure.net' }, secrets: { clientSecret: { isSet: true } }, capabilities: AZURE.capabilities, version: 2 });
const CODE = mount({ id: 'fromcode', path: 'codevault', origin: 'code', state: 'pending', count: 0, skipped: 0, version: 1 });
const MOUNTS = [CODE, FAILED, STALE, PROD];

const SUMMARIES = [
  { id: 'prod', path: 'vault/prod', backend: 'hashicorp', state: 'ok', count: 12, lastRefreshAt: '2026-12-29T09:00:00Z' },
  { id: 'eu', path: 'vault/eu', backend: 'aws', state: 'stale', count: 4, stale: true },
];
const vaultServer = (extra: Record<string, (call: Call) => Response> = {}, backends: unknown = BACKENDS) => ({
  [`GET ${BACKENDS_ROUTE}`]: () => json(backends),
  [`GET ${MOUNTS_ROUTE}`]: () => json({ items: MOUNTS, total: MOUNTS.length }),
  [`GET ${BASE}/overview`]: () => json({ ...OVERVIEW, mounts: SUMMARIES }),
  [`GET ${BASE}/folders`]: () => json([...FOLDERS, { path: 'vault/prod', count: 12, mount: 'prod' }, { path: 'vault/eu', count: 4, mount: 'eu' }]),
  ...extra,
});

describe('Connect a vault: when it is offered', () => {
  it('is absent on a server without the mount routes (404), with no hint and no Connected vaults view', async () => {
    serveVault();
    await mountVault();
    expect(callsTo('GET', BACKENDS_ROUTE)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Connect a vault' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Connected vaults' })).toBeNull();
    expect(screen.queryByText(/Plugin store/)).toBeNull();
  });

  it('is absent when the route exists but lists no backend, and says to install a backend plugin from the Plugin store', async () => {
    serveVault(vaultServer({}, []));
    await mountVault();
    expect(screen.queryByRole('button', { name: 'Connect a vault' })).toBeNull();
    expect(await screen.findByText(/Install a backend plugin.*Plugin store/)).toBeTruthy();
  });

  it('is offered with secrets:admin; without it the vaults can be read but not connected', async () => {
    serveVault(vaultServer());
    await mountVault();
    expect(await screen.findByRole('button', { name: 'Connect a vault' })).toBeTruthy();
    cleanup();
    permissions = ['secrets:read', 'secrets:write'];
    serveVault(vaultServer());
    await mountVault();
    expect(await screen.findByRole('tab', { name: 'Connected vaults' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect a vault' })).toBeNull();
  });

  it('says how many vaults are connected and how many are stale or failing (the overview feeds it)', async () => {
    serveVault(vaultServer());
    await mountVault();
    expect(await screen.findByText('2 vaults connected, 1 stale')).toBeTruthy();
    cleanup();
    serveVault(vaultServer({ [`GET ${BASE}/overview`]: () => json({ ...OVERVIEW, mounts: [...SUMMARIES, { id: 'az', path: 'vault/az', backend: 'azure', state: 'error', count: 0 }] }) }));
    await mountVault();
    expect(await screen.findByText('3 vaults connected, 1 stale, 1 with an error')).toBeTruthy();
  });
});

describe('Connect a vault: the dialog', () => {
  // The dialog changes from the cards to the form: its element is asked for again each time
  const dlg = () => screen.getByRole('dialog', { name: 'Connect a vault' });
  const open = async (routes: Record<string, (call: Call) => Response> = {}) => {
    serveVault(vaultServer(routes));
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect a vault' }));
    return screen.findByRole('dialog', { name: 'Connect a vault' });
  };
  const pick = async (title = 'HashiCorp Vault') => { fireEvent.click(within(dlg()).getByRole('button', { name: new RegExp(`^${title}`) })); await within(dlg()).findByLabelText(/^Folder path/); };
  const fill = () => {
    fireEvent.change(within(dlg()).getByLabelText(/^Folder path/), { target: { value: 'vault/prod' } });
    fireEvent.change(within(dlg()).getByLabelText(/^Address/), { target: { value: 'https://v.example' } });
    // A credential is set through the secret input: "Set", then the value; it is never shown again
    const set = within(dlg()).queryByRole('button', { name: 'Set' });
    if (set) fireEvent.click(set);
    fireEvent.change(within(dlg()).getByLabelText(/^Token/), { target: { value: TOKEN } });
  };

  it('offers the server\'s backends as cards drawn from their title and description', async () => {
    await open();
    for (const title of ['HashiCorp Vault', 'AWS Secrets Manager', 'Azure Key Vault']) expect(within(dlg()).getByRole('button', { name: new RegExp(`^${title}`) })).toBeTruthy();
    expect(within(dlg()).getByText('KV version 2 or 1, token or AppRole')).toBeTruthy();
  });

  it('shows the backend\'s fields: credentials in a secret input, advanced fields collapsed, fields hidden by visibleWhen; Connect stays disabled until valid', async () => {
    await open();
    await pick();
    const connect = within(dlg()).getByRole('button', { name: 'Connect' }) as HTMLButtonElement;
    expect(connect.disabled).toBe(true);
    expect(within(dlg()).queryByLabelText(/^Namespace/)).toBeNull();
    expect(within(dlg()).queryByLabelText(/^Role id/)).toBeNull();
    expect(within(dlg()).getByText('Not set')).toBeTruthy();
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Set' }));
    expect((within(dlg()).getByLabelText(/^Token/) as HTMLInputElement).type).toBe('password');
    fireEvent.click(within(dlg()).getByRole('button', { name: /Advanced/ }));
    expect(within(dlg()).getByLabelText(/^Namespace/)).toBeTruthy();
    expect(within(dlg()).getByRole('switch', { name: 'Skip TLS verification' })).toBeTruthy();
    fill();
    expect(connect.disabled).toBe(false);
    // The refresh interval is at least 30 seconds
    const refresh = within(dlg()).getByLabelText(/^Refresh every/) as HTMLInputElement;
    expect(refresh.value).toBe('300');
    fireEvent.change(refresh, { target: { value: '10' } });
    expect(connect.disabled).toBe(true);
    fireEvent.change(refresh, { target: { value: '60' } });
    expect(connect.disabled).toBe(false);
    // Another authentication shows its own fields
    await chooseOption('Authentication', 'approle');
    expect(within(dlg()).getByLabelText(/^Role id/)).toBeTruthy();
    expect(within(dlg()).queryByLabelText(/^Token/)).toBeNull();
  });

  it('tests before saving: posts the unsaved settings, shows the message, the version, the number of secrets and the latency; nothing is saved and no credential is in a URL', async () => {
    await open({ [`POST ${MOUNTS_ROUTE}/test`]: () => json({ ok: true, serverVersion: '1.15.2', secrets: 7, latencyMs: 31 }) });
    await pick();
    fill();
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Test' }));
    const panel = await within(dlg()).findByTestId('test-result');
    expect(panel.getAttribute('data-outcome')).toBe('passed');
    expect(panel.textContent).toContain('1.15.2');
    expect(panel.textContent).toContain('31');
    expect(within(dlg()).getByText('7 secrets found')).toBeTruthy();
    const tests = callsTo('POST', `${MOUNTS_ROUTE}/test`);
    expect(tests).toHaveLength(1);
    expect(tests[0].body).toEqual({ backend: 'hashicorp', settings: { address: 'https://v.example', auth: 'token', token: TOKEN } });
    expect(callsTo('POST', MOUNTS_ROUTE)).toHaveLength(0);
    expect(calls.filter(c => c.path.includes(TOKEN))).toHaveLength(0);
    // Changing anything drops the result: it belongs to the values it was run with
    fireEvent.change(within(dlg()).getByLabelText(/^Address/), { target: { value: 'https://other.example' } });
    expect(within(dlg()).queryByTestId('test-result')).toBeNull();
  });

  it('shows a failed test with the server\'s message and, on 429, when to try again', async () => {
    let answer = () => json({ ok: false, message: 'permission denied', latencyMs: 12 });
    await open({ [`POST ${MOUNTS_ROUTE}/test`]: () => answer() });
    await pick();
    fill();
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Test' }));
    const failed = await within(dlg()).findByTestId('test-result');
    expect(failed.getAttribute('data-outcome')).toBe('failed');
    expect(failed.textContent).toContain('permission denied');
    answer = () => json({ error: 'too many tests: try again in a minute', code: 'rate_limited', retryAfterSeconds: 42 }, 429);
    fireEvent.change(within(dlg()).getByLabelText(/^Address/), { target: { value: 'https://v2.example' } });
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Test' }));
    expect(await within(dlg()).findByText(/Try again in 42 seconds/)).toBeTruthy();
  });

  it('saves: posts the path, the backend, the settings (the credential as given), the refresh interval and read-only; the vault list and the header refresh', async () => {
    const created = mount({ id: 'vault-new', path: 'vault/new' });
    await open({ [`POST ${MOUNTS_ROUTE}`]: () => json(created, 201) });
    await pick();
    fill();
    fireEvent.change(within(dlg()).getByLabelText('Description'), { target: { value: 'Production vault' } });
    fireEvent.click(within(dlg()).getByRole('switch', { name: 'Read-only' }));
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(callsTo('POST', MOUNTS_ROUTE)).toHaveLength(1));
    expect(callsTo('POST', MOUNTS_ROUTE)[0].body).toEqual({
      path: 'vault/prod', backend: 'hashicorp', description: 'Production vault', settings: { address: 'https://v.example', auth: 'token', token: TOKEN }, refreshSeconds: 300, readOnly: true,
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Connect a vault' })).toBeNull());
    expect(calls.filter(c => c.path.includes(TOKEN))).toHaveLength(0);
    expect(callsTo('GET', `${BASE}/overview`).length).toBeGreaterThan(1);
  });

  it('shows the server\'s refusals where they belong: a field problem under the field, an overlap or a non-empty folder as a translated message', async () => {
    let answer: () => Response = () => json({ error: 'invalid mount', code: 'invalid', fields: { address: 'is not a URL' } }, 400);
    await open({ [`POST ${MOUNTS_ROUTE}`]: () => answer() });
    await pick();
    fill();
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Connect' }));
    expect(await within(dlg()).findByText('is not a URL')).toBeTruthy();
    answer = () => json({ error: 'the path vault/prod overlaps the mount x (vault/x): mounts do not nest', code: 'overlaps' }, 409);
    fireEvent.change(within(dlg()).getByLabelText(/^Address/), { target: { value: 'https://v.example/2' } });
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Connect' }));
    expect(await within(dlg()).findByText(/overlaps another vault/)).toBeTruthy();
    answer = () => json({ error: 'the folder vault/prod already holds secrets of the vault', code: 'not_empty' }, 409);
    fireEvent.change(within(dlg()).getByLabelText(/^Address/), { target: { value: 'https://v.example/3' } });
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Connect' }));
    expect(await within(dlg()).findByText(/already holds secrets/)).toBeTruthy();
  });
});

describe('Connected vaults: the list', () => {
  const view = (extra: Record<string, (call: Call) => Response> = {}, path = '/secrets?view=vaults') => { serveVault(vaultServer(extra)); return mountVault(path, () => screen.findByRole('tab', { name: 'Connected vaults' })); };
  const rowOf = (path: string) => screen.getByText(path).closest('tr') as HTMLElement;

  it('is a view of the page (the URL says which) and lists path, backend, state, counts, last refresh, access and origin', async () => {
    await view();
    const prod = rowOf('vault/prod');
    expect(within(prod).getByText('HashiCorp Vault')).toBeTruthy();
    expect(within(prod).getByText('Ready')).toBeTruthy();
    expect(within(prod).getByText('12')).toBeTruthy();
    expect(within(prod).getByText(/2 skipped/)).toBeTruthy();
    expect(within(prod).getByText('Writable')).toBeTruthy();
    expect(within(prod).getByText('Stored here')).toBeTruthy();
    expect(within(rowOf('vault/eu')).getByText('Read-only')).toBeTruthy();
    expect(within(rowOf('codevault')).getByText('Declared in code')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Secrets' }));
    await waitFor(() => expect(where()).not.toContain('view=vaults'));
  });

  it('gives each state a clear badge and shows the last error', async () => {
    await view();
    expect(within(rowOf('vault/eu')).getByText('Stale')).toBeTruthy();
    expect(within(rowOf('vault/eu')).getByText(/ThrottlingException: rate exceeded/)).toBeTruthy();
    expect(within(rowOf('vault/az')).getByText('Error')).toBeTruthy();
    expect(within(rowOf('vault/az')).getByText(/the client secret has expired/)).toBeTruthy();
    expect(within(rowOf('codevault')).getByText('Not read yet')).toBeTruthy();
  });

  it('is paginated, the page and the size in the URL (mpage, msize), asked of the server', async () => {
    await view({}, '/secrets?view=vaults&mpage=2&msize=50');
    await screen.findByText('vault/prod');
    const call = callsTo('GET', MOUNTS_ROUTE)[0];
    expect(param(call, 'page')).toBe('2');
    expect(param(call, 'size')).toBe('50');
  });

  it('says what a vault is for when none is connected', async () => {
    await view({ [`GET ${MOUNTS_ROUTE}`]: () => json({ items: [], total: 0 }) });
    expect(await screen.findByText(/No vault is connected yet/)).toBeTruthy();
  });

  it('tests a saved vault and shows the answer', async () => {
    await view({ [`POST ${MOUNTS_ROUTE}/prod/test`]: () => json({ ok: true, serverVersion: '1.15.2', secrets: 12, latencyMs: 20 }) });
    fireEvent.click(within(rowOf('vault/prod')).getByRole('button', { name: 'Test vault/prod' }));
    expect(await screen.findByText(/12 secrets found/)).toBeTruthy();
    expect(callsTo('POST', `${MOUNTS_ROUTE}/prod/test`)).toHaveLength(1);
  });

  it('refreshes a vault now and lists the new state', async () => {
    await view({ [`POST ${MOUNTS_ROUTE}/eu/refresh`]: () => json({ ...STALE, state: 'ok', lastError: undefined }) });
    fireEvent.click(within(rowOf('vault/eu')).getByRole('button', { name: 'Refresh vault/eu now' }));
    await waitFor(() => expect(callsTo('POST', `${MOUNTS_ROUTE}/eu/refresh`)).toHaveLength(1));
    await waitFor(() => expect(callsTo('GET', MOUNTS_ROUTE).length).toBeGreaterThan(1));
  });

  it('edits with the version it read; the credential stays unless a new one is typed; a conflict says it was changed meanwhile', async () => {
    let answer: () => Response = () => json(mount({ description: 'EU', version: 4 }));
    await view({ [`PUT ${MOUNTS_ROUTE}/prod`]: () => answer() });
    fireEvent.click(within(rowOf('vault/prod')).getByRole('button', { name: 'Edit vault/prod' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit vault/prod' });
    expect((within(dialog).getByLabelText(/^Address/) as HTMLInputElement).value).toBe('https://v.example');
    expect((within(dialog).getByLabelText(/^Folder path/) as HTMLInputElement).disabled).toBe(true);
    // The credential is never shown again
    expect(dialog.textContent).not.toContain(TOKEN);
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'EU' } });
    expect(save.disabled).toBe(false);
    answer = () => json({ error: 'the mount prod was changed meanwhile', code: 'version_conflict' }, 409);
    fireEvent.click(save);
    expect(await within(dialog).findByText(/changed meanwhile/)).toBeTruthy();
    expect(callsTo('PUT', `${MOUNTS_ROUTE}/prod`)[0].body).toEqual(expect.objectContaining({ expectedVersion: 3, description: 'EU' }));
    expect((callsTo('PUT', `${MOUNTS_ROUTE}/prod`)[0].body as { settings: object }).settings).not.toHaveProperty('token');
  });

  it('cannot edit or remove a vault declared in code: both are disabled and say why; testing and refreshing still work', async () => {
    await view();
    const row = rowOf('codevault');
    const edit = within(row).getByRole('button', { name: 'Edit codevault' }) as HTMLButtonElement;
    const remove = within(row).getByRole('button', { name: 'Remove codevault' }) as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    expect(remove.disabled).toBe(true);
    expect(edit.title).toMatch(/declared in code/);
    expect((within(row).getByRole('button', { name: 'Test codevault' }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(row).getByRole('button', { name: 'Refresh codevault now' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('removes after a confirmation that says the secrets leave this server and the external vault is untouched', async () => {
    await view({ [`DELETE ${MOUNTS_ROUTE}/prod`]: () => json({ deleted: true }) });
    fireEvent.click(within(rowOf('vault/prod')).getByRole('button', { name: 'Remove vault/prod' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove vault/prod?' });
    expect(dialog.textContent).toMatch(/disappear from this server/);
    expect(dialog.textContent).toMatch(/untouched in the external vault/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(callsTo('DELETE', `${MOUNTS_ROUTE}/prod`)).toHaveLength(1));
  });

  it('hides the row actions that change anything without secrets:admin', async () => {
    permissions = ['secrets:read'];
    await view();
    const row = rowOf('vault/prod');
    for (const name of ['Test vault/prod', 'Refresh vault/prod now', 'Edit vault/prod', 'Remove vault/prod']) expect(within(row).queryByRole('button', { name })).toBeNull();
  });
});

describe('Mounted folders and secrets', () => {
  const MOUNTED_ITEMS = [
    { ...ITEMS[0], name: 'vault/prod/db/password', mount: 'prod' },
    { ...ITEMS[1], name: 'vault/eu/api', mount: 'eu', mountReadOnly: true, stale: true },
    { ...ITEMS[1], name: 'vault/eu/old', mount: 'eu', mountReadOnly: true, missing: true },
    ITEMS[4],
  ];
  const listWith = { [`GET ${BASE}`]: () => json({ items: MOUNTED_ITEMS, total: 4 }) };

  it('marks a mounted folder in the tree with its backend and state', async () => {
    serveVault(vaultServer(listWith));
    await mountVault('/secrets?folder=vault%2Fprod');
    expect(await screen.findByTitle('HashiCorp Vault · Ready')).toBeTruthy();
    expect(screen.getByTitle('AWS Secrets Manager · Stale')).toBeTruthy();
  });

  it('marks a mounted secret "from <backend>" with a Stale or Missing badge', async () => {
    serveVault(vaultServer(listWith));
    await mountVault();
    const row = (leaf: string) => screen.getByRole('button', { name: leaf }).closest('tr') as HTMLElement;
    await screen.findByRole('button', { name: 'password' });
    expect(within(row('password')).getByText('from HashiCorp Vault')).toBeTruthy();
    expect(within(row('api')).getByText('from AWS Secrets Manager')).toBeTruthy();
    expect(within(row('api')).getByText('Stale')).toBeTruthy();
    expect(within(row('old')).getByText('Missing')).toBeTruthy();
    expect(within(row('old.token')).queryByText(/^from /)).toBeNull();
  });

  it('a read-only mounted secret cannot be edited, rotated or deleted, and says why; its rules and version deletes are not offered', async () => {
    const eu = { ...MOUNTED_ITEMS[1], usedBy: [] };
    serveVault(vaultServer({
      ...listWith,
      [`GET ${BASE}/vault/eu/api`]: () => json(eu),
      [`GET ${MOUNTS_ROUTE}/eu`]: () => json(STALE),
      [`GET ${BASE}/vault/eu/api/-/versions`]: () => json({ items: [{ version: 2, createdAt: '2026-12-27T10:00:00Z', current: true, fields: [], changedFields: [], readable: true }, { version: 1, createdAt: '2026-12-01T10:00:00Z', current: false, fields: [], changedFields: [], readable: true }], total: 2 }),
    }));
    await mountVault('/secrets?secret=vault%2Feu%2Fapi');
    const panel = await screen.findByRole('complementary', { name: 'vault/eu/api' });
    expect(await within(panel).findByText(/comes from AWS Secrets Manager and is read-only/)).toBeTruthy();
    for (const name of ['Edit', 'Rotate', 'Delete']) expect(within(panel).queryByRole('button', { name })).toBeNull();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await within(panel).findByText('v1');
    expect(within(panel).queryByRole('button', { name: 'Delete version 1' })).toBeNull();
  });

  it('a 409 `mounted` from the server shows a translated message, not the raw one', async () => {
    serveVault(vaultServer({
      ...listWith,
      [`GET ${BASE}/vault/prod/db/password`]: () => json({ ...MOUNTED_ITEMS[0], usedBy: [] }),
      [`GET ${BASE}/vault/prod/db/password/-/versions`]: () => json({ error: 'the secret is in a mount: no versions', code: 'mounted' }, 409),
    }));
    await mountVault('/secrets?secret=vault%2Fprod%2Fdb%2Fpassword&tab=versions');
    expect(await screen.findByText(/lives in a connected vault/)).toBeTruthy();
    expect(screen.queryByText(/no versions/)).toBeNull();
  });
});

describe('Mounted folders: what the server refuses is not offered', () => {
  it('leaves the folders of connected vaults out of the import target and says so', async () => {
    serveVault({ ...fullServer(), ...vaultServer() });
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: /Import/ });
    expect(within(dialog).getByText(/Folders of connected vaults are not offered/)).toBeTruthy();
    const trigger = within(dialog).getAllByRole('combobox', { name: 'Folder' })[0];
    fireEvent.click(trigger);
    const options = within(document.getElementById(trigger.getAttribute('aria-controls') ?? '') as HTMLElement).getAllByRole('option').map(o => o.textContent);
    expect(options.some(text => /vault\/prod/.test(text ?? ''))).toBe(false);
    expect(options.some(text => /^prod/.test(text ?? ''))).toBe(true);
  });
});

describe('Connected vaults: editing asks for the credential again after an address change, and groups collapse', () => {
  const view = (extra: Record<string, (call: Call) => Response> = {}, backends: unknown = BACKENDS) => { serveVault(vaultServer(extra, backends)); return mountVault('/secrets?view=vaults', () => screen.findByRole('tab', { name: 'Connected vaults' })); };
  const HINT = 'The address changed, so enter this again.';
  const editProd = async (extra: Record<string, (call: Call) => Response> = {}) => {
    await view(extra);
    fireEvent.click(within(screen.getByText('vault/prod').closest('tr') as HTMLElement).getByRole('button', { name: 'Edit vault/prod' }));
    return screen.findByRole('dialog', { name: 'Edit vault/prod' });
  };

  it('keeps the stored token while the address is untouched, requires it again when the address changes, and keeps Save and Test disabled until typed', async () => {
    const dialog = await editProd({ [`PUT ${MOUNTS_ROUTE}/prod`]: () => json(mount({ version: 4 })) });
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    const test = within(dialog).getByRole('button', { name: 'Test' }) as HTMLButtonElement;
    fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'x' } });
    expect(within(dialog).queryByText(HINT)).toBeNull();
    expect(save.disabled).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/^Address/), { target: { value: 'https://other.example' } });
    expect(within(dialog).getByText(HINT)).toBeTruthy();
    expect(save.disabled).toBe(true);
    expect(test.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Token/), { target: { value: TOKEN } });
    expect(save.disabled).toBe(false);
    expect(test.disabled).toBe(false);
    // Back to the stored address: the stored token is kept again
    fireEvent.change(within(dialog).getByLabelText(/^Address/), { target: { value: 'https://v.example' } });
    expect(within(dialog).queryByText(HINT)).toBeNull();
    expect(within(dialog).getByText('••••••••')).toBeTruthy();
    expect((callsTo('PUT', `${MOUNTS_ROUTE}/prod`))).toHaveLength(0);
  });

  it('shows a refusal of a field the form has under it and the others as a message of the dialog', async () => {
    const dialog = await editProd({ [`PUT ${MOUNTS_ROUTE}/prod`]: () => json({ error: 'invalid', code: 'invalid', fields: { token: 'enter it again: the address changed', stray: 'is not a field of this request' } }, 400) });
    fireEvent.change(within(dialog).getByLabelText(/^Address/), { target: { value: 'https://other.example' } });
    fireEvent.change(within(dialog).getByLabelText(/^Token/), { target: { value: TOKEN } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/enter it again: the address changed/)).toBeTruthy();
    expect(await within(dialog).findByText(/stray: is not a field of this request/)).toBeTruthy();
  });

  it('shows the server\'s refusal on the credential field', async () => {
    const dialog = await editProd({ [`PUT ${MOUNTS_ROUTE}/prod`]: () => json({ error: 'invalid', fields: { token: 'enter it again: the address changed' } }, 400) });
    fireEvent.change(within(dialog).getByLabelText(/^Address/), { target: { value: 'https://other.example' } });
    fireEvent.change(within(dialog).getByLabelText(/^Token/), { target: { value: TOKEN } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/enter it again: the address changed/)).toBeTruthy();
  });

  it('collapses the fields a backend puts in the group "advanced"', async () => {
    const GROUPED = {
      id: 'grouped', title: 'Grouped Vault', capabilities: { write: true, versions: false, list: true },
      fields: [
        { key: 'url', label: 'Server URL', type: 'string', default: '', validation: { required: true } },
        { key: 'timeout', label: 'Timeout seconds', type: 'number', default: 30, validation: {}, group: 'advanced' },
      ],
    };
    serveVault(vaultServer({}, [GROUPED, AWS]));
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect a vault' }));
    const dlg = () => screen.getByRole('dialog', { name: 'Connect a vault' });
    fireEvent.click(within(dlg()).getByRole('button', { name: /^Grouped Vault/ }));
    await within(dlg()).findByLabelText(/^Server URL/);
    expect(within(dlg()).queryByLabelText(/^Timeout seconds/)).toBeNull();
    fireEvent.click(within(dlg()).getByRole('button', { name: /Advanced/ }));
    expect(within(dlg()).getByLabelText(/^Timeout seconds/)).toBeTruthy();
  });
});
