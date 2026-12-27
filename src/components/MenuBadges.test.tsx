// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Sidebar from './Sidebar';
import NavDrawer from './NavDrawer';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { MenuBadgesProvider } from '../hooks/useMenuBadges';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let count: number | null = 3;
let fail = false;
const menuBadge = vi.fn(async () => { if (fail) throw new Error('down'); return count; });
const listeners = new Map<string, Array<(e: Record<string, unknown>) => void>>();
const hostContext = { onServerEvent: (pattern: string, fn: (e: Record<string, unknown>) => void) => { listeners.set(pattern, [...(listeners.get(pattern) ?? []), fn]); return () => undefined; } };
const emit = (pattern: string) => listeners.get(pattern)?.forEach(fn => fn({ type: pattern }));
let extensions: Array<Record<string, unknown>> = [];
let permissions = ['*'];

// The same module object every render, as the real hook gives
const moduleObject = { menuBadge, menuBadgeEvents: ['task:*', 'flow:task-*'] };
vi.mock('../pages/extension/useExtensionModules', () => ({
  useExtensionModules: (slot: string) => (slot === 'menu' ? extensions.filter(e => (e.widgets as string[]).includes('menu')).map(extension => ({ extension, module: moduleObject })) : []),
}));
vi.mock('./ConnectionStatus', () => ({ default: () => null }));
vi.mock('./NotificationBell', () => ({ default: () => null }));
vi.mock('./AccountMenu', () => ({ default: () => null }));
vi.mock('../pages/extension/useExtensionHost', () => ({ useExtensionHost: () => ({ context: hostContext }) }));

beforeEach(() => {
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('tok');
  count = 3; fail = false; menuBadge.mockClear(); listeners.clear(); permissions = ['*'];
  extensions = [{ id: 'tasks', title: 'Tasks', entry: '/x.js', widgets: ['menu'], permission: 'tasks:use' }];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    if (path.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (path.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (path.endsWith('/console/extensions')) return json({ extensions });
    if (path.endsWith('/sessions/current')) return json({ user: { id: 'u1', name: 'root' }, permissions });
    return json({ items: [], total: 0 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const shell = (child: React.ReactNode) => (
  <I18nProvider><MemoryRouter><AuthProvider><ExtensionsProvider><MenuBadgesProvider>{child}</MenuBadgesProvider></ExtensionsProvider></AuthProvider></MemoryRouter></I18nProvider>
);
const link = (name: RegExp | string) => screen.findByRole('link', { name });

describe('the menu badge of a module', () => {
  it('counts next to the entry in the sidebar, with a label that says what it counts', async () => {
    render(shell(<Sidebar />));
    const tasks = await link('Tasks, 3 waiting');
    expect(within(tasks).getByText('3')).toBeTruthy();
  });

  it('is in the phone menu too', async () => {
    render(shell(<NavDrawer open onClose={() => undefined} returnFocusTo={{ current: null }} />));
    expect(await link('Tasks, 3 waiting')).toBeTruthy();
  });

  it('shows nothing for 0 or null', async () => {
    count = 0;
    render(shell(<Sidebar />));
    expect((await link('Tasks')).textContent).not.toMatch(/\d/);
    cleanup();
    count = null;
    render(shell(<Sidebar />));
    expect((await link('Tasks')).textContent).not.toMatch(/\d/);
  });

  it('caps a long count', async () => {
    count = 250;
    render(shell(<Sidebar />));
    expect(await link('Tasks, 250 waiting')).toBeTruthy();
    expect(screen.getByText('99+')).toBeTruthy();
  });

  it('refreshes on the events the module names (not on each one, at most every few seconds), and falls when handled', async () => {
    render(shell(<Sidebar />));
    await link('Tasks, 3 waiting');
    expect(menuBadge).toHaveBeenCalledTimes(1);
    count = 1;
    await act(async () => { emit('task:*'); emit('task:*'); emit('flow:task-*'); });
    await waitFor(() => expect(screen.getByRole('link', { name: 'Tasks, 1 waiting' })).toBeTruthy(), { timeout: 4000 });
    expect(menuBadge.mock.calls.length).toBeLessThanOrEqual(3);
    count = 0;
    await act(async () => { emit('flow:task-*'); });
    await waitFor(() => expect(screen.getByRole('link', { name: 'Tasks' }).textContent).not.toMatch(/\d/), { timeout: 4000 });
  });

  it('a failing badge leaves the menu working and the entry without a number', async () => {
    fail = true;
    render(shell(<Sidebar />));
    expect((await link('Tasks')).textContent).not.toMatch(/\d/);
    expect(screen.getByRole('link', { name: 'Overview' })).toBeTruthy();
  });

  it('a badge that throws while rendering does not break the menu', async () => {
    menuBadge.mockImplementationOnce((() => { throw new Error('sync'); }) as never);
    render(shell(<Sidebar />));
    expect(await link('Tasks')).toBeTruthy();
  });

  it('asks nothing of a module the person lacks the permission of', async () => {
    permissions = ['admin:access'];
    render(shell(<Sidebar />));
    await link('Overview');
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(menuBadge).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: /Tasks/ })).toBeNull();
  });
});
