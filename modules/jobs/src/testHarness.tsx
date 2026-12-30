import { act } from '@testing-library/react';
import { vi } from 'vitest';
import type { ConsoleExtension, ConsoleExtensionContext, PageContextValue } from '@qodalis/console-kit';
import extension from './index';

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Where the Console shows the module: links inside it start here. */
export const PAGE_URL = '/qd/admin/x/jobs';

/**
 * The module mounted as the Console mounts it, on a fake server: `routes` answer by path (query left out), anything
 * else answers `[]` as the Console's fake server does. `requests` lists the paths asked for, `fetch` is the mock.
 */
export interface HarnessCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body?: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- request bodies are read loosely by the tests
}

/**
 * A route is a value (answered as JSON for any method), or a function of the request that answers a value or a
 * `Response` (a status, a body of an error), possibly later (a promise); a route written `'POST /path'` answers only that method.
 */
export type HarnessRoute = unknown | ((call: HarnessCall) => unknown);

export function createHarness(routes: Record<string, HarnessRoute> = {}, options: { permissions?: string[] } = {}) {
  const requests: string[] = [];
  /** Every request with its method, query and parsed body. */
  const calls: HarnessCall[] = [];
  const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async (path, init) => {
    const [pathname, search = ''] = path.split('?');
    requests.push(pathname);
    const method = (init?.method ?? 'GET').toUpperCase();
    const call: HarnessCall = { method, path: pathname, query: new URLSearchParams(search), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const route = `${method} ${pathname}` in routes ? routes[`${method} ${pathname}`] : pathname in routes ? routes[pathname] : undefined;
    if (route === undefined) return json([]);
    const answer = typeof route === 'function' ? await (route as (c: HarnessCall) => unknown)(call) : route;
    return answer instanceof Response ? answer : json(answer);
  });
  let path = '/';
  let published: PageContextValue | undefined;
  const pathListeners = new Set<(p: string) => void>();
  const eventListeners = new Map<string, Set<(e: Record<string, unknown>) => void>>();
  let host: HTMLDivElement | null = null;
  let unmount: (() => void) | void;

  const context = (): ConsoleExtensionContext => ({
    extension: { id: 'jobs', title: 'Jobs', entry: '/x.js' },
    apiBase: '',
    fetch: (p, init) => fetch(p, init),
    user: { id: '1', name: 'alice' },
    permissions: options.permissions ?? ['*'],
    hasPermission: p => !options.permissions || options.permissions.includes('*') || options.permissions.includes(p),
    theme: 'light',
    onThemeChange: () => () => {},
    language: 'en',
    onLanguageChange: () => () => {},
    get path() { return path; },
    navigate: (to) => {
      path = to;
      window.history.replaceState(null, '', `${PAGE_URL}${to === '/' ? '' : to}`);
      pathListeners.forEach((fn) => fn(to));
    },
    onPathChange: (fn) => {
      pathListeners.add(fn);
      return () => void pathListeners.delete(fn);
    },
    onServerEvent: (pattern, listener) => {
      const set = eventListeners.get(pattern) ?? new Set();
      set.add(listener);
      eventListeners.set(pattern, set);
      return () => void set.delete(listener);
    },
    notify: () => {},
    confirm: async () => true,
    consoleVersion: 'test',
    apiVersion: 1,
    page: () => ({ route: '/x/jobs', ...(published ? { page: published } : {}) }),
    setPage: value => { published = value; },
  });

  return {
    requests,
    calls,
    fetch,
    /** Mounts the page at `to` (below the module's page), unmounting a previous mount. */
    async open(to = '/') {
      this.close();
      path = to;
      window.history.replaceState(null, '', `${PAGE_URL}${to === '/' ? '' : to}`);
      host = document.createElement('div');
      document.body.appendChild(host);
      const target = host;
      await act(async () => {
        unmount = await (extension as ConsoleExtension).mount(target, context());
      });
    },
    close() {
      if (host) {
        act(() => {
          if (typeof unmount === 'function') unmount();
        });
        host.remove();
        host = null;
      }
    },
    get path() { return path; },
    /** What the page published with `usePageContext`. */
    get published() { return published; },
    context,
  };
}
