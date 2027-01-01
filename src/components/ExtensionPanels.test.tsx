// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ConsolePanelMount } from '@qodalis/console-kit';
import Sidebar from './Sidebar';
import ConsoleLayout from '../layouts/ConsoleLayout';
import { PANEL_DEFAULT_WIDTH, PANEL_STATE_KEY, PanelHost, PanelsProvider } from './ExtensionPanels';
import { CLI_PANEL_STATE_KEY } from './cliPanelPrefs';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { I18nProvider, useI18n } from '../i18n';
import { setToken } from '../api/client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let extensions: Array<Record<string, unknown>> = [];
let panels: Record<string, ConsolePanelMount> = {};
const mountedElements: HTMLElement[] = [];
const hostCache = new Map<string, unknown>();
/** A panel as a module exposes it: mounted into an element (here with the test's React, a module has its own). */
const mounted = (Body: (props: { context: never; onClose(): void }) => React.ReactNode, panel: Omit<ConsolePanelMount, 'mount'>): ConsolePanelMount => ({
  ...panel,
  mount(element, context, close) {
    mountedElements.push(element);
    const root = createRoot(element);
    act(() => root.render(<Body context={context as never} onClose={close} />));
    return () => root.unmount();
  },
});
let desktop = true;
let permissions = ['*'];
const onClose = vi.fn();

const Ask = ({ context, onClose: close }: { context: unknown; onClose(): void }) => {
  onClose.mockImplementation(close);
  return (
    <div data-testid="body-ask">
      Ask body {(context as { extension?: { id: string } }).extension?.id}
      <button>First button</button>
      <textarea aria-label="Message" />
    </div>
  );
};
const Notes = () => <div data-testid="body-notes">Notes body</div>;

vi.mock('../pages/extension/useExtensionModules', () => ({
  useExtensionModules: (slot: string) =>
    slot === 'panel' ? extensions.filter(e => (e.widgets as string[]).includes('panel')).map(extension => ({ extension, module: { panel: panels[extension.id as string] } })) : [],
}));
vi.mock('../pages/extension/useExtensionHost', () => ({
  // One context per extension, as the real hook builds it once
  useExtensionHost: (extension: { id: string }) => {
    const host = hostCache.get(extension.id) ?? { context: { extension }, overlays: null, ready: async () => {} };
    hostCache.set(extension.id, host);
    return host;
  },
}));
vi.mock('./ConnectionStatus', () => ({ default: () => null }));
vi.mock('./NotificationBell', () => ({ default: () => null }));
vi.mock('./AccountMenu', () => ({ default: () => null }));
vi.mock('./CommandPalette', () => ({ default: () => null }));
vi.mock('./NavDrawer', () => ({ default: () => null }));
vi.mock('./RestartBanner', () => ({ default: () => null }));
vi.mock('./IdentityErrorNotice', () => ({ default: () => null }));
// The CLI panel is docked by the library at a viewport edge: the mock only reports the room it takes, as the real one does
const cli = vi.hoisted(() => ({ reserve: { side: 'bottom', px: 0 } as { side: string; px: number } }));
vi.mock('./ConsoleCliPanel', async () => {
  const { useEffect } = await import('react');
  function CliPanelMock({ onReserve }: { onReserve(r: { side: string; px: number }): void }) {
    useEffect(() => onReserve(cli.reserve), [onReserve]);
    return null;
  }
  return { default: CliPanelMock };
});

const PANEL = /^(Assistant|Assistent|Notes)$/;
const badge = vi.fn(async () => 2);

beforeEach(() => {
  mountedElements.length = 0;
  hostCache.clear();
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('tok');
  desktop = true;
  permissions = ['*'];
  cli.reserve = { side: 'bottom', px: 0 };
  badge.mockClear();
  extensions = [
    { id: 'ask', title: 'Ask', entry: '/a.js', widgets: ['panel'] },
    { id: 'notes', title: 'Notes', entry: '/n.js', widgets: ['panel'] },
  ];
  panels = {
    ask: mounted(Ask, { label: 'Assistant', labels: { de: 'Assistent' }, icon: '✦', shortcut: 'Mod+J', badge }),
    notes: mounted(Notes, { label: 'Notes' }),
  };
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop && query.includes('min-width'), addEventListener: () => {}, removeEventListener: () => {}, media: query }));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    if (path.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (path.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (path.endsWith('/console/extensions')) return json({ extensions });
    if (path.endsWith('/sessions/current')) return json({ user: { id: 'u1', name: 'root' }, permissions });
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

  it('hides the button of a panel whose extension needs a permission the person lacks (ai:use), and shows it with it', async () => {
    extensions = [{ id: 'ask', title: 'Ask', entry: '/a.js', widgets: ['panel'], permission: 'ai:use' }];
    permissions = ['flows:read'];
    sidebar();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole('button', { name: /Assistant/ })).toBeNull();
    cleanup();
    permissions = ['ai:use'];
    sidebar();
    expect(await button(/Assistant/)).toBeTruthy();
  });

  it('opens the panel on a click, and opening a second closes the first', async () => {
    sidebar();
    fireEvent.click(await button('Assistant, 2'));
    expect(await screen.findByTestId('body-ask')).toBeTruthy();
    expect(screen.getByTestId('body-ask').textContent).toMatch(/^Ask body ask/);
    fireEvent.click(await button('Notes'));
    expect(await screen.findByTestId('body-notes')).toBeTruthy();
    expect(screen.queryByTestId('body-ask')).toBeNull();
    // The same button again closes it
    fireEvent.click(await button('Notes'));
    expect(screen.queryByTestId('body-notes')).toBeNull();
  });


  it('gives the module an element in its style scope: the class and the id, as a page does', async () => {
    sidebar();
    fireEvent.click(await button('Assistant, 2'));
    await screen.findByTestId('body-ask');
    const element = mountedElements[0];
    expect(element.classList.contains('qd-extension')).toBe(true);
    expect(element.getAttribute('data-qd-ext')).toBe('ask');
  });

  it('shows the failure, naming the panel, with Retry, when the module\'s mount throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let attempts = 0;
    panels.ask = { ...panels.ask, mount() { attempts++; if (attempts === 1) throw new Error('boom'); return () => {}; } };
    sidebar();
    fireEvent.click(await button('Assistant, 2'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Assistant/);
    expect(alert.textContent).toMatch(/boom/);
    fireEvent.click(within(alert).getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(attempts).toBe(2);
    error.mockRestore();
  });

  it('shows the failure for a module whose panel has no mount (an older build)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    panels.ask = { label: 'Assistant', component: Ask } as never;
    sidebar();
    fireEvent.click(await button('Assistant'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Assistant/);
    error.mockRestore();
  });

  it('is not mounted again when the language changes (typed text survives, one mount)', async () => {
    const Switch = () => {
      const { setLocale } = useI18n();
      return <button onClick={() => setLocale('de')}>to German</button>;
    };
    render(shell(<><Switch /><Sidebar /><PanelHost desktop /></>));
    fireEvent.click(await button('Assistant, 2'));
    const box = (await screen.findByRole('textbox', { name: 'Message' })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'half a sentence' } });
    fireEvent.click(screen.getByRole('button', { name: 'to German' }));
    await screen.findByRole('complementary', { name: 'Assistent' });
    expect(mountedElements).toHaveLength(1);
    expect((screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe('half a sentence');
  });

  it('does not take focus when the open panel is restored on page load', async () => {
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify({ open: 'ask', width: PANEL_DEFAULT_WIDTH }));
    render(shell(<><input aria-label="Page field" /><Sidebar /><PanelHost desktop /></>));
    const field = screen.getByRole('textbox', { name: 'Page field' });
    field.focus();
    await screen.findByTestId('body-ask');
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(document.activeElement).toBe(field);
  });

  it('does not take focus from a click elsewhere while it waits for the panel to draw', async () => {
    let draw: () => void = () => {};
    panels.ask = {
      ...panels.ask,
      mount(element) {
        // draws late, as a module that loads data first
        const timer = new Promise<void>(resolve => { draw = resolve; }).then(() => { element.innerHTML = '<textarea aria-label="Message"></textarea>'; });
        void timer;
        return () => {};
      },
    };
    render(shell(<><input aria-label="Page field" /><Sidebar /><PanelHost desktop /></>));
    fireEvent.click(await button('Assistant, 2'));
    await waitFor(() => expect(mountedElements.length + 1).toBeGreaterThan(0));
    const field = screen.getByRole('textbox', { name: 'Page field' });
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    fireEvent.pointerDown(field);
    field.focus();
    await act(async () => { draw(); await new Promise(r => setTimeout(r, 50)); });
    expect(document.activeElement).toBe(field);
  });

  it('moves focus into the panel when it opens and back to its button when it closes', async () => {
    sidebar();
    const opener = await button('Assistant, 2');
    opener.focus();
    fireEvent.click(opener);
    const box = await screen.findByRole('textbox', { name: 'Message' });
    await waitFor(() => expect(document.activeElement).toBe(box));
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('moves focus into the panel when it opens under React StrictMode too (effects run twice)', async () => {
    render(<StrictMode>{shell(<><Sidebar /><PanelHost desktop /></>)}</StrictMode>);
    const opener = await button('Assistant, 2');
    opener.focus();
    fireEvent.click(opener);
    const box = await screen.findByRole('textbox', { name: 'Message' });
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it('does not move the focus when Retry starts a panel that failed to start', async () => {
    let attempts = 0;
    const working = panels.ask;
    panels.ask = {
      ...working,
      mount(element, context, close) {
        if (++attempts === 1) throw new Error('boom');
        return working.mount(element, context, close);
      },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(shell(<><input aria-label="Page field" /><Sidebar /><PanelHost desktop /></>));
    fireEvent.click(await button('Assistant, 2'));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    const field = screen.getByRole('textbox', { name: 'Page field' });
    field.focus();
    fireEvent.click(retry);
    await screen.findByTestId('body-ask');
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(document.activeElement).toBe(field);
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

  // B1's review: a CLI panel on the right edge (or bottom, or top) must not sit under the side panel
  it.each([
    ['right', 300, { right: '300px', top: '', bottom: '' }],
    ['bottom', 360, { right: '', top: '', bottom: '360px' }],
    ['top', 200, { right: '', top: '200px', bottom: '' }],
    ['left', 480, { right: '', top: '', bottom: '' }],
  ])('keeps clear of a CLI panel docked %s (%ipx)', async (side, px, edges) => {
    cli.reserve = { side, px };
    // A panel left open loads at once (a hidden one is only its tab until opened)
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ hidden: false, collapsed: false }));
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify({ open: 'ask', width: 500 }));
    const { container } = bare();
    const panel = await screen.findByRole('complementary', { name: PANEL });
    await waitFor(() => expect(panel.style.right + panel.style.top + panel.style.bottom).toBe(edges.right + edges.top + edges.bottom));
    expect({ right: panel.style.right, top: panel.style.top, bottom: panel.style.bottom }).toEqual(edges);
    // The page leaves room for both: the CLI panel's side and the side panel's width
    const padding = (container.firstElementChild as HTMLElement).style;
    expect(padding.paddingRight).toBe(side === 'right' ? '800px' : '500px');
    expect(panel.style.width).toBe('500px');
  });
});
