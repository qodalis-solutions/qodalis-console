// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import ConnectionsPage from './ConnectionsPage';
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

const BASE = '/api/v1/qcli/connections';
const TYPES = [
  { id: 'postgres', title: 'PostgreSQL', kind: 'sql', testable: true, fields: [
    { key: 'host', label: 'Host', type: 'string', validation: { required: true } },
    { key: 'password', label: 'Password', type: 'secret' },
  ] },
  { id: 'redis', title: 'Redis', kind: 'redis', fields: [{ key: 'host', label: 'Host', type: 'string', validation: { required: true } }] },
];

const row = (patch: Record<string, unknown> = {}) => ({
  name: 'main', type: 'postgres', kind: 'sql', description: 'Main database', settings: { host: 'db.local' }, secrets: { password: { isSet: true } },
  isDefault: false, origin: 'stored', version: 3, usedBy: { total: 0, settings: 0, sources: 0 }, ...patch,
});
const ITEMS = [
  row({ name: 'main', isDefault: true, usedBy: { total: 8, settings: 6, sources: 2 }, lastTest: { ok: true, at: '2026-12-28T10:00:00Z' } }),
  row({ name: 'reporting', usedBy: { total: 1, settings: 0, sources: 1 }, lastTest: { ok: false, at: '2026-12-28T10:00:00Z', message: 'connection refused' } }),
  row({ name: 'cache', type: 'redis', kind: 'redis', isDefault: true, defaultInCode: true, origin: 'code' }),
  row({ name: 'legacy', origin: 'plugin', opaque: true }),
];

interface Call { method: string; path: string; body?: unknown }
let calls: Call[] = [];
let routes: Record<string, (call: Call) => Response> = {};
function serve(over: Record<string, (call: Call) => Response> = {}) {
  calls = [];
  routes = {
    [`GET ${BASE}`]: () => json({ items: ITEMS, total: 4 }),
    [`GET ${BASE}/types`]: () => json(TYPES),
    [`GET ${BASE}/choices`]: () => json([]),
    ...over,
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const call: Call = { method: init?.method ?? 'GET', path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    calls.push(call);
    return routes[`${call.method} ${path.split('?')[0]}`]?.(call) ?? json({ error: 'not found' }, 404);
  }));
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
async function mount(path = '/connections') {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/connections" element={<ConnectionsPage />} /></Routes>
        <Where />
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}
const rowOf = (name: string) => screen.getByText(name, { selector: 'td *, td' }).closest('tr') as HTMLElement;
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
  vi.unstubAllGlobals();
});

describe('Connections page', () => {
  it('lists the records with their type title, users and last test', async () => {
    serve();
    await mount();
    expect(await screen.findByText('reporting')).toBeTruthy();
    expect(within(rowOf('main')).getByText('PostgreSQL')).toBeTruthy();
    expect(within(rowOf('main')).getByText('Settings: 6')).toBeTruthy();
    expect(within(rowOf('main')).getByText('Data sources: 2')).toBeTruthy();
    expect(within(rowOf('reporting')).getByText(/Failed/)).toBeTruthy();
    expect(within(rowOf('main')).getByText(/Passed/)).toBeTruthy();
  });

  it('asks the server for the page and size in the URL, and moves the pager in the URL', async () => {
    serve({ [`GET ${BASE}`]: () => json({ items: ITEMS, total: 120 }) });
    await mount('/connections?page=2&size=50');
    await screen.findByText('reporting');
    const list = calls.find(c => c.path.startsWith(`${BASE}?`))!;
    expect(new URL(list.path, 'http://x').searchParams.get('page')).toBe('2');
    expect(new URL(list.path, 'http://x').searchParams.get('size')).toBe('50');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('page=3'));
  });

  it('shows the default of each kind, and "default set in code" instead of the action', async () => {
    serve();
    await mount();
    await screen.findByText('reporting');
    expect(within(rowOf('main')).getByText('Default SQL connection')).toBeTruthy();
    expect(within(rowOf('cache')).getByText('Default Redis connection')).toBeTruthy();
    expect(within(rowOf('cache')).getByText('Default set in code')).toBeTruthy();
    const menu = await openMenu('reporting');
    expect(within(menu).getByRole('menuitem', { name: 'Make default' })).toBeTruthy();
  });

  it('gives a stored row Edit, Make default and Delete, but not Make default to the default', async () => {
    serve();
    await mount();
    await screen.findByText('reporting');
    const menu = await openMenu('main');
    expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Edit', 'Delete']);
  });

  it('gives a code row and a plugin row a badge and Test only', async () => {
    serve();
    await mount();
    await screen.findByText('reporting');
    expect(within(rowOf('cache')).getByText('From code')).toBeTruthy();
    expect(within(rowOf('legacy')).getByText('From a plugin')).toBeTruthy();
    for (const name of ['cache', 'legacy']) {
      expect(within(rowOf(name)).getByRole('button', { name: `Test ${name}` })).toBeTruthy();
      expect(within(rowOf(name)).queryByRole('button', { name: `Actions for ${name}` })).toBeNull();
    }
  });

  it('tests a row and shows the result', async () => {
    serve({ [`POST ${BASE}/reporting/test`]: () => json({ ok: false, message: 'connection refused' }) });
    await mount();
    await screen.findByText('reporting');
    fireEvent.click(within(rowOf('reporting')).getByRole('button', { name: 'Test reporting' }));
    expect((await screen.findByRole('alert')).textContent).toContain('connection refused');
    serve({ [`POST ${BASE}/main/test`]: () => json({ ok: true }) });
  });

  it('asks before deleting what nothing uses, and deletes without force', async () => {
    serve({
      [`GET ${BASE}/legacy`]: () => json(row({ name: 'x', usedBy: [] })),
      [`GET ${BASE}/reporting`]: () => json(row({ name: 'reporting', usedBy: [] })),
      [`DELETE ${BASE}/reporting`]: () => json({}),
    });
    await mount();
    await screen.findByText('reporting');
    fireEvent.click(within(await openMenu('reporting')).getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Delete connection reporting?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true));
    expect(calls.find(c => c.method === 'DELETE')!.path).toBe(`${BASE}/reporting`);
  });

  it('lists what uses the connection in the delete confirmation and offers to force it', async () => {
    serve({
      [`GET ${BASE}/reporting`]: () => json(row({ name: 'reporting', usedBy: [
        { kind: 'setting', provider: 'cache-redis', section: 'redis', key: 'connection', requiresRestart: true },
        { kind: 'source', source: 'sales' },
      ] })),
      [`DELETE ${BASE}/reporting`]: () => json({}),
    });
    await mount();
    await screen.findByText('reporting');
    fireEvent.click(within(await openMenu('reporting')).getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('cache-redis / redis / connection');
    expect(dialog.textContent).toContain('sales');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete anyway' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true));
    expect(calls.find(c => c.method === 'DELETE')!.path).toBe(`${BASE}/reporting?force=true`);
  });

  it('makes a connection the default and loads the list again', async () => {
    serve({ [`PUT ${BASE}/reporting/default`]: () => json({}) });
    await mount();
    await screen.findByText('reporting');
    const before = calls.filter(c => c.method === 'GET' && c.path.startsWith(`${BASE}?`)).length;
    fireEvent.click(within(await openMenu('reporting')).getByRole('menuitem', { name: 'Make default' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    await waitFor(() => expect(calls.filter(c => c.method === 'GET' && c.path.startsWith(`${BASE}?`)).length).toBe(before + 1));
  });

  it('says which plugins need a restart after an update', async () => {
    serve({
      [`PUT ${BASE}/reporting`]: () => json({ ...row({ name: 'reporting', version: 4 }), restartNeeded: [{ kind: 'setting', provider: 'cache-redis', section: 'redis', key: 'connection' }, { kind: 'plugin', plugin: 'events-rabbitmq' }] }),
    });
    await mount();
    await screen.findByText('reporting');
    fireEvent.click(within(await openMenu('reporting')).getByRole('menuitem', { name: 'Edit' }));
    // The dialog is replaced once the types have loaded
    await screen.findByLabelText(/^Host/);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    const notice = await screen.findByText(/restart the server/i);
    expect(notice.closest('[role=status]')!.textContent).toContain('cache-redis / redis / connection');
    expect(notice.closest('[role=status]')!.textContent).toContain('events-rabbitmq');
  });

  it('creates a connection from the New button, and offers none of the actions without connections:write', async () => {
    serve();
    await mount();
    await screen.findByText('reporting');
    fireEvent.click(screen.getByRole('button', { name: 'New connection' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('New connection');
    cleanup();
    permissions = ['connections:read'];
    serve();
    await mount();
    await screen.findByText('reporting');
    expect(screen.queryByRole('button', { name: 'New connection' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Test / })).toBeNull();
  });

  it('shows an empty state, and an error state with Retry', async () => {
    serve({ [`GET ${BASE}`]: () => json({ items: [], total: 0 }) });
    await mount();
    expect(await screen.findByText(/No connections yet/)).toBeTruthy();
    cleanup();
    serve({ [`GET ${BASE}`]: () => json({ error: 'boom' }, 500) });
    await mount();
    expect(await screen.findByText('The connections could not be loaded')).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });
});

describe('Connections: after Create', () => {
  it('highlights the new row, and the dialog closes', async () => {
    let items = [...ITEMS];
    serve({
      [`GET ${BASE}`]: () => json({ items, total: items.length }),
      [`POST ${BASE}`]: call => {
        const made = row({ name: (call.body as { name: string }).name, version: 1 });
        items = [...items, made];
        return json(made);
      },
    });
    await mount();
    await screen.findByText('reporting');
    fireEvent.click(screen.getByRole('button', { name: 'New connection' }));
    fireEvent.click(await screen.findByRole('button', { name: /PostgreSQL/ }));
    fireEvent.change(await screen.findByLabelText('Name *'), { target: { value: 'fresh' } });
    fireEvent.change(screen.getByLabelText(/^Host/), { target: { value: 'h' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(rowOf('fresh').getAttribute('data-highlight')).toBe('true'));
    expect(rowOf('reporting').getAttribute('data-highlight')).toBeNull();
  });
});

describe('Connections as a palette entry of its System tab', () => {
  it('is hidden from users without connections:read', () => {
    const item = navItems.find(i => i.path === '/system/connections');
    expect(item).toMatchObject({ permission: 'connections:read', group: 'settings', paletteOnly: true });
    expect(permittedNavItems(navItems, ['admin:access']).map(i => i.path)).not.toContain('/system/connections');
    expect(permittedNavItems(navItems, ['admin:access', 'connections:read']).map(i => i.path)).toContain('/system/connections');
  });
});
