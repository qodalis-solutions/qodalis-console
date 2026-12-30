// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Sidebar from './Sidebar';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { MenuBadgesProvider } from '../hooks/useMenuBadges';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';
import { readSidebarCollapsed, setSidebarCollapsed } from './sidebarPrefs';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const extensions = [{ id: 'tasks', title: 'Tasks', entry: '/x.js', widgets: ['menu'] }];
const moduleObject = { menuBadge: async () => 3 };

vi.mock('../pages/extension/useExtensionModules', () => ({
  useExtensionModules: (slot: string) => (slot === 'menu' ? extensions.map(extension => ({ extension, module: moduleObject })) : []),
}));
vi.mock('../pages/extension/useExtensionHost', () => ({ useExtensionHost: () => ({ context: { onServerEvent: () => () => undefined } }) }));
vi.mock('./NotificationBell', () => ({ default: () => null }));
vi.mock('./AccountMenu', () => ({ default: ({ compact }: { compact?: boolean }) => <span data-testid="account" data-compact={String(!!compact)} /> }));
vi.mock('./ConnectionStatus', () => ({ default: ({ compact }: { compact?: boolean }) => <span data-testid="status" data-compact={String(!!compact)} /> }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('tok');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    if (path.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (path.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (path.endsWith('/console/extensions')) return json({ extensions });
    if (path.endsWith('/sessions/current')) return json({ user: { id: 'u1', name: 'root' }, permissions: ['*'] });
    return json({ items: [], total: 0 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const shell = () => (
  <I18nProvider><MemoryRouter><AuthProvider><ExtensionsProvider><MenuBadgesProvider><Sidebar /></MenuBadgesProvider></ExtensionsProvider></AuthProvider></MemoryRouter></I18nProvider>
);

describe('the sidebar rail', () => {
  it('shows the full sidebar by default, with a named navigation', async () => {
    render(shell());
    expect(await screen.findByRole('navigation', { name: 'Navigation' })).toBeTruthy();
    expect(screen.getByRole('complementary').className).toContain('w-[220px]');
    expect(screen.getByText('Qodalis Console')).toBeTruthy();
    expect(screen.getByTestId('status').dataset.compact).toBe('false');
    expect(screen.getByTestId('account').dataset.compact).toBe('false');
  });

  it('keeps the name and the badge sentence of an item, with the count on the icon', async () => {
    setSidebarCollapsed(true);
    render(shell());
    const tasks = await screen.findByRole('link', { name: 'Tasks, 3 waiting' });
    expect(within(tasks).getByText('3')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByText('Qodalis Console')).toBeNull();
    expect(screen.getByTestId('status').dataset.compact).toBe('true');
    expect(screen.getByTestId('account').dataset.compact).toBe('true');
    expect(screen.getByRole('button', { name: 'Search…' })).toBeTruthy();
  });

  it('follows the choice made elsewhere (another tab, the palette) and survives a remount', async () => {
    const first = render(shell());
    await screen.findByRole('navigation');
    act(() => { setSidebarCollapsed(true); });
    expect(screen.getByRole('complementary').className).toContain('w-14');
    first.unmount();
    render(shell());
    expect(screen.getByRole('complementary').className).toContain('w-14');
    localStorage.setItem('qd_admin_sidebar_collapsed', '0');
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'qd_admin_sidebar_collapsed' })); });
    expect(screen.getByRole('complementary').className).toContain('w-[220px]');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse menu' }));
    expect(readSidebarCollapsed()).toBe(true);
  });

  it('still works when storage is blocked', async () => {
    setSidebarCollapsed(false);
    const real = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
      if (key === 'qd_admin_sidebar_collapsed') throw new Error('blocked');
      return real.call(this, key);
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string) {
      if (key === 'qd_admin_sidebar_collapsed') throw new Error('blocked');
    });
    render(shell());
    await screen.findByRole('navigation');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse menu' }));
    expect(screen.getByRole('complementary').className).toContain('w-14');
    vi.restoreAllMocks();
  });
});
