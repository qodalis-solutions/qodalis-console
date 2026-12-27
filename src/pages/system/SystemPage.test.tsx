// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import SystemPage from './SystemPage';
import CacheRedirect from './CacheRedirect';
import ConfigRedirect from './ConfigRedirect';
import { sortHealth } from './healthModel';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { resetCacheSupport } from '../../hooks/useCacheSupport';
import { pluginSettingsPath } from '../../api/marketplace';
import type { ServiceHealth } from '../../types';

let permissions = ['*'];
// One array for every render, as the real provider gives (a new one each time would make a module-loading hook run forever)
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

const STATUS = {
  uptimeSeconds: 93784, startedAt: '2026-12-25T10:00:00Z', memoryUsageMb: 254.8, cpuUsagePercent: 0.2, platform: 'node', platformVersion: 'v26.1.0',
  os: 'darwin', instanceId: 'inst-1', deploymentId: 'dep-9', app: { name: 'RateBell', version: null, builtAt: null, startedAt: null },
};
const SERVICES: ServiceHealth[] = [
  { id: 'a', name: 'Alpha mail', state: 'ok', lastOkAt: '2026-12-25T10:00:00Z' },
  { id: 'b', name: 'Beta db', state: 'failing', lastError: 'connection refused', lastFailureAt: '2026-12-25T10:01:00Z', failures24h: 3, checks24h: 10 },
  { id: 'c', name: 'Gamma queue', state: 'unknown' },
];
const CONFIG = {
  providers: [
    { id: 'demo', title: 'Demo app', description: '', order: 1, writable: true, sections: [{ id: 'main', title: 'Greeting settings', description: '', version: '1', entries: [{ key: 'text', label: 'Greeting text', description: '', type: 'string', value: 'Hello', default: 'Hello', source: 'default', mutable: true, requiresRestart: false, sensitive: false }] }] },
    { id: 'console-plugins', title: 'Console plugins', description: '', order: 2, writable: true, sections: [
      { id: 'jobs', title: 'Jobs board', description: '', version: '1', entries: [] },
      { id: 'kanban', title: 'Kanban', description: '', version: '1', entries: [{ key: 'refreshSeconds', label: 'Refresh seconds', description: '', type: 'number', value: 30, default: 30, source: 'default', mutable: true, requiresRestart: false, sensitive: false }] },
    ] },
  ],
};
const CACHE = { backend: 'redis', shared: true, lists: true, entries: 0, bytes: 0, defaultTtl: 300, namespaces: [], stores: [{ id: 'main', kind: 'redis', shared: true, lists: true, entries: 0, bytes: 0, hits: 0, misses: 0, evictions: 0 }] };

let routes: Record<string, () => Response> = {};
function serve(over: Record<string, () => Response> = {}) {
  routes = {
    '/api/v1/qcli/status': () => json(STATUS),
    '/api/v1/qcli/version': () => json({ version: '1.0.0-beta.56' }),
    '/api/v1/qcli/capabilities': () => json({ version: '1.0.0' }),
    '/api/v1/qcli/events/transport': () => json({ name: 'redis', durable: true, instanceId: 'inst-1', instances: 2, groups: [] }),
    '/api/v1/qcli/config': () => json(CONFIG),
    '/api/v1/qcli/cache/stats': () => json(CACHE),
    '/api/v1/qcli/cache/keys': () => json({ items: [], total: 0 }),
    '/api/v1/qcli/status/services': () => json({ items: SERVICES }),
    ...over,
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    return routes[path]?.() ?? json({ error: 'not found' }, 404);
  }));
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search + l.hash}</output>;
}
async function mount(path: string) {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/system/:tab?" element={<SystemPage />} />
          <Route path="/cache" element={<CacheRedirect />} />
          <Route path="/config" element={<ConfigRedirect />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}
const where = () => screen.getByTestId('where').textContent;
const tabNames = () => screen.getAllByRole('tab').map(t => t.textContent);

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

describe('System page', () => {
  it('opens the Server tab by default and keeps the tab in the path', async () => {
    serve();
    await mount('/system');
    await waitFor(() => expect(where()).toBe('/system/server'));
    expect(await screen.findByText('inst-1')).toBeTruthy();
    expect(tabNames()).toEqual(['Server', 'Configuration', 'Health', 'Cache']);
    fireEvent.click(screen.getByRole('tab', { name: 'Health' }));
    await waitFor(() => expect(where()).toBe('/system/health'));
    expect(screen.getByRole('tab', { name: 'Health' }).getAttribute('aria-selected')).toBe('true');
  });

  it('the Server tab shows what the server sent and leaves out the rest', async () => {
    serve();
    await mount('/system/server');
    expect(await screen.findByText('RateBell')).toBeTruthy();
    expect(screen.getByText('1.0.0-beta.56')).toBeTruthy();
    expect(screen.getByText('Node.js')).toBeTruthy();
    expect(screen.getByText('inst-1')).toBeTruthy();
    expect(screen.getByText('dep-9')).toBeTruthy();
    expect(screen.getByText('darwin')).toBeTruthy();
    expect(screen.getByText('v26.1.0')).toBeTruthy();
    expect(screen.getByText('1d 2h')).toBeTruthy();
    // No `cpuCores` in the answer: the reading says what it is
    expect(screen.getByText('0.2 % of one core')).toBeTruthy();
    expect(screen.getAllByText('redis', { selector: 'span.font-mono' })).toHaveLength(2); // the event transport and the cache store
    expect(screen.getByText('durable')).toBeTruthy();
    expect(screen.getAllByText('Shared between the copies of the server')).toHaveLength(1);
  });

  it('shows the CPU as a share of the machine when the server sends the cores', async () => {
    serve({ '/api/v1/qcli/status': () => json({ ...STATUS, cpuUsagePercent: 116, cpuCores: 8 }) });
    await mount('/system/server');
    expect(await screen.findByText('14.5 % of 8 cores')).toBeTruthy();
    expect(screen.queryByText(/116/)).toBeNull();
  });

  it('leaves out a row the server does not send, and a service it does not have', async () => {
    serve({
      '/api/v1/qcli/status': () => json({ ...STATUS, instanceId: undefined, deploymentId: undefined, app: undefined, cpuUsagePercent: null }),
      '/api/v1/qcli/events/transport': () => json({ error: 'not found' }, 404),
      '/api/v1/qcli/cache/stats': () => json({ error: 'forbidden' }, 403),
    });
    await mount('/system/server');
    await screen.findByText('Node.js');
    for (const label of ['Instance id', 'Deployment id', 'Name', 'CPU', 'Event transport', 'Cache store']) expect(screen.queryByText(label)).toBeNull();
    expect(screen.getByText('Operating system')).toBeTruthy();
  });

  it('the Health tab lists the failing entries first, with their message', async () => {
    serve();
    await mount('/system/health');
    const list = await screen.findByRole('list', { name: 'Health' });
    const names = within(list).getAllByRole('listitem').map(li => li.getAttribute('data-service'));
    expect(names).toEqual(['b', 'c', 'a']);
    expect(within(list).getByText('connection refused')).toBeTruthy();
  });

  it('the Health tab sums up the entries: failing, not checked yet, or all healthy', async () => {
    const mk = (id: string, state: ServiceHealth['state']): ServiceHealth => ({ id, name: id, state });
    serve({ '/api/v1/qcli/status/services': () => json({ items: [mk('a', 'ok'), mk('b', 'failing'), mk('c', 'unknown')] }) });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('1 of 3 failing');
    cleanup();
    serve({ '/api/v1/qcli/status/services': () => json({ items: [mk('a', 'ok'), mk('c', 'unknown')] }) });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('1 of 2 healthy, 1 not checked yet');
    cleanup();
    serve({ '/api/v1/qcli/status/services': () => json({ items: [mk('a', 'ok'), mk('b', 'ok')] }) });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('All services are healthy (2)');
  });

  it('the Health summary counts the failing entries of the other copies too, and is shown when only they fail', async () => {
    const mk = (id: string, state: ServiceHealth['state']): ServiceHealth => ({ id, name: id, state });
    const copy = (self: boolean, health: Array<{ id: string; name: string; error?: string }>) => ({
      instanceId: self ? 'inst-1' : 'inst-2', self, role: 'all', version: '1', startedAt: '2026-12-25T10:00:00Z', host: self ? 'one' : 'two', heartbeatAge: 0,
      plugins: [], runs: { jobs: true, flows: true, outbox: true, groups: [] }, health, status: { cpu: 0, memory: 0 },
    });
    const copies = (health: Array<{ id: string; name: string }>) => () => json({ instanceId: 'inst-1', transport: 'redis', heartbeatSeconds: 5, items: [copy(true, []), copy(false, health)], problems: [] });
    serve({
      '/api/v1/qcli/status/services': () => json({ items: [mk('a', 'ok'), mk('b', 'ok')] }),
      '/api/v1/qcli/status/copies': copies([{ id: 'docker:x', name: 'Docker x' }]),
    });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('1 of 3 failing');
    cleanup();
    serve({
      '/api/v1/qcli/status/services': () => json({ items: [] }),
      '/api/v1/qcli/status/copies': copies([{ id: 'docker:x', name: 'Docker x' }, { id: 'cache', name: 'Cache' }]),
    });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('2 of 2 failing');
  });

  it('the Health summary words its numbers from 1,000 entries up (raw numbers, so the plural and the format both work)', async () => {
    const entries = Array.from({ length: 1234 }, (_, i): ServiceHealth => ({ id: `s${i}`, name: `s${i}`, state: 'ok' }));
    serve({ '/api/v1/qcli/status/services': () => json({ items: entries }) });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('All services are healthy (1,234)');
  });

  it('the Health summary counts an entry with an unknown state as not checked, not as healthy', async () => {
    serve({ '/api/v1/qcli/status/services': () => json({ items: [{ id: 'a', name: 'a', state: 'ok' }, { id: 'b', name: 'b', state: 'degraded' }] }) });
    await mount('/system/health');
    expect((await screen.findByTestId('health-summary')).textContent).toBe('1 of 2 healthy, 1 not checked yet');
  });

  it('sortHealth puts failing first, then no report, then working, by name', () => {
    const mk = (id: string, state: ServiceHealth['state']): ServiceHealth => ({ id, name: id, state });
    expect(sortHealth([mk('z', 'ok'), mk('b', 'failing'), mk('a', 'ok'), mk('a2', 'failing'), mk('u', 'unknown')]).map(s => s.id)).toEqual(['a2', 'b', 'u', 'a', 'z']);
  });

  it('the Health tab says so on a server without health entries', async () => {
    serve({ '/api/v1/qcli/status/services': () => json({ error: 'not found' }, 404) });
    await mount('/system/health');
    expect(await screen.findByText('This server does not report health entries.')).toBeTruthy();
  });

  it('shows no Cache tab without cache:read, and sends its link to the Server tab', async () => {
    permissions = ['admin:access'];
    serve();
    await mount('/system/cache');
    await waitFor(() => expect(where()).toBe('/system/server'));
    expect(tabNames()).toEqual(['Server', 'Health']);
    expect(Object.keys(routes).length).toBeGreaterThan(0);
  });

  it('shows no Cache tab on a server without the cache API', async () => {
    serve({ '/api/v1/qcli/cache/stats': () => json({ error: 'not found' }, 404) });
    await mount('/system/server');
    await screen.findByText('inst-1');
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Configuration', 'Health']));
  });

  it('a link to the Cache tab waits for the server to answer instead of leaving', async () => {
    serve();
    await mount('/system/cache?store=main&kq=x');
    expect(await screen.findByRole('group', { name: 'Store' }).catch(() => null)).toBeNull(); // one store: no switch
    expect(await screen.findByText('Namespaces')).toBeTruthy();
    expect(where()).toBe('/system/cache?store=main&kq=x');
  });

  it('/cache goes to /system/cache with its query string', async () => {
    serve();
    await mount('/cache?store=local&kq=a');
    await waitFor(() => expect(where()).toBe('/system/cache?store=local&kq=a'));
  });

  it('an unknown tab goes to the Server tab', async () => {
    serve();
    await mount('/system/nope');
    await waitFor(() => expect(where()).toBe('/system/server'));
  });

  it('a tab that fails stays in its own boundary: the others still open', async () => {
    serve({ '/api/v1/qcli/status': () => json({ error: 'boom' }, 500) });
    await mount('/system/server');
    expect(await screen.findByText('The server details could not be loaded')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Health' }));
    expect(await screen.findByText('Beta db')).toBeTruthy();
  });
});

describe('Configuration tab', () => {
  it('renders the configuration: providers, sections, search, and Save disabled while nothing changed', async () => {
    serve();
    await mount('/system/config');
    expect(await screen.findByRole('heading', { name: 'Greeting settings' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Configuration providers' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search settings' })).toBeTruthy();
    expect((screen.getByRole('button', { name: /^Save/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('tab', { name: 'Configuration', selected: true })).toBeTruthy();
    // The System page's own header is the only page title: the editor adds none of its own
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toContain('System');
    expect(screen.queryByRole('heading', { name: 'Configuration' })).toBeNull();
  });

  it('sits between Server and Health, and needs config:read (not cache:read)', async () => {
    permissions = ['admin:access', 'config:read'];
    serve();
    await mount('/system/server');
    expect(tabNames()).toEqual(['Server', 'Configuration', 'Health']);
  });

  it('without config:read there is no tab, and its address goes to the Server tab (as Cache does)', async () => {
    permissions = ['admin:access', 'cache:read'];
    serve();
    await mount('/system/config?provider=demo');
    await waitFor(() => expect(where()).toBe('/system/server'));
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Health', 'Cache']));
  });

  it('/config goes to /system/config with its query string and hash, replacing the history entry', async () => {
    serve();
    await mount('/config?provider=console-plugins&section=kanban&console-plugins.jobs.size=50&zz=a%20b#frag');
    await waitFor(() => expect(where()).toBe('/system/config?provider=console-plugins&section=kanban&console-plugins.jobs.size=50&zz=a%20b#frag'));
    expect(await screen.findByRole('heading', { name: 'Kanban' })).toBeTruthy();
  });

  it('/config without a query lands on the tab too', async () => {
    serve();
    await mount('/config');
    await waitFor(() => expect(where()).toBe('/system/config'));
  });

  it('a plugin settings link opens the tab at the plugin section', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    serve();
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/system/server']}>
          <Link to={pluginSettingsPath('kanban')}>kanban settings</Link>
          <Routes><Route path="/system/:tab?" element={<SystemPage />} /></Routes>
          <Where />
        </MemoryRouter>
      </I18nProvider>,
    );
    await act(async () => {});
    fireEvent.click(screen.getByText('kanban settings'));
    await waitFor(() => expect(where()).toBe('/system/config?provider=console-plugins&section=kanban'));
    const section = await screen.findByRole('region', { name: 'Kanban' });
    expect(section.getAttribute('data-highlighted')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Configuration', selected: true })).toBeTruthy();
  });

  it('a deep link waits for the session instead of bouncing to the Server tab', async () => {
    permissions = ['admin:access', 'config:read'];
    serve();
    await mount('/system/config?provider=console-plugins');
    expect(await screen.findByRole('heading', { name: 'Kanban' })).toBeTruthy();
    expect(where()).toBe('/system/config?provider=console-plugins');
  });

  it('shows an error of the configuration in its own tab only', async () => {
    serve({ '/api/v1/qcli/config': () => json({ error: 'boom' }, 500) });
    await mount('/system/config');
    expect(await screen.findByText(/Could not load the configuration/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Health' }));
    expect(await screen.findByText('Beta db')).toBeTruthy();
  });
});
