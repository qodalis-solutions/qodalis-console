// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import CachePage from './CachePage';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { useVisibleNavItems } from '../../hooks/useVisibleNavItems';
import { resetCacheSupport } from '../../hooks/useCacheSupport';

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

function serve(options: { stats?: Response; lists?: boolean; deleted?: number } = {}) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.split('?')[0];
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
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
async function mount(path = '/cache') {
  render(<I18nProvider><MemoryRouter initialEntries={[path]}><CachePage /><Where /></MemoryRouter></I18nProvider>);
  await act(async () => {});
}
const where = () => screen.getByTestId('where').textContent;
const clearCalls = () => calls.filter(c => c.url.endsWith('/clear'));

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  resetCacheSupport();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Cache page', () => {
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
    expect(await screen.findByText('This backend cannot list its keys.')).toBeTruthy();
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

describe('the Cache entry in the menu', () => {
  const items = async () => {
    const { result } = renderHook(() => useVisibleNavItems(), { wrapper: ({ children }) => <I18nProvider><MemoryRouter>{children}</MemoryRouter></I18nProvider> });
    await act(async () => {});
    await act(async () => {});
    return result.current.map(i => i.path);
  };

  it('is there on a server that has /cache/stats and the user may read it', async () => {
    serve();
    expect(await items()).toContain('/cache');
  });

  it('is left out on a server without /cache/stats (404)', async () => {
    serve({ stats: json({ error: 'not found' }, 404) });
    expect(await items()).not.toContain('/cache');
  });

  it('is left out, and not asked for, without cache:read', async () => {
    permissions = ['logs:read'];
    serve();
    expect(await items()).not.toContain('/cache');
    expect(calls.some(c => c.url.includes('/cache/stats'))).toBe(false);
  });
});
