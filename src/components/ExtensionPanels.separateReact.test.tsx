// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PanelHost, PanelsProvider } from './ExtensionPanels';
import Sidebar from './Sidebar';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';

/** The fixture module built the old way (Console API 1, see the fixture config): one file with its own React, react-dom and kit. */
async function builtModule(): Promise<NonNullable<typeof loaded>> {
  // Inside the project: the test runner loads files only from there
  const cache = resolve('node_modules/.cache');
  await mkdir(cache, { recursive: true });
  const dir = await mkdtemp(join(cache, 'qd-panel-module-'));
  try {
    // A child process: esbuild does not run inside the jsdom environment
    execFileSync('npx', ['vite', 'build', '--config', resolve('src/test/fixtures/vite.panelModule.config.ts')], {
      env: { ...process.env, NODE_ENV: 'production', QD_TEST_OUT: dir },
      stdio: 'pipe',
    });
    return await import(/* @vite-ignore */ pathToFileURL(join(dir, 'extension.js')).href);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * A module is one file with its own copy of React, the kit and react-dom (modules/vite.module.ts), while the Console
 * renders the panel. The other tests render a module's component with the test's single React; this one builds a module the way every module is built (its own React bundled in) and opens the panel
 * through the host's real mount path. A hook of the module's React called inside the host's React tree has no
 * dispatcher: "Cannot read properties of null (reading 'useState')".
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let loaded: { panel: { mount: (...args: never[]) => () => void } } | null = null;
vi.mock('../pages/extension/useExtensionModules', () => ({
  useExtensionModules: (slot: string) => (slot === 'panel' && loaded ? [{ extension: { id: 'ai', title: 'AI', entry: '/ai.js', widgets: ['panel'] }, module: loaded }] : []),
}));
// One context and one `ready` per extension, as the real hook keeps them: a remount of the panel is then a host bug
const hosts = new Map<string, unknown>();
vi.mock('../pages/extension/useExtensionHost', () => ({
  useExtensionHost: (extension: { id: string }) => {
    if (!hosts.has(extension.id)) {
      const listen = () => () => {};
      hosts.set(extension.id, {
        context: { extension, language: 'en', theme: 'dark', path: '/', user: { name: 'root' }, onLanguageChange: listen, onThemeChange: listen, onPathChange: listen, onConfigChange: listen },
        overlays: null,
        ready: async () => {},
      });
    }
    return hosts.get(extension.id);
  },
}));
vi.mock('./ConnectionStatus', () => ({ default: () => null }));
vi.mock('./NotificationBell', () => ({ default: () => null }));
vi.mock('./AccountMenu', () => ({ default: () => null }));
vi.mock('./CommandPalette', () => ({ default: () => null }));

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('tok');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width'), addEventListener: () => {}, removeEventListener: () => {}, media: query }));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    if (path.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (path.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (path.endsWith('/console/extensions')) return json({ extensions: [{ id: 'ai', title: 'AI', entry: '/ai.js', widgets: ['panel'] }] });
    if (path.endsWith('/sessions/current')) return json({ user: { id: 'u1', name: 'root' }, permissions: ['*'] });
    return json({ items: [], total: 0 });
  }));
  hosts.clear();
  loaded = await builtModule();
  // Counts how often the host mounts the panel
  const real = loaded.panel.mount;
  loaded.panel.mount = vi.fn(real);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); loaded = null; });

describe('a panel of a module built with its own React', () => {
  const open = async () => {
    const view = render(<I18nProvider><MemoryRouter><AuthProvider><ExtensionsProvider><PanelsProvider><Sidebar /><PanelHost desktop /></PanelsProvider></ExtensionsProvider></AuthProvider></MemoryRouter></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: /Assistant/ }));
    return view;
  };
  const failures = (error: { mock: { calls: unknown[][] } }) => error.mock.calls.flat().map(String).filter(m => /failed|useState|Cannot read/.test(m));

  it('opens in the host with the module\'s hooks, and its state works', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    await waitFor(() => expect(screen.queryByTestId('module-panel') || failures(error).length).toBeTruthy());
    expect(failures(error)).toEqual([]);
    expect(screen.getByTestId('module-panel').textContent).toMatch(/^module panel 0/);
    fireEvent.click(screen.getByRole('button', { name: 'more' }));
    await waitFor(() => expect(screen.getByTestId('module-panel').textContent).toMatch(/^module panel 1/));
    error.mockRestore();
  });

  it('closes the panel from inside it (onClose)', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'close panel' }));
    await waitFor(() => expect(screen.queryByTestId('module-panel')).toBeNull());
  });

  it('is mounted once while the host renders again', async () => {
    const view = await open();
    await screen.findByTestId('module-panel');
    const shell = () => <I18nProvider><MemoryRouter><AuthProvider><ExtensionsProvider><PanelsProvider><Sidebar /><PanelHost desktop /></PanelsProvider></ExtensionsProvider></AuthProvider></MemoryRouter></I18nProvider>;
    view.rerender(shell());
    view.rerender(shell());
    await act(async () => {});
    expect(loaded!.panel.mount).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('module-panel').textContent).toMatch(/^module panel 0/);
  });
});
