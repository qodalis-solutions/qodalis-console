// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import PluginsPage from './PluginsPage';
import { I18nProvider } from '../../i18n';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const PACKAGES = [
  { id: '@acme/cli-server-plugin-store', name: 'Store', version: '1.2.0', pluginId: 'store' },
  { id: '@qodalis/cli-server-plugin-users', name: 'Users', version: '1.0.0-beta.35' },
];

const GRAPH = {
  nodes: [
    { id: 'store', package: '@acme/cli-server-plugin-store', version: '1.2.0', status: 'needs-dependencies', source: 'marketplace' },
    { id: 'users', package: '@qodalis/cli-server-plugin-users', version: '1.0.0-beta.35', status: 'loaded', source: 'code' },
    { id: 'contacts', status: 'missing', provides: [] },
    { id: 'mailer', status: 'loaded', source: 'marketplace', provides: ['messaging.email'] },
    { id: 'weather', status: 'loaded' },
    { id: 'search', status: 'missing', provides: [] },
  ],
  edges: [
    { from: 'store', to: 'users', kind: 'requires', range: 'before:*', order: 'before', status: 'ok' },
    { from: 'store', to: 'contacts', kind: 'requires', range: '>=1.2', status: 'missing', message: 'contacts is not installed' },
    { from: 'store', to: 'mailer', kind: 'capability', capability: 'messaging.email', status: 'ok' },
    { from: 'store', to: 'weather', kind: 'optional', range: '*', status: 'ok' },
    { from: 'store', to: 'search', kind: 'optional', range: '*', status: 'missing', message: 'needs search: not installed' },
  ],
};

let graph: () => Response;
const requests: string[] = [];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  requests.length = 0;
  graph = () => json(GRAPH);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    if (url.endsWith('/plugins/dependencies')) return graph();
    if (/\/(console|dashboard|server)\/marketplace/.test(url)) return json({ error: 'Not found' }, 404);
    if (url.endsWith('/plugins/installed')) return json(PACKAGES);
    if (url.endsWith('/plugins')) return json([]);
    return json({ error: 'not found' }, 404);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Location() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{pathname + search}</div>;
}

function renderTab(path = '/plugins?tab=dependencies') {
  const [pathname, search] = path.split('?');
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : '' }]}>
        <PluginsPage />
        <Location />
      </MemoryRouter>
    </I18nProvider>,
  );
}

const location = () => screen.getByTestId('location').textContent;
const node = (id: string) => screen.getAllByTestId('graph-node').find(n => n.getAttribute('data-node') === id)!;

describe('Plugins → Dependencies', () => {
  it('is a tab kept in the URL', async () => {
    renderTab('/plugins');
    const tab = screen.getByRole('tab', { name: 'Dependencies' });
    expect(tab.getAttribute('aria-selected')).toBe('false');
    fireEvent.click(tab);
    expect(location()).toBe('/plugins?tab=dependencies');
    expect(screen.getByRole('tab', { name: 'Dependencies' }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('group', { name: 'Plugin dependency graph' })).toBeTruthy();
  });

  it('shows a skeleton while loading', async () => {
    let release: (r: Response) => void = () => {};
    graph = () => new Promise<Response>(resolve => { release = resolve; }) as unknown as Response;
    renderTab();
    expect((await screen.findByRole('status')).textContent).toBe('Loading the plugin dependencies…');
    release(json(GRAPH));
    expect(await screen.findByRole('group', { name: 'Plugin dependency graph' })).toBeTruthy();
  });

  it('draws the plugins taking part, coloured by status, with a summary and a legend', async () => {
    renderTab();
    await screen.findByRole('group', { name: 'Plugin dependency graph' });
    const nodes = screen.getAllByTestId('graph-node');
    expect(nodes.map(n => n.getAttribute('data-node')).sort()).toEqual(['contacts', 'mailer', 'search', 'store', 'users', 'weather']);
    expect(node('store').getAttribute('data-status')).toBe('needs-dependencies');
    expect(node('store').getAttribute('aria-label')).toBe('store 1.2.0, Needs other plugins');
    expect(node('contacts').getAttribute('aria-label')).toBe('contacts, missing: find it in the plugin store');
    expect(screen.getAllByTestId('graph-edge').map(e => e.getAttribute('data-status')).sort()).toEqual(['missing', 'missing', 'ok', 'ok', 'ok']);
    expect(screen.getByTestId('graph-summary').textContent).toBe('Plugins with dependencies: 1 · Problems: 1');
    expect(within(screen.getByRole('list', { name: 'Legend' })).getByText('Failed or missing')).toBeTruthy();
    // Dependencies left of the plugin that needs them
    const x = (id: string) => Number(/translate\(([\d.]+)/.exec(node(id).getAttribute('transform')!)![1]);
    expect(x('users')).toBeLessThan(x('store'));
  });

  it('lists every dependency with its status', async () => {
    renderTab();
    const list = await screen.findByTestId('edge-list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    const contacts = items.find(i => i.textContent?.includes('contacts'))!;
    expect(contacts.textContent).toContain('requires');
    expect(contacts.textContent).toContain('>=1.2');
    expect(within(contacts).getByText('Missing')).toBeTruthy();
    expect(within(contacts).getByText('contacts is not installed')).toBeTruthy();
    const mail = items.find(i => i.textContent?.includes('messaging.email'))!;
    expect(mail.textContent).toContain('capabilitymessaging.emailprovided bymailer');
  });

  it('draws an optional dependency that is not installed as neutral "Not installed", not as a problem', async () => {
    renderTab();
    await screen.findByRole('group', { name: 'Plugin dependency graph' });
    expect(node('search').getAttribute('data-status')).toBe('absent');
    expect(node('search').getAttribute('aria-label')).toBe('search, optional, not installed: find it in the plugin store');
    expect(node('search').querySelector('rect')!.getAttribute('class')).not.toContain('error');
    expect(node('contacts').querySelector('rect')!.getAttribute('class')).toContain('stroke-error');
    const edges = screen.getAllByTestId('graph-edge');
    expect(edges.filter(e => e.getAttribute('class')!.includes('stroke-error'))).toHaveLength(1);
    expect(within(screen.getByRole('list', { name: 'Legend' })).getByText('Optional, not installed')).toBeTruthy();
    expect(screen.getByTestId('graph-summary').textContent).toContain('Problems: 1');
    const row = within(screen.getByTestId('edge-list')).getAllByRole('listitem').find(i => i.textContent?.includes('search'))!;
    expect(within(row).getByTestId('edge-status').textContent).toBe('Not installed');
    expect(within(row).queryByText('Missing')).toBeNull();
  });

  it('keeps the status on the first line of a row with a message', async () => {
    renderTab();
    const row = within(await screen.findByTestId('edge-list')).getAllByRole('listitem').find(i => i.textContent?.includes('search'))!;
    // The badge is the row's own column, beside the text (not after the message line)
    expect(row.lastElementChild).toBe(within(row).getByTestId('edge-status'));
    expect(row.firstElementChild!.textContent).toContain('needs search: not installed');
  });

  it('hints that a wide graph scrolls sideways, with fades on the sides that have more', async () => {
    renderTab();
    const scroller = await screen.findByTestId('graph-scroller');
    expect(screen.queryByTestId('graph-scroll-hint')).toBeNull();
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 432 });
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 340 });
    fireEvent.scroll(scroller);
    expect(screen.getByTestId('graph-scroll-hint').textContent).toBe('↔ Scroll sideways to see the whole graph');
    expect(screen.getByTestId('graph-fade-right')).toBeTruthy();
    expect(screen.queryByTestId('graph-fade-left')).toBeNull();
    scroller.scrollLeft = 92;
    fireEvent.scroll(scroller);
    expect(screen.queryByTestId('graph-fade-right')).toBeNull();
    expect(screen.getByTestId('graph-fade-left')).toBeTruthy();
    // The drawing keeps room after its last node
    expect(scroller.firstElementChild!.getAttribute('class')).toContain('pr-4');
  });

  it('opens a plugin on click, Enter or Space; a missing one in the marketplace', async () => {
    renderTab();
    await screen.findByRole('group', { name: 'Plugin dependency graph' });
    expect(node('store').getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(node('store'), { key: 'Enter' });
    expect(location()).toBe(`/plugins/${encodeURIComponent('@acme/cli-server-plugin-store')}`);
  });

  it('opens a dependency nobody has in the marketplace', async () => {
    renderTab();
    await screen.findByRole('group', { name: 'Plugin dependency graph' });
    fireEvent.click(node('contacts'));
    expect(location()).toBe('/plugins?tab=marketplace&kind=server&q=contacts');
  });

  it('opens an installed dependency with Space', async () => {
    renderTab();
    await screen.findByRole('group', { name: 'Plugin dependency graph' });
    fireEvent.keyDown(node('users'), { key: ' ' });
    expect(location()).toBe(`/plugins/${encodeURIComponent('@qodalis/cli-server-plugin-users')}`);
  });

  it('says so when no plugin declares dependencies', async () => {
    graph = () => json({ nodes: GRAPH.nodes.filter(n => n.status !== 'missing'), edges: [] });
    renderTab();
    expect(await screen.findByText('No plugin declares dependencies')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Plugin dependency graph' })).toBeNull();
  });

  it('asks to update a server without dependencies, never an error', async () => {
    graph = () => json({ error: 'Plugin not found', code: 'PLUGIN_NOT_FOUND' }, 404);
    renderTab();
    expect(await screen.findByText('This server does not report plugin dependencies')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a failure with Retry', async () => {
    graph = () => json({ error: 'boom' }, 500);
    renderTab();
    expect(await screen.findByText('Could not load the plugin dependencies')).toBeTruthy();
    graph = () => json(GRAPH);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('group', { name: 'Plugin dependency graph' })).toBeTruthy();
    await waitFor(() => expect(requests.filter(r => r.endsWith('/plugins/dependencies'))).toHaveLength(2));
  });
});
