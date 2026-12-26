// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { ConsoleExtension, ConsoleExtensionContext } from '@qodalis/console-kit';
// An extension written against the kit before the rename to Qodalis Console (the deprecated names)
import { defineExtension, useQueryParams, useDashboard, type DashboardExtension, type DashboardExtensionContext } from '@qodalis/console-kit';
import ExtensionPage from './ExtensionPage';
import { loadExtension } from './loadExtension';
import { AuthProvider } from '../../context/AuthContext';
import { ExtensionsProvider } from '../../context/ExtensionsContext';
import { I18nProvider } from '../../i18n';
import { navigation, setToken } from '../../api/client';

vi.mock('./loadExtension', async original => ({
  ...(await original<typeof import('./loadExtension')>()),
  loadExtension: vi.fn(),
}));

const MARKETPLACE = {
  id: 'marketplace',
  title: 'Marketplace',
  titles: { de: 'Marktplatz' },
  permission: 'marketplace:moderate',
  entry: '/qcli/marketplace/admin/extension.js',
  styles: ['/qcli/marketplace/admin/extension.css'],
  version: '0.1.0',
};
const OPEN = { id: 'hello', title: 'Hello', entry: '/hello.js' };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let session: Response | (() => Response);
let extensions: unknown;
const requests: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('tok');
  requests.length = 0;
  document.head.querySelectorAll('link[data-qcli-extension-style]').forEach(l => l.remove());
  extensions = { extensions: [MARKETPLACE, OPEN] };
  session = () => json({ user: { id: 'u1', name: 'root', email: 'root@example.com' }, permissions: ['marketplace:*'] });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (url.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (url.endsWith('/console/extensions')) return json(extensions);
    if (url.endsWith('/sessions/current')) return typeof session === 'function' ? session() : session;
    if (url.endsWith('/api/v1/qcli/marketplace/stats')) return json({ plugins: 42 });
    if (url.endsWith('/expired')) return json({ error: 'Unauthorized' }, 401);
    return json({ error: 'not found' }, 404);
  }));
  vi.mocked(loadExtension).mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const where = { path: '' };
function LocationProbe() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    where.path = `${pathname}${search}`;
  }, [pathname, search]);
  return null;
}

function renderPage(path: string) {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <ExtensionsProvider>
            <Routes>
              <Route path="/x/:id/*" element={<ExtensionPage />} />
              <Route path="*" element={<div>elsewhere</div>} />
            </Routes>
            <LocationProbe />
          </ExtensionsProvider>
        </AuthProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
}

/** An extension recording its mount, context and cleanup. */
function fakeExtension() {
  const calls = { contexts: [] as ConsoleExtensionContext[], cleanups: 0, paths: [] as string[], themes: [] as string[] };
  const extension: ConsoleExtension = {
    mount(element, context) {
      calls.contexts.push(context);
      element.innerHTML = `<p>mounted ${context.extension.id} for ${context.user.name}</p>`;
      const offPath = context.onPathChange(path => calls.paths.push(path));
      const offTheme = context.onThemeChange(theme => calls.themes.push(theme));
      return () => {
        offPath();
        offTheme();
        calls.cleanups++;
      };
    },
  };
  return { extension, calls };
}

describe('ExtensionPage', () => {
  it('injects the styles once, mounts the module with the context, and cleans up when left', async () => {
    const { extension, calls } = fakeExtension();
    vi.mocked(loadExtension).mockResolvedValue(extension);
    const view = renderPage('/x/marketplace/plugins/abc?tab=log');

    expect(await screen.findByText('mounted marketplace for root')).toBeTruthy();
    expect(loadExtension).toHaveBeenCalledWith(MARKETPLACE.entry, 0);
    const links = document.head.querySelectorAll('link[data-qcli-extension-style]');
    expect([...links].map(l => l.getAttribute('href'))).toEqual([MARKETPLACE.styles[0]]);

    // The module's styles apply only inside its own mount: the class and the extension's id
    const mounted = screen.getByText('mounted marketplace for root').parentElement!;
    expect(mounted.className).toBe('qcli-extension');
    expect(mounted.getAttribute('data-qcli-ext')).toBe('marketplace');

    const context = calls.contexts[0];
    expect(context.extension).toEqual(MARKETPLACE);
    expect(context.user).toEqual({ id: 'u1', name: 'root', email: 'root@example.com' });
    expect(context.permissions).toEqual(['marketplace:*']);
    expect(context.hasPermission('marketplace:moderate')).toBe(true);
    expect(context.hasPermission('users:read')).toBe(false);
    expect(context.path).toBe('/plugins/abc?tab=log');
    expect(context.language).toBe('en');
    expect(context.apiBase).toBe(window.location.origin);
    expect(context.apiVersion).toBe(1);
    expect(context.consoleVersion).toMatch(/^\d+\.\d+\.\d+/);
    // Kept for extensions built against the old kit
    expect(context.dashboardVersion).toBe(context.consoleVersion);

    // Its own routing below /x/<id>
    act(() => context.navigate('/log'));
    expect(where.path).toBe('/x/marketplace/log');
    await waitFor(() => expect(calls.paths).toEqual(['/log']));
    expect(context.path).toBe('/log');

    // The theme follows the page
    act(() => { document.documentElement.dataset.qcliTheme = 'light'; });
    await waitFor(() => expect(calls.themes).toEqual(['light']));
    expect(context.theme).toBe('light');

    view.unmount();
    expect(calls.cleanups).toBe(1);
  });

  it('fetch sends the dashboard token and JSON headers; a 401 signs the user out', async () => {
    const { extension, calls } = fakeExtension();
    vi.mocked(loadExtension).mockResolvedValue(extension);
    const toSignIn = vi.spyOn(navigation, 'toSignIn').mockImplementation(() => {});
    renderPage('/x/marketplace');
    await screen.findByText('mounted marketplace for root');
    const context = calls.contexts[0];

    const res = await context.fetch('/api/v1/qcli/marketplace/stats', { method: 'POST', body: '{}' });
    expect(await res.json()).toEqual({ plugins: 42 });
    const sent = requests.find(r => r.url.endsWith('/marketplace/stats'))!;
    expect(sent.url).toBe(`${window.location.origin}/api/v1/qcli/marketplace/stats`);
    const headers = new Headers(sent.init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer tok');
    expect(headers.get('Content-Type')).toBe('application/json');

    // No token for other origins
    await context.fetch('https://elsewhere.example.com/x');
    expect(new Headers(requests.at(-1)!.init?.headers).get('Authorization')).toBeNull();

    expect((await context.fetch('/expired')).status).toBe(401);
    expect(toSignIn).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('qcli_admin_token')).toBeNull();
  });

  it('shows the error panel with the version when loading fails, and Retry loads a fresh copy', async () => {
    const { extension } = fakeExtension();
    vi.mocked(loadExtension).mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module')).mockResolvedValue(extension);
    renderPage('/x/marketplace');

    expect(await screen.findByText('Marketplace could not be loaded')).toBeTruthy();
    expect(screen.getByText('Failed to fetch dynamically imported module')).toBeTruthy();
    expect(screen.getByText('Version 0.1.0')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('mounted marketplace for root')).toBeTruthy();
    expect(loadExtension).toHaveBeenLastCalledWith(MARKETPLACE.entry, 1);
    expect(screen.queryByText('Marketplace could not be loaded')).toBeNull();
  });

  it('shows the error panel when mount throws', async () => {
    vi.mocked(loadExtension).mockResolvedValue({ mount: () => { throw new Error('boom'); } });
    renderPage('/x/hello');
    expect(await screen.findByText('Hello could not be loaded')).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
  });

  it('hides an extension whose permission the user lacks', async () => {
    session = () => json({ user: { id: 'u2', name: 'viewer' }, permissions: ['commands:read'] });
    renderPage('/x/marketplace');
    expect(await screen.findByText('This page is not available')).toBeTruthy();
    expect(loadExtension).not.toHaveBeenCalled();
  });

  it('on a server without sessions (one admin account), the user holds every permission', async () => {
    session = () => json({ error: 'not found' }, 404);
    const { extension, calls } = fakeExtension();
    vi.mocked(loadExtension).mockResolvedValue(extension);
    renderPage('/x/marketplace');
    expect(await screen.findByText(/mounted marketplace/)).toBeTruthy();
    expect(calls.contexts[0].permissions).toEqual(['*']);
    // The Console account's name (read live: here the sign-in check finishes after the mount)
    await waitFor(() => expect(calls.contexts[0].user).toEqual({ id: 'root', name: 'root' }));
  });

  it('a session that cannot be read holds no permission: only extensions without one show', async () => {
    session = () => json({ error: 'boom' }, 500);
    renderPage('/x/marketplace');
    expect(await screen.findByText('This page is not available')).toBeTruthy();
    expect(loadExtension).not.toHaveBeenCalled();

    cleanup();
    const { extension } = fakeExtension();
    vi.mocked(loadExtension).mockResolvedValue(extension);
    renderPage('/x/hello');
    expect(await screen.findByText(/mounted hello/)).toBeTruthy();
  });

  it('a server without the endpoint has no extensions', async () => {
    extensions = undefined;
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/mode')) return json({ mode: 'password' });
      if (url.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
      return json({ error: 'not found' }, 404);
    });
    renderPage('/x/hello');
    expect(await screen.findByText('This page is not available')).toBeTruthy();
  });
});

describe('extension page query', () => {
  it('a query-only change of the same page (a page cleaning its own query) does not mount the page again', async () => {
    let mounts = 0;
    let cleanups = 0;
    let context!: ConsoleExtensionContext;
    vi.mocked(loadExtension).mockResolvedValue({
      mount(element, ctx) {
        mounts++;
        context = ctx;
        element.textContent = 'page';
        return () => { cleanups++; };
      },
    });
    renderPage('/x/hello/account?identity=confirm&code=abc');
    await screen.findByText('page');
    expect(context.path).toBe('/account?identity=confirm&code=abc');

    act(() => context.navigate('/account', { replace: true }));
    await waitFor(() => expect(where.path).toBe('/x/hello/account'));
    act(() => context.navigate('/account?tab=2', { replace: true }));
    await waitFor(() => expect(where.path).toBe('/x/hello/account?tab=2'));
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(context.path).toBe('/account?tab=2');
    expect(mounts).toBe(1);
    expect(cleanups).toBe(0);
  });
});

describe('extension page query (React page)', () => {
  it('a defineExtension page cleaning its own query is not mounted again', async () => {
    const seen = { mounts: 0, unmounts: 0 };
    function Page() {
      const [params, setParams] = useQueryParams();
      useEffect(() => { seen.mounts++; return () => { seen.unmounts++; }; }, []);
      return <button onClick={() => setParams(() => new URLSearchParams())}>clean {params.toString()}</button>;
    }
    vi.mocked(loadExtension).mockResolvedValue(defineExtension(Page, {
      serverPlugin: { id: 'hello', title: 'Hello', packages: {}, api: '/api/hello' },
    }));
    renderPage('/x/hello?identity=confirm&code=abc');
    fireEvent.click(await screen.findByText(/clean identity=confirm/));
    await waitFor(() => expect(where.path).toBe('/x/hello/'));
    await screen.findByText('clean');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(seen).toEqual({ mounts: 1, unmounts: 0 });
  });
});

describe('extension page loading', () => {
  it('shows one page skeleton while the extensions load, then while the module loads, then the page', async () => {
    let answerExtensions!: () => void;
    let answerModule!: (module: ConsoleExtension) => void;
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/console/extensions')
        ? new Promise<Response>(resolve => { answerExtensions = () => resolve(json(extensions)); })
        : base(input, init)));
    vi.mocked(loadExtension).mockImplementation(() => new Promise(resolve => { answerModule = resolve; }));
    renderPage('/x/hello');

    // The list of extensions: a page skeleton
    await waitFor(() => expect(answerExtensions).toBeTypeOf('function'));
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    expect(screen.getByRole('status').querySelector('.rounded-xl')).not.toBeNull();

    // The module: the same page skeleton, named after the page
    await act(async () => answerExtensions());
    await waitFor(() => expect(answerModule).toBeTypeOf('function'));
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('Loading Hello…');

    await act(async () => answerModule({ mount: el => { el.textContent = 'Hello page'; } }));
    expect(await screen.findByText('Hello page')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('extension page layout while the module appears', () => {
  it('stacks the skeleton and the module in one grid cell and lets clicks through, so the first click on the page is not lost', async () => {
    let mounted!: () => void;
    const clicked = vi.fn();
    vi.mocked(loadExtension).mockResolvedValue({
      mount: el => {
        const button = document.createElement('button');
        button.textContent = 'New article';
        button.onclick = clicked;
        el.appendChild(button);
        mounted();
        // The skeleton stays until the host has set its state: the module is already on screen
        return new Promise<void>(() => {});
      },
    });
    const seen = new Promise<void>(resolve => { mounted = resolve; });
    renderPage('/x/hello');
    await seen;
    const skeleton = await screen.findByTestId('extension-skeleton');
    const target = document.querySelector('[data-extension="hello"]') as HTMLElement;
    // Same cell: the module does not sit below the skeleton, so nothing moves when the skeleton goes
    expect(skeleton.parentElement).toBe(target.parentElement);
    expect(skeleton.parentElement!.className).toContain('grid');
    for (const el of [skeleton, target]) {
      expect(el.className).toContain('col-start-1');
      expect(el.className).toContain('row-start-1');
    }
    // The overlay does not take the click
    expect(skeleton.className).toContain('pointer-events-none');
    fireEvent.click(screen.getByRole('button', { name: 'New article' }));
    expect(clicked).toHaveBeenCalledTimes(1);
  });
});

describe('extensions built against the kit before the rename to Qodalis Console', () => {
  it('mounts a plain module reading context.dashboardVersion', async () => {
    const seen: DashboardExtensionContext[] = [];
    const legacy: DashboardExtension = {
      mount(element, context) {
        seen.push(context);
        element.innerHTML = `<p>old page on ${context.dashboardVersion}</p>`;
      },
    };
    vi.mocked(loadExtension).mockResolvedValue(legacy);
    renderPage('/x/hello');
    expect(await screen.findByText(/^old page on \d+\.\d+\.\d+/)).toBeTruthy();
    expect(seen[0].dashboardVersion).toBe(seen[0].consoleVersion);
  });

  it('mounts a defineExtension page using useDashboard()', async () => {
    vi.mocked(loadExtension).mockResolvedValue(defineExtension(() => {
      const { user, dashboardVersion, extension } = useDashboard();
      return <p>{`${extension.id} for ${user.name} on ${dashboardVersion ? 'a version' : 'nothing'}`}</p>;
    }));
    renderPage('/x/hello');
    expect(await screen.findByText('hello for root on a version')).toBeTruthy();
  });
});
