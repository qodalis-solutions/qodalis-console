// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ConsolePanel } from '@qodalis/console-kit';
import Sidebar from './Sidebar';
import ConsoleLayout from '../layouts/ConsoleLayout';
import { PANEL_DEFAULT_WIDTH, PANEL_STATE_KEY, PanelHost, PanelsProvider } from './ExtensionPanels';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let extensions: Array<Record<string, unknown>> = [];
let panels: Record<string, ConsolePanel> = {};
let desktop = true;
const onClose = vi.fn();

const Ask = ({ context, onClose: close }: { context: unknown; onClose(): void }) => {
  onClose.mockImplementation(close);
  return <div data-testid="body-ask">Ask body {(context as { extension?: { id: string } }).extension?.id}</div>;
};
const Notes = () => <div data-testid="body-notes">Notes body</div>;

vi.mock('../pages/extension/useExtensionModules', () => ({
  useExtensionModules: (slot: string) =>
    slot === 'panel' ? extensions.filter(e => (e.widgets as string[]).includes('panel')).map(extension => ({ extension, module: { panel: panels[extension.id as string] } })) : [],
}));
vi.mock('../pages/extension/useExtensionHost', () => ({
  useExtensionHost: (extension: { id: string }) => ({ context: { extension }, overlays: null, ready: async () => {} }),
}));
vi.mock('./ConnectionStatus', () => ({ default: () => null }));
vi.mock('./NotificationBell', () => ({ default: () => null }));
vi.mock('./AccountMenu', () => ({ default: () => null }));
vi.mock('./CommandPalette', () => ({ default: () => null }));
vi.mock('./NavDrawer', () => ({ default: () => null }));
vi.mock('./RestartBanner', () => ({ default: () => null }));
vi.mock('./IdentityErrorNotice', () => ({ default: () => null }));
vi.mock('./ConsoleCliPanel', () => ({ default: () => null }));

const PANEL = /^(Assistant|Assistent|Notes)$/;
const badge = vi.fn(async () => 2);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('tok');
  desktop = true;
  badge.mockClear();
  extensions = [
    { id: 'ask', title: 'Ask', entry: '/a.js', widgets: ['panel'] },
    { id: 'notes', title: 'Notes', entry: '/n.js', widgets: ['panel'] },
  ];
  panels = {
    ask: { label: 'Assistant', labels: { de: 'Assistent' }, icon: '✦', shortcut: 'Mod+J', component: Ask, badge },
    notes: { label: 'Notes', component: Notes },
  };
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop && query.includes('min-width'), addEventListener: () => {}, removeEventListener: () => {}, media: query }));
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

const shell = (child: React.ReactNode) => (
  <I18nProvider><MemoryRouter><AuthProvider><ExtensionsProvider><PanelsProvider>{child}</PanelsProvider></ExtensionsProvider></AuthProvider></MemoryRouter></I18nProvider>
);
const sidebar = () => render(shell(<><Sidebar /><PanelHost desktop /></>));
const button = (name: RegExp | string) => screen.findByRole('button', { name });

describe('side panels', () => {
  it('shows a button for each module that registered a panel, with its badge', async () => {
    sidebar();
    expect(await button('Assistant, 2')).toBeTruthy();
    expect(await button('Notes')).toBeTruthy();
  });

  it('shows no button without a panel module', async () => {
    extensions = [];
    sidebar();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole('button', { name: /Assistant|Notes/ })).toBeNull();
  });

  it('opens the panel on a click, and opening a second closes the first', async () => {
    sidebar();
    fireEvent.click(await button('Assistant, 2'));
    expect(await screen.findByTestId('body-ask')).toBeTruthy();
    expect(screen.getByTestId('body-ask').textContent).toBe('Ask body ask');
    fireEvent.click(await button('Notes'));
    expect(await screen.findByTestId('body-notes')).toBeTruthy();
    expect(screen.queryByTestId('body-ask')).toBeNull();
    // The same button again closes it
    fireEvent.click(await button('Notes'));
    expect(screen.queryByTestId('body-notes')).toBeNull();
  });

  it('closes through the panel’s own onClose and its close button', async () => {
    sidebar();
    fireEvent.click(await button('Assistant, 2'));
    await screen.findByTestId('body-ask');
    act(() => onClose());
    expect(screen.queryByTestId('body-ask')).toBeNull();
    fireEvent.click(await button('Assistant, 2'));
    fireEvent.click(await screen.findByRole('button', { name: 'Close Assistant' }));
    expect(screen.queryByTestId('body-ask')).toBeNull();
  });

  it('keeps the open panel and its width in this browser, and restores them', async () => {
    const { unmount } = sidebar();
    fireEvent.click(await button('Assistant, 2'));
    const handle = await screen.findByRole('separator');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(JSON.parse(localStorage.getItem(PANEL_STATE_KEY) ?? '{}')).toEqual({ open: 'ask', width: PANEL_DEFAULT_WIDTH + 24 });
    unmount();
    cleanup();
    sidebar();
    expect(await screen.findByTestId('body-ask')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: PANEL }).style.width).toBe(`${PANEL_DEFAULT_WIDTH + 24}px`);
  });

  it('starts closed when the saved panel is no longer registered or the saved state is broken', async () => {
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify({ open: 'gone', width: 500 }));
    sidebar();
    await button('Notes');
    expect(screen.queryByRole('complementary', { name: PANEL })).toBeNull();
    cleanup();
    localStorage.setItem(PANEL_STATE_KEY, '{nope');
    sidebar();
    await button('Notes');
    expect(screen.queryByRole('complementary', { name: PANEL })).toBeNull();
  });

  it('toggles the panel with its registered shortcut', async () => {
    sidebar();
    await button('Assistant, 2');
    fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
    expect(await screen.findByTestId('body-ask')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
    expect(screen.queryByTestId('body-ask')).toBeNull();
  });

  it('labels a button in the reader’s language', async () => {
    localStorage.setItem('qd_admin_locale', 'de');
    sidebar();
    expect(await button('Assistent, 2')).toBeTruthy();
  });
});

describe('the layout and a side panel', () => {
  // ConsoleLayout brings its own PanelsProvider, so it is rendered without the shell's one
  const bare = () =>
    render(
      <I18nProvider><MemoryRouter><AuthProvider><ExtensionsProvider><ConsoleLayout /></ExtensionsProvider></AuthProvider></MemoryRouter></I18nProvider>,
    );

  it('reserves the panel’s width beside the page on a wide screen', async () => {
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify({ open: 'ask', width: 500 }));
    const { container } = bare();
    const panel = await screen.findByRole('complementary', { name: PANEL });
    expect(panel.style.width).toBe('500px');
    expect((container.firstElementChild as HTMLElement).style.paddingRight).toBe('500px');
    expect(panel.className).not.toContain('inset-0');
  });

  it('shows the panel full screen on a phone and reserves nothing', async () => {
    desktop = false;
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify({ open: 'ask', width: 500 }));
    const { container } = bare();
    const panel = await screen.findByRole('complementary', { name: PANEL });
    expect(panel.className).toContain('inset-0');
    expect(panel.style.width).toBe('');
    expect((container.firstElementChild as HTMLElement).style.paddingRight).toBe('');
    // The phone's top bar has the button
    expect(within(container).getByRole('button', { name: 'Assistant, 2' })).toBeTruthy();
  });
});
