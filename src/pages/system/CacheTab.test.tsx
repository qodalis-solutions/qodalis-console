// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import CacheTab from './CacheTab';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';

let permissions = ['*'];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

interface Call { method: string; url: string; body?: Record<string, unknown> }
let calls: Call[] = [];
const NAMESPACES = [
  { name: 'flows', entries: 3, bytes: 2048, hits: 30, misses: 10, sets: 5, evictions: 1, rejected: 0, factoryCount: 2, factoryMs: 40 },
  { name: 'weather', entries: 1, bytes: 512, hits: 0, misses: 0, sets: 1, evictions: 0, rejected: 0, factoryCount: 0, factoryMs: 0 },
];
const LOCAL = { name: 'users (local)', entries: 2, bytes: 1024, hits: 5, misses: 1, sets: 2, evictions: 0, rejected: 0, factoryCount: 1, factoryMs: 3 };
const STATS = { backend: 'memory', shared: false, lists: true, entries: 4, bytes: 2560, maxEntries: 1000, defaultTtl: 300, namespaces: NAMESPACES };
const KEYS = Array.from({ length: 25 }, (_, i) => ({ key: `flows:k${i}`, bytes: 100, expiresAt: null, tags: i === 0 ? ['t1'] : [] }));

function serve(options: { stats?: Response; lists?: boolean; deleted?: number; handler?: (path: string, q: URLSearchParams) => Response | undefined } = {}) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.split('?')[0];
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const custom = options.handler?.(path, q);
    if (custom) return custom;
    if (path === '/api/v1/qcli/cache/stats') return options.stats ?? json({ ...STATS, lists: options.lists !== false });
    if (path === '/api/v1/qcli/cache/keys') {
      const text = q.get('q') ?? '';
      const found = KEYS.filter(k => (!q.get('namespace') || k.key.startsWith(`${q.get('namespace')}:`)) && k.key.includes(text));
      const page = Number(q.get('page')); const size = Number(q.get('size'));
      return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
    }
    if (path === '/api/v1/qcli/cache/entry') return json({ key: q.get('key'), bytes: 100, expiresAt: '2026-12-26T10:00:00Z', tags: ['t1'], value: '{"a":1}' });
    if (path === '/api/v1/qcli/cache/clear') return json({ deleted: options.deleted ?? 3 });
    return json({ error: 'not found' }, 404);
  }));
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
async function mount(path = '/system/cache') {
  render(<I18nProvider><MemoryRouter initialEntries={[path]}><CacheTab /><Where /></MemoryRouter></I18nProvider>);
  await act(async () => {});
}
const where = () => screen.getByTestId('where').textContent;
const clearCalls = () => calls.filter(c => c.url.endsWith('/clear'));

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

describe('Cache tab (a server without stores)', () => {
  it('shows the backend, the tiles and the namespaces with their hit rates', async () => {
    serve();
    await mount();
    expect(await screen.findByText('memory')).toBeTruthy();
    expect(screen.getByText('This copy only')).toBeTruthy();
    expect(screen.getAllByText('Entries').length).toBeGreaterThan(1);
    expect(screen.getAllByText('75 %')).toHaveLength(2); // 30 hits of 40 lookups
    const table = screen.getByRole('region', { name: 'Namespaces' });
    expect(within(table).getByText('flows')).toBeTruthy();
    expect(within(table).getByText('weather')).toBeTruthy();
  });

  it('Clear per namespace, Clear by tag and Clear everything each ask first', async () => {
    serve();
    await mount();
    await screen.findByText('memory');
    fireEvent.click(screen.getByRole('button', { name: 'Clear: flows' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(clearCalls()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Clear: flows' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ namespace: 'flows' });
    expect(await screen.findByText('3 entries deleted')).toBeTruthy();
    // by tag: the tag first, then the confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Clear by tag' }));
    fireEvent.change(await screen.findByLabelText('Tag'), { target: { value: 'user:7' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
    const confirm = await screen.findByRole('dialog', { name: 'Clear entries with a tag?' });
    expect(clearCalls()).toHaveLength(1);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(2));
    expect(clearCalls()[1].body).toEqual({ tag: 'user:7' });
    // everything
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear everything' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(3));
    expect(clearCalls()[2].body).toEqual({ all: true });
  });

  it('the keys are filtered by namespace, searched and paged, all in the URL; a row opens the entry, which can be deleted', async () => {
    serve();
    await mount();
    expect(await screen.findByRole('button', { name: 'Open the entry flows:k0' })).toBeTruthy();
    expect(calls.some(c => /keys\?.*page=1.*size=20/.test(c.url))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(where()).toContain('keyspage=2'));
    expect(await screen.findByRole('button', { name: 'Open the entry flows:k24' })).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search keys…' }), { target: { value: 'k2' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search keys…' }), { key: 'Enter' });
    await waitFor(() => expect(where()).toContain('kq=k2'));
    expect(where()).not.toContain('keyspage');
    fireEvent.click(await screen.findByRole('button', { name: 'Open the entry flows:k2' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('{"a":1}')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete this entry?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ key: 'flows:k2' });
  });

  it('marks the namespaces of the process-local cache: Local, a note, Clear offered, never in the key filter', async () => {
    serve({ stats: json({ ...STATS, namespaces: [...NAMESPACES, LOCAL] }) });
    await mount();
    await screen.findByText('memory');
    const table = screen.getByRole('region', { name: 'Namespaces' });
    const row = within(table).getByText('users (local)').closest('tr') as HTMLElement;
    expect(within(row).getByText('Local')).toBeTruthy();
    expect(within(table).getAllByText('Local')).toHaveLength(1);
    expect(screen.getByText(/stay in this process’s memory/)).toBeTruthy();
    // Its keys are never listed: the namespace is not a filter choice
    fireEvent.click(screen.getByRole('combobox', { name: 'Namespace' }));
    expect(screen.queryByRole('option', { name: 'users (local)' })).toBeNull();
    expect(screen.getByRole('option', { name: 'flows' })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    // Clear by namespace is still offered; the request names the namespace without the suffix the stats add (the server clears by the bare name)
    fireEvent.click(within(row).getByRole('button', { name: 'Clear: users (local)' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ namespace: 'users' });
  });

  it('says one entry in the singular', async () => {
    serve({ deleted: 1 });
    await mount();
    await screen.findByText('memory');
    fireEvent.click(screen.getByRole('button', { name: 'Clear: weather' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('1 entry deleted')).toBeTruthy();
  });

  it('shows no note without a local namespace', async () => {
    serve();
    await mount();
    await screen.findByText('memory');
    expect(screen.queryByText(/stay in this process’s memory/)).toBeNull();
  });

  it('says when the backend cannot list its keys', async () => {
    serve({ lists: false });
    await mount();
    expect(await screen.findByText(/This backend cannot list its keys\./)).toBeTruthy();
    expect(calls.some(c => c.url.includes('/cache/keys'))).toBe(false);
  });

  it('without cache:manage there are no Clear buttons and a row does not open the entry', async () => {
    permissions = ['cache:read'];
    serve();
    await mount();
    await screen.findByText('memory');
    expect(screen.queryByRole('button', { name: /Clear/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Open the entry/ })).toBeNull();
  });
});


const info = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, kind, shared: kind === 'redis', lists: true, entries: 4, bytes: 2560, maxEntries: 1000, maxBytes: 1048576, hits: 30, misses: 10, evictions: 1, ...extra });
const STORES = [info('main', 'redis'), info('memory', 'memory'), info('local', 'memory', { lists: false, entries: 2 })];
const storeCalls = () => calls.filter(c => /\/cache\//.test(c.url));

/** A server with the store switch: stats, keys, entry and clear answer per `store`. */
function serveStores() {
  serve({
    handler: (path, q) => {
      const store = q.get('store');
      if (path === '/api/v1/qcli/cache/stats') {
        if (store && !['main', 'memory', 'local'].includes(store)) return json({ error: 'unknown_store' }, 400);
        const id = store ?? 'main';
        const own = STORES.find(x => x.id === id)!;
        return json({ backend: own.kind, shared: own.shared, lists: own.lists, entries: own.entries, bytes: own.bytes, defaultTtl: 300, namespaces: id === 'local' ? [{ ...NAMESPACES[0], name: 'users' }] : NAMESPACES, store: id, stores: STORES });
      }
      if (path === '/api/v1/qcli/cache/entry' && q.get('key') === 'users:1') return json({ key: 'users:1', private: true, size: 536, bytes: 536, expiresAt: null, value: '' });
      return undefined;
    },
  });
}

describe('Cache tab (the store switch)', () => {
  it('lists the stores with their kind, shows the limits and sends the store on every request', async () => {
    serveStores();
    await mount();
    expect(await screen.findByRole('button', { name: /Main \(redis\)/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /This copy’s memory \(memory\)/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Local \(this process\) \(memory\)/ })).toBeTruthy();
    expect(screen.getByText(/Limits: 1,000 entries/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Open the entry flows:k0' })).toBeTruthy();
    expect(storeCalls().every(c => c.method === 'POST' || c.url.includes('store=main'))).toBe(true);
  });

  it('keeps the chosen store in the URL, resets the key filters and asks for that store', async () => {
    serveStores();
    await mount('/system/cache?kq=k2&ns=flows');
    fireEvent.click(await screen.findByRole('button', { name: /This copy’s memory/ }));
    await waitFor(() => expect(where()).toBe('/system/cache?store=memory'));
    await waitFor(() => expect(calls.some(c => /stats\?store=memory/.test(c.url))).toBe(true));
    await waitFor(() => expect(calls.some(c => /keys\?.*store=memory/.test(c.url))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Main/ }));
    await waitFor(() => expect(where()).toBe('/system/cache'));
  });

  it('opens an entry and clears by namespace, tag and everything in the chosen store', async () => {
    serveStores();
    await mount('/system/cache?store=memory');
    fireEvent.click(await screen.findByRole('button', { name: 'Open the entry flows:k2' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('{"a":1}')).toBeTruthy();
    expect(calls.some(c => /entry\?.*store=memory/.test(c.url))).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete this entry?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ key: 'flows:k2', store: 'memory' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear: flows' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(2));
    expect(clearCalls()[1].body).toEqual({ namespace: 'flows', store: 'memory' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear by tag' }));
    fireEvent.change(await screen.findByLabelText('Tag'), { target: { value: 'x' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Clear entries with a tag?' })).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(3));
    expect(clearCalls()[2].body).toEqual({ tag: 'x', store: 'memory' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear everything' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(4));
    expect(clearCalls()[3].body).toEqual({ all: true, store: 'memory' });
  });

  it('says "this copy only" when clearing a memory or local store, and not for the main one', async () => {
    serveStores();
    await mount('/system/cache?store=memory');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear everything' }));
    expect(within(await screen.findByRole('dialog')).getByText(/This clears this copy only\./)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    cleanup();
    serveStores();
    await mount('/system/cache');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear everything' }));
    expect(within(await screen.findByRole('dialog')).queryByText(/this copy only/)).toBeNull();
  });

  it('shows a private entry as private, with its size and no value', async () => {
    serveStores();
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the entry flows:k0' }));
    cleanup();
    serve({ handler: (path, q) => (path === '/api/v1/qcli/cache/entry' ? json({ key: q.get('key'), private: true, size: 536, bytes: 536, expiresAt: null, value: '' }) : undefined) });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the entry flows:k1' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('This value is not shown')).toBeTruthy();
    expect(within(dialog).getByText('536 B')).toBeTruthy();
    expect(within(dialog).queryByText('Value')).toBeNull();
  });

  it('a private entry without a value shows its size, expiry and tags and nothing breaks', async () => {
    serve({ handler: (path, q) => (path === '/api/v1/qcli/cache/entry' ? json({ key: q.get('key'), private: true, size: 536, expiresAt: '2030-01-01T00:00:00Z', tags: ['flow:a'] }) : undefined) });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the entry flows:k1' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('This value is not shown')).toBeTruthy();
    expect(within(dialog).getByText('536 B')).toBeTruthy();
    expect(within(dialog).getByText('flow:a')).toBeTruthy();
    expect(within(dialog).queryByText('Value')).toBeNull();
  });

  it('warns when cache clears could not be announced to the other copies', async () => {
    serve({ stats: json({ ...STATS, announceFailures: 3 }) });
    await mount();
    expect(await screen.findByText('3 cache clears could not be announced to the other copies')).toBeTruthy();
  });

  it('shows no warning without announce failures', async () => {
    serve({ stats: json({ ...STATS, announceFailures: 0 }) });
    await mount();
    await screen.findByText('Namespaces');
    expect(screen.queryByText(/could not be announced/)).toBeNull();
  });

  it('a store that cannot list offers stats and clear only, with a note', async () => {
    serveStores();
    await mount('/system/cache?store=local');
    expect(await screen.findByText(/This backend cannot list its keys\. Only statistics and Clear are available\./)).toBeTruthy();
    expect(calls.some(c => c.url.includes('/cache/keys'))).toBe(false);
    expect(screen.getByRole('button', { name: 'Clear: users' })).toBeTruthy();
  });

  it('names the namespace literally when the server has stores (no suffix handling)', async () => {
    serveStores();
    await mount('/system/cache?store=local');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear: users' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ namespace: 'users', store: 'local' });
  });

  it('goes back to the main store when the URL names one the server does not have', async () => {
    serveStores();
    await mount('/system/cache?store=nope');
    await waitFor(() => expect(where()).toBe('/system/cache'));
    expect(await screen.findByRole('button', { name: /Main/ })).toBeTruthy();
  });

  it('a server without stores sends no store with a clear', async () => {
    serve();
    await mount();
    await screen.findByText('memory');
    fireEvent.click(screen.getByRole('button', { name: 'Clear: flows' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ namespace: 'flows' });
  });
});

describe('Cache tab (caches kept in this process)', () => {
  const REGISTERED = [
    { id: 'flows.compiled-graphs', kind: 'registered', title: 'Compiled flow graphs', plugin: 'flows', shared: false, lists: false, entries: 12, bytes: 4096, hits: 30, misses: 10, evictions: 0, canClear: true },
    { id: 'events-database.groups', kind: 'registered', title: 'Group rows', plugin: 'events-database', shared: false, lists: false, entries: 2, evictions: 0, canClear: false },
  ];
  const mainStore = { id: 'main', kind: 'redis', shared: true, lists: true, entries: 4, bytes: 2560, hits: 1, misses: 1, evictions: 0 };
  const serveRegistered = (deleted = 5) => serve({ stats: json({ ...STATS, stores: [mainStore, ...REGISTERED] }), deleted });

  it('shows them in their own group, not in the store switch, with a dash for what is unknown', async () => {
    serveRegistered();
    await mount();
    const group = await screen.findByRole('region', { name: 'Kept in this process' });
    expect(within(group).getByText('flows.compiled-graphs')).toBeTruthy();
    expect(within(group).getByText('Compiled flow graphs')).toBeTruthy();
    expect(within(group).getByText('4 KB')).toBeTruthy();
    expect(within(group).getByText('75 %')).toBeTruthy();
    const rows = within(group).getAllByRole('row');
    expect(within(rows[2]).getAllByText('—').length).toBe(2); // no size, no hit rate
    expect(screen.queryByRole('group', { name: 'Store' })).toBeNull(); // one real store: no switch
    expect(within(group).getByText(/this copy’s/)).toBeTruthy();
  });

  it('Clear only on rows the server says can be cleared; asks first, says this copy only, sends the name', async () => {
    serveRegistered(5);
    await mount();
    const group = await screen.findByRole('region', { name: 'Kept in this process' });
    expect(within(group).queryByRole('button', { name: 'Clear: events-database.groups' })).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: 'Clear: flows.compiled-graphs' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/this copy of the server only/)).toBeTruthy();
    expect(clearCalls()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearCalls()).toHaveLength(1));
    expect(clearCalls()[0].body).toEqual({ registered: 'flows.compiled-graphs' });
    expect(await screen.findByText('5 entries deleted')).toBeTruthy();
  });

  it('names the copy that was cleared when the server says it', async () => {
    serve({ stats: json({ ...STATS, stores: [mainStore, ...REGISTERED] }), handler: path => (path.endsWith('/clear') ? json({ cleared: true, copy: 'copy-b' }) : undefined) });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Clear: flows.compiled-graphs' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('Cleared on copy-b')).toBeTruthy();
  });

  it('shows an error when the clear fails', async () => {
    serve({ stats: json({ ...STATS, stores: [mainStore, ...REGISTERED] }), handler: path => (path.endsWith('/clear') ? json({ error: 'clear_failed' }, 500) : undefined) });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Clear: flows.compiled-graphs' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The cache could not be cleared');
  });

  it('without cache:manage there is no Clear on them', async () => {
    permissions = ['cache:read'];
    serveRegistered();
    await mount();
    const group = await screen.findByRole('region', { name: 'Kept in this process' });
    expect(within(group).queryByRole('button', { name: /^Clear/ })).toBeNull();
  });

  it('a registered id does not break the real store switch', async () => {
    serve({ stats: json({ ...STATS, stores: [mainStore, { ...mainStore, id: 'memory', kind: 'memory', shared: false }, ...REGISTERED] }) });
    await mount();
    expect(await screen.findByRole('button', { name: /Main \(redis\)/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(1);
  });
});
