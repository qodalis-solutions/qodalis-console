// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import App from '../App';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';
import { FakeWebSocket, installFakeServer, type FakeServer } from '../test/fakes';
import { loadExtension } from '../pages/extension/loadExtension';
import { mergeExtensions } from './ExtensionsContext';

vi.mock('../pages/terminal/TerminalPage', () => ({ default: () => <div>embedded terminal</div> }));
vi.mock('../pages/extension/loadExtension', async original => ({
  ...(await original<typeof import('../pages/extension/loadExtension')>()),
  loadExtension: vi.fn(),
}));

const EXTENSIONS = '/api/v1/qcli/console/extensions';
const JOBS = { id: 'jobs', title: 'Jobs', icon: '⏱', group: 'operations', order: 10, entry: '/qcli/modules/jobs/extension.js' };
const KANBAN = {
  id: 'kanban', title: 'Kanban', icon: '🗂️', group: 'operations', order: 20, entry: '/qcli/modules/kanban/extension.js', source: 'marketplace',
};

function Location() {
  const { pathname, search } = useLocation();
  return <div data-testid="location" hidden>{`${pathname}${search}`}</div>;
}

function renderApp(path = '/') {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Location />
      </MemoryRouter>
    </I18nProvider>,
  );
}

let server: FakeServer;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  FakeWebSocket.install();
  server = installFakeServer({ routes: { [EXTENSIONS]: { extensions: [JOBS] } } });
  setToken('good-token');
  vi.mocked(loadExtension).mockReset();
  vi.mocked(loadExtension).mockResolvedValue({ mount: (el: HTMLElement) => { el.textContent = 'kanban board'; } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The events socket, open. */
async function openSocket(): Promise<FakeWebSocket> {
  await waitFor(() => expect(FakeWebSocket.live).toHaveLength(1));
  const socket = FakeWebSocket.live[0];
  act(() => socket.open());
  return socket;
}

const extensionLoads = () => server.requests.filter(p => p === EXTENSIONS).length;

describe('live refresh of the extensions (dashboard:extensions-changed)', () => {
  it('adds a newly installed page to the sidebar without a reload', async () => {
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    expect(nav.queryByRole('link', { name: /Kanban/ })).toBeNull();
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    act(() => socket.emit({ type: 'dashboard:extensions-changed' }));

    const link = await nav.findByRole('link', { name: /Kanban/ });
    expect(link.getAttribute('href')).toBe('/x/kanban');
    expect(extensionLoads()).toBe(2);
  });

  it('drops a removed page from the sidebar', async () => {
    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Kanban/ });
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS] };
    act(() => socket.emit({ type: 'dashboard:extensions-changed' }));

    await waitFor(() => expect(nav.queryByRole('link', { name: /Kanban/ })).toBeNull());
    expect(nav.getByRole('link', { name: /Jobs/ })).toBeTruthy();
    // The page the user is on stays
    expect(screen.getByTestId('location').textContent).toBe('/');
  });

  it('leaves a removed page that is open for Plugins, which says so', async () => {
    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    renderApp('/x/kanban');
    expect(await screen.findByText('kanban board')).toBeTruthy();
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS] };
    act(() => socket.emit({ type: 'dashboard:extensions-changed' }));

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/plugins'));
    expect(await screen.findByText('The page Kanban was removed from the Console.')).toBeTruthy();
    expect(screen.queryByText('This page is not available')).toBeNull();
  });

  it('keeps an open page that is still there after a change', async () => {
    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    renderApp('/x/kanban');
    expect(await screen.findByText('kanban board')).toBeTruthy();
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [{ ...KANBAN, version: '2.0.0' }, JOBS] };
    act(() => socket.emit({ type: 'dashboard:extensions-changed' }));

    await waitFor(() => expect(extensionLoads()).toBe(2));
    expect(screen.getByTestId('location').textContent).toBe('/x/kanban');
  });

  it('keeps the pages when the reload fails', async () => {
    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Kanban/ });
    const socket = await openSocket();

    vi.mocked(fetch).mockImplementationOnce(async () => new Response('boom', { status: 500 }));
    act(() => socket.emit({ type: 'dashboard:extensions-changed' }));

    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === EXTENSIONS)).toHaveLength(2));
    expect(nav.getByRole('link', { name: /Kanban/ })).toBeTruthy();
  });

  it('ignores other events', async () => {
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    act(() => socket.emit({ type: 'config:changed' }));
    await new Promise(r => setTimeout(r, 20));
    expect(extensionLoads()).toBe(1);
    expect(nav.queryByRole('link', { name: /Kanban/ })).toBeNull();
  });
});

describe('servers from before and after the rename to Qodalis Console', () => {
  const OLD_EXTENSIONS = '/api/v1/qcli/dashboard/extensions';
  const notFound = () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });

  it('an old server: the pages from the old route, refreshed on dashboard:extensions-changed at the old route only', async () => {
    server.routes[EXTENSIONS] = notFound();
    server.routes[OLD_EXTENSIONS] = { extensions: [JOBS] };
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    const socket = await openSocket();

    server.routes[OLD_EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    act(() => socket.emit({ type: 'dashboard:extensions-changed' }));
    await nav.findByRole('link', { name: /Kanban/ });
    // The new route was asked once; afterwards the old one is remembered
    expect(server.requests.filter(p => p === EXTENSIONS)).toHaveLength(1);
    expect(server.requests.filter(p => p === OLD_EXTENSIONS)).toHaveLength(2);
  });

  it('a new server sending console:extensions-changed and dashboard:extensions-changed for one change: one reload', async () => {
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    act(() => {
      socket.emit({ type: 'console:extensions-changed' });
      socket.emit({ type: 'dashboard:extensions-changed' });
    });
    await nav.findByRole('link', { name: /Kanban/ });
    await new Promise(r => setTimeout(r, 20));
    expect(extensionLoads()).toBe(2);
  });

  it('a new server sending only console:extensions-changed', async () => {
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    act(() => socket.emit({ type: 'console:extensions-changed' }));
    await nav.findByRole('link', { name: /Kanban/ });
    expect(extensionLoads()).toBe(2);
  });
});

describe('hiding a page from the menu (config:changed of the console provider)', () => {
  const changed = (provider: string) => ({ type: 'config:changed', provider, section: 'navigation', keys: ['hiddenPages'], version: '2', requiresRestart: false });

  it('drops the page from the sidebar without a reload, and puts it back', async () => {
    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Kanban/ });
    const socket = await openSocket();

    server.routes[EXTENSIONS] = { extensions: [JOBS, { ...KANBAN, menu: false }] };
    act(() => socket.emit(changed('console')));
    await waitFor(() => expect(nav.queryByRole('link', { name: /Kanban/ })).toBeNull());
    expect(nav.getByRole('link', { name: /Jobs/ })).toBeTruthy();
    expect(extensionLoads()).toBe(2);

    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    act(() => socket.emit(changed('console')));
    await nav.findByRole('link', { name: /Kanban/ });
  });

  it('ignores the changes of other providers', async () => {
    renderApp('/');
    await within(await screen.findByRole('navigation')).findByRole('link', { name: /Jobs/ });
    const socket = await openSocket();
    act(() => socket.emit(changed('logs')));
    await new Promise(r => setTimeout(r, 20));
    expect(extensionLoads()).toBe(1);
  });

  it('keeps the hidden page in the command palette', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    server.routes[EXTENSIONS] = { extensions: [JOBS, { ...KANBAN, menu: false }] };
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    expect(nav.queryByRole('link', { name: /Kanban/ })).toBeNull();

    await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });
    const palette = within(await screen.findByRole('dialog')).getByRole('combobox');
    fireEvent.change(palette, { target: { value: 'kanban' } });
    expect(await screen.findByRole('option', { name: /Kanban/ })).toBeTruthy();
  });
});

describe('mergeExtensions', () => {
  it('keeps the previous object of every unchanged entry and the same array when nothing changed', () => {
    const prev = [{ ...JOBS }, { ...KANBAN }] as never[];
    const same = mergeExtensions(prev, [{ ...JOBS }, { ...KANBAN }] as never[]);
    expect(same).toBe(prev);
    const next = mergeExtensions(prev, [{ ...JOBS, menu: false }, { ...KANBAN }] as never[]);
    expect(next).not.toBe(prev);
    expect(next[0]).not.toBe(prev[0]);
    expect(next[1]).toBe(prev[1]);
  });

  it('follows additions, removals and order', () => {
    const prev = [{ ...JOBS }, { ...KANBAN }] as never[];
    expect(mergeExtensions(prev, [{ ...KANBAN }] as never[])).toEqual([KANBAN]);
    expect(mergeExtensions(prev, [{ ...KANBAN }, { ...JOBS }] as never[])[0]).toBe(prev[1]);
  });
});

describe('config:changed of the console provider', () => {
  it('replaces only the changed extension: an open page of another one is not mounted again', async () => {
    server.routes[EXTENSIONS] = { extensions: [JOBS, KANBAN] };
    const mount = vi.fn((el: HTMLElement) => { el.textContent = 'kanban board'; });
    vi.mocked(loadExtension).mockResolvedValue({ mount });
    renderApp('/x/kanban');
    expect(await screen.findByText('kanban board')).toBeTruthy();
    const socket = await openSocket();
    expect(mount).toHaveBeenCalledTimes(1);

    server.routes[EXTENSIONS] = { extensions: [{ ...JOBS, menu: false }, KANBAN] };
    act(() => socket.emit({ type: 'config:changed', provider: 'console' }));
    await waitFor(() => expect(extensionLoads()).toBe(2));
    await new Promise(r => setTimeout(r, 30));
    expect(mount).toHaveBeenCalledTimes(1);
    expect(vi.mocked(loadExtension)).toHaveBeenCalledTimes(1);
  });
});
