// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cliHasPermission } from '@qodalis/cli-core';
import { ApiError, setToken } from './client';
import {
  canInstallConsolePlugins,
  consoleFetch,
  EXTENSIONS_CHANGED_PAIR_MS,
  isConsoleKind,
  isConsolePluginsProvider,
  officialModuleId,
  subscribeExtensionsChanged,
  usesLegacyConsoleRoutes,
} from './consoleCompat';
import { getConsoleExtensions } from './extensions';
import { getMarketplaceInstalled, installMarketplacePlugin } from './marketplace';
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

const JOBS = { id: 'jobs', title: 'Jobs', entry: '/qcli/modules/jobs/extension.js' };

describe('Console routes: new paths, the old ones on older servers', () => {
  it('a new server: the new paths only, remembered', async () => {
    routes = {
      'GET /api/v1/qcli/console/extensions': () => json({ extensions: [JOBS] }),
      'GET /api/v1/qcli/console/marketplace/installed': () => json([{ name: '@acme/x', version: '1.0.0', id: 'x' }]),
    };
    expect(await getConsoleExtensions()).toEqual([JOBS]);
    expect(usesLegacyConsoleRoutes()).toBe(false);
    expect((await getMarketplaceInstalled()).map(p => p.name)).toEqual(['@acme/x']);
    expect(requested).toEqual(['GET /api/v1/qcli/console/extensions', 'GET /api/v1/qcli/console/marketplace/installed']);
  });

  it('an old server: the new path 404s once, then the old paths for the rest of the session', async () => {
    routes = {
      'GET /api/v1/qcli/dashboard/extensions': () => json({ extensions: [JOBS] }),
      'GET /api/v1/qcli/dashboard/marketplace/installed': () => json([]),
      'POST /api/v1/qcli/dashboard/marketplace/installed': () => json({ id: 'x' }),
    };
    expect(await getConsoleExtensions()).toEqual([JOBS]);
    expect(usesLegacyConsoleRoutes()).toBe(true);
    await getMarketplaceInstalled();
    await installMarketplacePlugin('@acme/x');
    expect(requested).toEqual([
      'GET /api/v1/qcli/console/extensions',
      'GET /api/v1/qcli/dashboard/extensions',
      'GET /api/v1/qcli/dashboard/marketplace/installed',
      'POST /api/v1/qcli/dashboard/marketplace/installed',
    ]);
  });

  it('a server with neither: a 404 (no pages), nothing remembered', async () => {
    routes = {};
    expect(await getConsoleExtensions()).toEqual([]);
    expect(usesLegacyConsoleRoutes()).toBeNull();
    expect(requested).toEqual(['GET /api/v1/qcli/console/extensions', 'GET /api/v1/qcli/dashboard/extensions']);
  });

  it('once the new paths answered, a 404 is the answer (a plugin that does not exist)', async () => {
    routes = { 'GET /api/v1/qcli/console/extensions': () => json({ extensions: [] }) };
    await getConsoleExtensions();
    requested.length = 0;
    await expect(consoleFetch('/marketplace/plugins/%40acme%2Fnone')).rejects.toMatchObject({ status: 404 });
    expect(requested).toEqual(['GET /api/v1/qcli/console/marketplace/plugins/%40acme%2Fnone']);
  });

  it('other failures of the new path are not retried at the old one, and tell nothing', async () => {
    routes = { 'GET /api/v1/qcli/console/marketplace': () => json({ error: 'Forbidden' }, 403) };
    await expect(consoleFetch('/marketplace')).rejects.toBeInstanceOf(ApiError);
    expect(requested).toEqual(['GET /api/v1/qcli/console/marketplace']);
    expect(usesLegacyConsoleRoutes()).toBeNull();
  });
});

describe('the install permission under either name', () => {
  const holder = (...permissions: string[]) => (p: string) => cliHasPermission(permissions, p);

  it.each([
    [['console:install'], true],
    [['dashboard:install'], true],
    [['console:*'], true],
    [['dashboard:*'], true],
    [['*'], true],
    [['plugins:install'], false],
    [[], false],
  ])('%j → %s', (permissions, expected) => {
    expect(canInstallConsolePlugins(holder(...permissions))).toBe(expected);
  });
});

describe('extensions-changed under either name', () => {
  function bus() {
    const listeners = new Map<string, Set<(event: Record<string, unknown>) => void>>();
    return {
      subscribe: (type: string, fn: (event: Record<string, unknown>) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
        return () => void listeners.get(type)!.delete(fn);
      },
      emit: (type: string) => listeners.get(type)?.forEach(fn => fn({ type })),
      count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    };
  }

  afterEach(() => vi.useRealTimers());

  it('an old server (dashboard:…) and a new server sending only console:…: each change once', () => {
    const events = bus();
    const listener = vi.fn();
    subscribeExtensionsChanged(events.subscribe, listener);
    events.emit('dashboard:extensions-changed');
    expect(listener).toHaveBeenCalledTimes(1);
    events.emit('dashboard:extensions-changed');
    expect(listener).toHaveBeenCalledTimes(2);
    events.emit('console:extensions-changed');
    events.emit('console:extensions-changed');
    // The first console:… came right after a dashboard:…: taken as its pair
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('a new server sending both for one change: once, in either order; the next change counts again', () => {
    vi.useFakeTimers();
    const events = bus();
    const listener = vi.fn();
    const off = subscribeExtensionsChanged(events.subscribe, listener);
    events.emit('console:extensions-changed');
    events.emit('dashboard:extensions-changed');
    expect(listener).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(EXTENSIONS_CHANGED_PAIR_MS + 1);
    events.emit('dashboard:extensions-changed');
    events.emit('console:extensions-changed');
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    expect(events.count()).toBe(0);
  });
});

describe('names of the provider, the kind and the official modules', () => {
  it('the Console plugins provider under either id', () => {
    expect(isConsolePluginsProvider('console-plugins')).toBe(true);
    expect(isConsolePluginsProvider('dashboard-plugins')).toBe(true);
    expect(isConsolePluginsProvider('server-plugins')).toBe(false);
  });

  it('the Console kind as `console` or `dashboard`', () => {
    expect(isConsoleKind('console')).toBe(true);
    expect(isConsoleKind('dashboard')).toBe(true);
    expect(isConsoleKind('server')).toBe(false);
  });

  it('an official module under its new and old package names is the same module', () => {
    expect(officialModuleId('@qodalis/console-module-jobs')).toBe('jobs');
    expect(officialModuleId('@qodalis/cli-dashboard-module-jobs')).toBe('jobs');
    expect(officialModuleId('@qodalis/console-module-data-explorer')).toBe('data-explorer');
    expect(officialModuleId('@acme/console-module-jobs')).toBeNull();
    expect(officialModuleId('@qodalis/cli-server-plugin-jobs')).toBeNull();
    expect(packagePluginKey('@qodalis/console-module-data-explorer')).toBe('data-explorer');
    expect(packagePluginKey('@qodalis/cli-dashboard-module-data-explorer')).toBe('data-explorer');
    expect(knownPluginIcon('@qodalis/console-module-jobs')).toBe('⏱️');
    expect(knownPluginIcon('@qodalis/cli-dashboard-module-data-explorer')).toBe('📊');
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
