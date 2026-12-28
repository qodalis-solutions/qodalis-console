// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import SecretsPage from './SecretsPage';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { navItems, permittedNavItems } from '../../components/navItems';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

const BASE = '/api/v1/qcli/secrets';
const secret = (patch: Record<string, unknown> = {}) => ({
  name: 'smtp.password', description: 'Mail password', owner: null, managed: false, version: 2, createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-27T10:00:00Z', rotatedAt: '2026-12-27T10:00:00Z', kid: 'k1', readable: true, usedBy: { settings: 1, connections: 1 }, ...patch,
});
const ITEMS = [
  secret(),
  secret({ name: 'stripe.key', description: undefined, owner: 'payments', usedBy: { settings: 0, connections: 0 } }),
  secret({ name: 'connection:main:password', managed: true, description: undefined, usedBy: { settings: 1, connections: 0 } }),
  secret({ name: 'old.token', readable: false, kid: 'k0', usedBy: { settings: 0, connections: 0 } }),
];
const STATUS = { backend: 'file', keySource: 'env', kid: 'k1', previousKids: [], unreadable: 0, needsRekey: 0, writable: true, plainTextSettings: [] };

interface Call { method: string; path: string; body?: unknown }
let calls: Call[] = [];
let routes: Record<string, (call: Call) => Response> = {};
function serve(over: Record<string, (call: Call) => Response> = {}) {
  calls = [];
  routes = {
    [`GET ${BASE}`]: () => json({ items: ITEMS, total: 4 }),
    [`GET ${BASE}/status`]: () => json(STATUS),
    ...over,
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const call: Call = { method: init?.method ?? 'GET', path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    calls.push(call);
    return routes[`${call.method} ${path.split('?')[0]}`]?.(call) ?? json({ error: 'not found' }, 404);
  }));
}
const listCalls = () => calls.filter(c => c.method === 'GET' && c.path.startsWith(`${BASE}?`) || (c.method === 'GET' && c.path === BASE));
const param = (call: Call, name: string) => new URL(call.path, 'http://x').searchParams.get(name);

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
async function mount(path = '/secrets') {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/secrets" element={<SecretsPage />} /></Routes>
        <Where />
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}
const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
async function openMenu(name: string) {
  fireEvent.click(within(rowOf(name)).getByRole('button', { name: `Actions for ${name}` }));
  return screen.findByRole('menu');
}

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Secrets page: table and filters', () => {
  it('lists name, description, owner, users and last change, never a value', async () => {
    serve();
    await mount();
    expect(await screen.findByText('stripe.key')).toBeTruthy();
    expect(within(rowOf('smtp.password')).getByText('Mail password')).toBeTruthy();
    expect(within(rowOf('smtp.password')).getByText('Shared')).toBeTruthy();
    expect(within(rowOf('stripe.key')).getByText('payments')).toBeTruthy();
    expect(within(rowOf('connection:main:password')).getByText('Managed')).toBeTruthy();
    expect(within(rowOf('old.token')).getByText('Unreadable')).toBeTruthy();
    expect(within(rowOf('smtp.password')).getByText('2')).toBeTruthy();
  });

  it('keeps the pager, the search and "show managed" in the URL and sends them to the server', async () => {
    serve({ [`GET ${BASE}`]: () => json({ items: ITEMS, total: 120 }) });
    await mount('/secrets?page=2&size=50&q=smtp&managed=1');
    await screen.findByText('stripe.key');
    const first = listCalls()[0];
    expect(param(first, 'page')).toBe('2');
    expect(param(first, 'size')).toBe('50');
    expect(param(first, 'q')).toBe('smtp');
    expect(param(first, 'managed')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show managed secrets' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toContain('managed'));
    expect(screen.getByTestId('where').textContent).not.toContain('page=');
    await waitFor(() => expect(param(listCalls().at(-1)!, 'managed')).toBe('false'));
  });

  it('asks for managed=false by default, so managed secrets are left out', async () => {
    serve();
    await mount();
    await screen.findByText('stripe.key');
    expect(param(listCalls()[0], 'managed')).toBe('false');
  });
});

describe('Secrets page: writing', () => {
  const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

  it('New asks for a name and a value (a password input), keeps Create disabled until both are valid, and sends them', async () => {
    serve({ [`PUT ${BASE}/api.key`]: () => json(secret({ name: 'api.key' })) });
    await mount();
    await screen.findByText('stripe.key');
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    const create = () => screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create().disabled).toBe(true);
    expect(field(/^Value/).type).toBe('password');
    expect(field(/^Value/).value).toBe('');
    fireEvent.change(field(/^Name/), { target: { value: 'bad name!' } });
    fireEvent.change(field(/^Value/), { target: { value: 'hunter2' } });
    expect(create().disabled).toBe(true);
    fireEvent.change(field(/^Name/), { target: { value: 'api.key' } });
    expect(create().disabled).toBe(false);
    fireEvent.change(field(/^Description/), { target: { value: 'The key' } });
    fireEvent.click(create());
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(calls.find(c => c.method === 'PUT')!.body).toEqual({ value: 'hunter2', description: 'The key' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Replace value never pre-fills and sends only the new value', async () => {
    serve({ [`PUT ${BASE}/smtp.password`]: () => json(secret()) });
    await mount();
    await screen.findByText('stripe.key');
    fireEvent.click(within(await openMenu('smtp.password')).getByRole('menuitem', { name: 'Replace value' }));
    const input = field(/^New value/);
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    const save = screen.getByRole('button', { name: 'Replace' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'n3w' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(calls.find(c => c.method === 'PUT')!.body).toEqual({ value: 'n3w' });
  });

  it('Edit description sends the description alone', async () => {
    serve({ [`PUT ${BASE}/smtp.password`]: () => json(secret()) });
    await mount();
    await screen.findByText('stripe.key');
    fireEvent.click(within(await openMenu('smtp.password')).getByRole('menuitem', { name: 'Edit description' }));
    expect(field(/^Description/).value).toBe('Mail password');
    expect(screen.queryByLabelText(/value/i)).toBeNull();
    fireEvent.change(field(/^Description/), { target: { value: 'SMTP login' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(calls.find(c => c.method === 'PUT')!.body).toEqual({ description: 'SMTP login' });
  });

  it('offers no Edit description for an unreadable secret, and takes a plain-text count without a list', async () => {
    serve({ [`GET ${BASE}/status`]: () => json({ ...STATUS, plainTextSettings: 3 }) });
    await mount();
    expect(await screen.findByText(/3 settings still hold their secret as plain text/i)).toBeTruthy();
    const menu = await openMenu('old.token');
    expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Replace value', 'Delete']);
  });

  it('Delete lists who uses the secret and offers to delete anyway', async () => {
    serve({
      [`GET ${BASE}/smtp.password`]: () => json(secret({ usedBy: [{ kind: 'setting', provider: 'mail', section: 'smtp', key: 'password' }, { kind: 'connection', connection: 'main' }] })),
      [`DELETE ${BASE}/smtp.password`]: () => json({}),
    });
    await mount();
    await screen.findByText('stripe.key');
    fireEvent.click(within(await openMenu('smtp.password')).getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('mail / smtp / password');
    expect(dialog.textContent).toContain('main');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete anyway' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true));
    expect(calls.find(c => c.method === 'DELETE')!.path).toBe(`${BASE}/smtp.password?force=true`);
  });

  it('gives a managed secret no write actions, and a user without secrets:write none either', async () => {
    serve();
    await mount();
    await screen.findByText('stripe.key');
    expect(within(rowOf('connection:main:password')).queryByRole('button', { name: /Actions for/ })).toBeNull();
    cleanup();
    permissions = ['secrets:read'];
    serve();
    await mount();
    await screen.findByText('stripe.key');
    expect(screen.queryByRole('button', { name: 'New secret' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Reveal/ })).toBeNull();
  });
});

describe('Secrets page: reveal', () => {
  const reveal = (name: string) => fireEvent.click(within(rowOf(name)).getByRole('button', { name: `Reveal ${name}` }));

  it('is absent without secrets:reveal, and for an unreadable secret', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serve();
    await mount();
    await screen.findByText('stripe.key');
    expect(screen.queryByRole('button', { name: /^Reveal/ })).toBeNull();
    cleanup();
    permissions = ['*'];
    serve();
    await mount();
    await screen.findByText('stripe.key');
    expect(within(rowOf('old.token')).queryByRole('button', { name: /^Reveal/ })).toBeNull();
    expect(within(rowOf('smtp.password')).getByRole('button', { name: 'Reveal smtp.password' })).toBeTruthy();
  });

  it('asks for a reason first (3 to 200 characters), sends it, shows the value with Copy, and hides it after 30 seconds', async () => {
    serve({ [`POST ${BASE}/smtp.password/reveal`]: () => json({ value: 'hunter2-secret' }) });
    await mount();
    await screen.findByText('stripe.key');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    reveal('smtp.password');
    const ask = screen.getByRole('button', { name: 'Reveal' }) as HTMLButtonElement;
    expect(screen.queryByText('hunter2-secret')).toBeNull();
    expect(ask.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'ab' } });
    expect(ask.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'rotating the mail provider' } });
    expect(ask.disabled).toBe(false);
    fireEvent.click(ask);
    expect(await screen.findByText('hunter2-secret')).toBeTruthy();
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ reason: 'rotating the mail provider' });
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(29_000); });
    expect(screen.getByText('hunter2-secret')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1_500); });
    expect(screen.queryByText('hunter2-secret')).toBeNull();
    expect(screen.getByText(/hidden again/i)).toBeTruthy();
    expect(document.body.textContent).not.toContain('hunter2-secret');
  });

  it('forgets the value when the dialog is closed', async () => {
    serve({ [`POST ${BASE}/smtp.password/reveal`]: () => json({ value: 'hunter2-secret' }) });
    await mount();
    await screen.findByText('stripe.key');
    reveal('smtp.password');
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'because' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    await screen.findByText('hunter2-secret');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.textContent).not.toContain('hunter2-secret');
    reveal('smtp.password');
    expect((screen.getByLabelText(/^Reason/) as HTMLTextAreaElement).value).toBe('');
  });

  it('shows a refused reveal as an error without a value', async () => {
    serve({ [`POST ${BASE}/smtp.password/reveal`]: () => json({ error: 'forbidden' }, 403) });
    await mount();
    await screen.findByText('stripe.key');
    reveal('smtp.password');
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'because' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
  });
});

describe('Secrets page: status band', () => {
  it('says nothing special when the key comes from the environment', async () => {
    serve();
    await mount();
    await screen.findByText('stripe.key');
    expect(screen.getByText(/QCLI_SECRETS_KEY/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('warns about a generated key', async () => {
    serve({ [`GET ${BASE}/status`]: () => json({ ...STATUS, keySource: 'generated' }) });
    await mount();
    const warning = await screen.findByText(/was generated/i);
    expect(warning.closest('[data-tone=warning]')).toBeTruthy();
  });

  it('says a first key is made at the first write when there is none yet, and that the server needs one when it cannot write', async () => {
    serve({ [`GET ${BASE}/status`]: () => json({ ...STATUS, keySource: 'none', writable: true }) });
    await mount();
    expect(await screen.findByText(/generated when you save the first secret/i)).toBeTruthy();
    cleanup();
    serve({ [`GET ${BASE}/status`]: () => json({ ...STATUS, keySource: 'none', writable: false }) });
    await mount();
    const error = await screen.findByText(/needs the key QCLI_SECRETS_KEY/i);
    expect(error.closest('[role=alert]')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'New secret' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('reports unreadable secrets and the key they need', async () => {
    serve({ [`GET ${BASE}/status`]: () => json({ ...STATUS, unreadable: 3, previousKids: ['k0'] }) });
    await mount();
    const text = (await screen.findByText(/3 secrets cannot be read/i)).closest('[role=alert]')!.textContent!;
    expect(text).toContain('k0');
  });

  it('counts the plain-text settings, lists them, and moves them into the vault for secrets:admin', async () => {
    serve({
      [`GET ${BASE}/status`]: () => json({ ...STATUS, plainTextSettings: [{ provider: 'mail', section: 'smtp', key: 'password' }, { provider: 'x', section: 'y', key: 'z' }] }),
      [`POST ${BASE}/migrate`]: () => json({ moved: 2, failed: 0 }),
    });
    await mount();
    expect(await screen.findByText(/2 settings still hold their secret as plain text/i)).toBeTruthy();
    expect(screen.getByText('mail / smtp / password')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Move them into the vault' }));
    expect(await screen.findByText(/Moved 2 settings/i)).toBeTruthy();
    expect(calls.some(c => c.method === 'POST' && c.path === `${BASE}/migrate`)).toBe(true);
    await waitFor(() => expect(calls.filter(c => c.path === `${BASE}/status`).length).toBe(2));
  });

  it('offers Move and Re-wrap only to secrets:admin', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serve({ [`GET ${BASE}/status`]: () => json({ ...STATUS, needsRekey: 2, plainTextSettings: [{ provider: 'a', section: 'b', key: 'c' }] }) });
    await mount();
    expect(await screen.findByText(/1 setting still holds its secret as plain text/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move them into the vault' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Re-wrap' })).toBeNull();
  });

  it('re-wraps the secrets under a previous key', async () => {
    serve({
      [`GET ${BASE}/status`]: () => json({ ...STATUS, needsRekey: 2, previousKids: ['k0'] }),
      [`POST ${BASE}/rekey`]: () => json({ rewrapped: 2, unreadable: 0 }),
    });
    await mount();
    expect(await screen.findByText(/2 secrets are under a previous key/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Re-wrap' }));
    expect(await screen.findByText(/Re-wrapped 2 secrets/i)).toBeTruthy();
    expect(calls.some(c => c.method === 'POST' && c.path === `${BASE}/rekey`)).toBe(true);
  });

  it('shows a failed list as an error state', async () => {
    serve({ [`GET ${BASE}`]: () => json({ error: 'boom' }, 500) });
    await mount();
    expect(await screen.findByText('The secrets could not be loaded')).toBeTruthy();
  });
});

describe('Secrets as a palette entry of its System tab', () => {
  it('is hidden from users without secrets:read', () => {
    expect(navItems.find(i => i.path === '/system/secrets')).toMatchObject({ permission: 'secrets:read', group: 'settings' });
    expect(permittedNavItems(navItems, ['admin:access']).map(i => i.path)).not.toContain('/system/secrets');
    expect(permittedNavItems(navItems, ['admin:access', 'secrets:read']).map(i => i.path)).toContain('/system/secrets');
  });
});
