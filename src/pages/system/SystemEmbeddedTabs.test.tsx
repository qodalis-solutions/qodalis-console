// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import SystemPage from './SystemPage';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { resetCacheSupport } from '../../hooks/useCacheSupport';

let permissions = ['*'];
let extensions: Record<string, unknown>[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

const mounted = vi.hoisted(() => ({ paths: [] as string[] }));
vi.mock('../extension/loadExtension', async original => ({
  ...(await original<typeof import('../extension/loadExtension')>()),
  loadExtension: async () => ({
    mount: (el: HTMLElement, ctx: { path: string }) => {
      mounted.paths.push(ctx.path);
      el.textContent = `tokens module at ${ctx.path}`;
    },
  }),
}));

const TOKENS = { id: 'tokens', title: 'API tokens', group: 'access', entry: '/qd/modules/tokens/extension.js' };
const CONN = '/api/v1/qd/connections';
const SEC = '/api/v1/qd/secrets';

let routes: Record<string, () => Response> = {};
function serve(over: Record<string, () => Response> = {}) {
  routes = {
    '/api/v1/qd/status': () => json({ uptimeSeconds: 1, platform: 'node', os: 'darwin', app: { name: 'X' } }),
    '/api/v1/qd/version': () => json({ version: '1.0.0' }),
    '/api/v1/qd/capabilities': () => json({ version: '1.0.0' }),
    '/api/v1/qd/events/transport': () => json({ name: 'memory', durable: false, instanceId: 'i', instances: 1, groups: [] }),
    '/api/v1/qd/config': () => json({ providers: [] }),
    '/api/v1/qd/cache/stats': () => json({ error: 'nf' }, 404),
    '/api/v1/qd/status/services': () => json({ items: [] }),
    [`${CONN}/types`]: () => json([{ id: 'postgres', title: 'PostgreSQL', kind: 'sql', fields: [] }]),
    [CONN]: () => json({ items: [{ name: 'main', type: 'postgres', kind: 'sql', settings: {}, secrets: {}, isDefault: false, origin: 'stored', version: 1, usedBy: { total: 0, settings: 0, sources: 0 } }], total: 31 }),
    [`${SEC}/status`]: () => json({ backend: 'file', keySource: 'env', kid: 'k', previousKids: [], unreadable: 0, needsRekey: 0, writable: true, plainTextSettings: [] }),
    [SEC]: () => json({ items: [{ name: 'smtp.password', owner: null, managed: false, version: 1, readable: true, usedBy: { settings: 0, connections: 0 } }], total: 1 }),
    ...over,
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => routes[String(input).split('?')[0]]?.() ?? json({ error: 'not found' }, 404)));
}
const NO_CONN = { [`${CONN}/types`]: () => json({ error: 'nf' }, 404), [CONN]: () => json({ error: 'nf' }, 404) };
const NO_SEC = { [`${SEC}/status`]: () => json({ error: 'nf' }, 404), [SEC]: () => json({ error: 'nf' }, 404) };

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
async function mount(path: string) {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/system/:tab?" element={<SystemPage />} />
          <Route path="/system/:tab/*" element={<SystemPage />} />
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
  extensions = [TOKENS];
  mounted.paths.length = 0;
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('good-token');
  resetCacheSupport();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('System page: connections, secrets and API tokens', () => {
  it('shows the three tabs to a user who may see them, after Configuration', async () => {
    serve();
    await mount('/system/server');
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Configuration', 'Connections', 'Secrets', 'API tokens', 'Health', 'Error pages']));
  });

  it('leaves out Connections for a user without connections:read, Secrets without secrets:read', async () => {
    permissions = ['admin:access', 'secrets:read'];
    serve();
    await mount('/system/server');
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Secrets', 'API tokens', 'Health']));
  });

  it('leaves out a tab whose API the server does not have (an older server): the page is as before', async () => {
    extensions = [];
    serve({ ...NO_CONN, ...NO_SEC });
    await mount('/system/server');
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Configuration', 'Health', 'Error pages']));
  });

  it('shows API tokens only when the server has that extension', async () => {
    extensions = [];
    serve();
    await mount('/system/server');
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Configuration', 'Connections', 'Secrets', 'Health', 'Error pages']));
  });

  it('opens Connections by its address, with the pager and search of the list kept in the URL', async () => {
    serve();
    await mount('/system/connections?q=ma&page=2&size=10');
    expect(await screen.findByText('main')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Connections' }).getAttribute('aria-selected')).toBe('true');
    expect(where()).toBe('/system/connections?q=ma&page=2&size=10');
    const asked = vi.mocked(fetch).mock.calls.map(c => String(c[0])).find(u => u.startsWith(`${CONN}?`))!;
    expect(new URL(asked, 'http://x').searchParams.get('q')).toBe('ma');
    expect(new URL(asked, 'http://x').searchParams.get('page')).toBe('2');
    // The tab does not repeat the page's own header
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('opens Secrets by its address', async () => {
    serve();
    await mount('/system/secrets');
    expect(await screen.findByText('smtp.password')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Secrets' }).getAttribute('aria-selected')).toBe('true');
  });

  it('switching tabs drops the other tab\'s query string', async () => {
    serve();
    await mount('/system/connections?q=ma');
    await screen.findByText('main');
    fireEvent.click(screen.getByRole('tab', { name: 'Secrets' }));
    await waitFor(() => expect(where()).toBe('/system/secrets'));
  });

  it('embeds the tokens module below /system/tokens with its own sub-path and query', async () => {
    serve();
    await mount('/system/tokens/abc?all=true');
    expect(await screen.findByText('tokens module at /abc?all=true')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'API tokens' }).getAttribute('aria-selected')).toBe('true');
    expect(where()).toBe('/system/tokens/abc?all=true');
  });

  it('sends the address of a tab the user may not see to the Server tab', async () => {
    permissions = ['admin:access'];
    serve();
    await mount('/system/connections');
    await waitFor(() => expect(where()).toBe('/system/server'));
  });

  it('sends /system/secrets to Server on a server without the secrets API', async () => {
    serve(NO_SEC);
    await mount('/system/secrets');
    await waitFor(() => expect(where()).toBe('/system/server'));
  });

  it('keeps the tokens tab out of the tab bar when an administrator hid the page, but a deep link still opens it', async () => {
    extensions = [{ ...TOKENS, menu: false }];
    serve();
    await mount('/system/server');
    await waitFor(() => expect(tabNames()).toEqual(['Server', 'Configuration', 'Connections', 'Secrets', 'Health', 'Error pages']));
    cleanup();
    await mount('/system/tokens');
    expect(await screen.findByText('tokens module at /')).toBeTruthy();
    expect(tabNames()).toContain('API tokens');
  });
});
