// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cliHasPermission } from '@qodalis/cli-core';
import { ApiError, setToken } from './client';
import {
  canInstallConsolePlugins,
  consoleFetch,
  isConsoleKind,
  isConsolePluginsProvider,
  officialModuleId,
  subscribeExtensionsChanged,
} from './consoleCompat';
import { getConsoleExtensions } from './extensions';
import { getMarketplaceInstalled } from './marketplace';
import { packagePluginKey } from '../pages/plugins/pluginMatch';
import { knownPluginIcon } from '../pages/plugins/moduleIcon';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A server answering the paths it has; any other path is a 404. */
let routes: Record<string, () => Response>;
const requested: string[] = [];

beforeEach(() => {
  requested.length = 0;
  localStorage.clear();
  setToken('tok');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requested.push(`${init?.method ?? 'GET'} ${url}`);
    const route = routes[`${init?.method ?? 'GET'} ${url}`];
    return route ? route() : json({ error: 'Not found' }, 404);
  }));
});

afterEach(() => vi.unstubAllGlobals());

const JOBS = { id: 'jobs', title: 'Jobs', entry: '/qd/modules/jobs/extension.js' };

describe('Console routes', () => {
  it('the Console endpoints are asked at /api/v1/qd/console only', async () => {
    routes = {
      'GET /api/v1/qd/console/extensions': () => json({ extensions: [JOBS] }),
      'GET /api/v1/qd/console/marketplace/installed': () => json([{ name: '@acme/x', version: '1.0.0', id: 'x' }]),
    };
    expect(await getConsoleExtensions()).toEqual([JOBS]);
    expect((await getMarketplaceInstalled()).map(p => p.name)).toEqual(['@acme/x']);
    expect(requested).toEqual(['GET /api/v1/qd/console/extensions', 'GET /api/v1/qd/console/marketplace/installed']);
  });

  it('a server without the endpoint: a 404 (no pages), and the old dashboard path is never asked', async () => {
    routes = {};
    expect(await getConsoleExtensions()).toEqual([]);
    expect(requested).toEqual(['GET /api/v1/qd/console/extensions']);
  });

  it('a 404 is the answer (a plugin that does not exist)', async () => {
    routes = {};
    await expect(consoleFetch('/marketplace/plugins/%40acme%2Fnone')).rejects.toMatchObject({ status: 404 });
    expect(requested).toEqual(['GET /api/v1/qd/console/marketplace/plugins/%40acme%2Fnone']);
  });

  it('other failures are thrown as they are', async () => {
    routes = { 'GET /api/v1/qd/console/marketplace': () => json({ error: 'Forbidden' }, 403) };
    await expect(consoleFetch('/marketplace')).rejects.toBeInstanceOf(ApiError);
    expect(requested).toEqual(['GET /api/v1/qd/console/marketplace']);
  });
});

describe('the install permission', () => {
  const holder = (...permissions: string[]) => (p: string) => cliHasPermission(permissions, p);

  it.each([
    [['console:install'], true],
    [['console:*'], true],
    [['*'], true],
    [['dashboard:install'], false],
    [['dashboard:*'], false],
    [['plugins:install'], false],
    [[], false],
  ])('%j → %s', (permissions, expected) => {
    expect(canInstallConsolePlugins(holder(...permissions))).toBe(expected);
  });
});

describe('extensions-changed', () => {
  it('the listener is called for console:extensions-changed only, and unsubscribes', () => {
    const listeners = new Map<string, Set<(event: Record<string, unknown>) => void>>();
    const subscribe = (type: string, fn: (event: Record<string, unknown>) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
      return () => void listeners.get(type)!.delete(fn);
    };
    const emit = (type: string) => listeners.get(type)?.forEach(fn => fn({ type }));
    const listener = vi.fn();
    const off = subscribeExtensionsChanged(subscribe, listener);
    emit('console:extensions-changed');
    emit('console:extensions-changed');
    emit('dashboard:extensions-changed');
    expect(listener).toHaveBeenCalledTimes(2);
    expect([...listeners.keys()]).toEqual(['console:extensions-changed']);
    off();
    expect(listeners.get('console:extensions-changed')!.size).toBe(0);
  });
});

describe('names of the provider, the kind and the official modules', () => {
  it('the Console plugins provider', () => {
    expect(isConsolePluginsProvider('console-plugins')).toBe(true);
    expect(isConsolePluginsProvider('dashboard-plugins')).toBe(false);
    expect(isConsolePluginsProvider('server-plugins')).toBe(false);
  });

  it('the Console kind as `console` or `dashboard` (the Plugin store wire value)', () => {
    expect(isConsoleKind('console')).toBe(true);
    expect(isConsoleKind('dashboard')).toBe(true);
    expect(isConsoleKind('server')).toBe(false);
  });

  it('an official module package is a known module', () => {
    expect(officialModuleId('@qodalis/console-module-jobs')).toBe('jobs');
    expect(officialModuleId('@qodalis/console-module-data-explorer')).toBe('data-explorer');
    expect(officialModuleId('@acme/console-module-jobs')).toBeNull();
    expect(officialModuleId('@qodalis/server-plugin-jobs')).toBeNull();
    expect(packagePluginKey('@qodalis/console-module-data-explorer')).toBe('data-explorer');
    expect(knownPluginIcon('@qodalis/console-module-jobs')).toBe('⏱️');
  });
});

describe('the Marketplace tab kind in the URL', () => {
  it('kind=console and kind=dashboard both open Console plugins; the marketplace site keeps its wire value', async () => {
    const { marketplaceKind, marketplaceSite } = await import('../pages/plugins/pluginPath');
    expect(marketplaceKind(new URLSearchParams('kind=console'))).toBe('console');
    expect(marketplaceKind(new URLSearchParams('kind=dashboard'))).toBe('console');
    expect(marketplaceKind(new URLSearchParams('kind=server'))).toBe('server');
    expect(marketplaceSite('https://plugins.qodalis.com', 'console')?.href).toBe('https://plugins.qodalis.com/?kind=dashboard');
  });
});
