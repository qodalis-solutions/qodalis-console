// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCacheSupport } from './hooks/useCacheSupport';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useLocation } from 'react-router';
import App from './App';
import { I18nProvider } from './i18n';
import { getToken, navigation, setToken } from './api/client';
import { consumeFragmentToken, dropPendingHandoff, markSigningIn, newHandoffNonce } from './api/signIn';
import { FakeWebSocket, installFakeServer, json, stubScreenWidth } from './test/fakes';
import { DEFAULT_THEME, applyConsoleTheme, resetThemeChoiceForTests } from './theme';

// The embedded CLI (xterm.js) needs a real browser; the gate in front of it is what's tested here.
vi.mock('./pages/terminal/TerminalPage', () => ({ default: () => <div>embedded terminal</div> }));

function Location() {
  const { pathname, search, hash } = useLocation();
  return <div data-testid="location" hidden>{`${pathname}${search}${hash}`}</div>;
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

const loadExtensionStub = vi.hoisted(() => ({ current: null as null | (() => Promise<unknown>) }));
vi.mock('./pages/extension/loadExtension', async original => ({
  ...(await original<typeof import('./pages/extension/loadExtension')>()),
  loadExtension: () => (loadExtensionStub.current ? loadExtensionStub.current() : Promise.resolve({ mount: () => {} })),
}));

const sidebar = () => screen.getByRole('navigation');

beforeEach(() => {
  resetCacheSupport();
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  window.history.replaceState(null, '', '/qd/admin/');
  FakeWebSocket.install();
});

afterEach(() => {
  dropPendingHandoff();
  sessionStorage.clear();
  loadExtensionStub.current = null;
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sign-in mode', () => {
  it('a failed provider sign-in landing on the Console root reaches the sign-in page with its error', async () => {
    installFakeServer({ mode: json({ mode: 'password' }) });
    window.history.replaceState(null, '', '/qd/admin/?identityError=sign_up_disabled&provider=github');
    renderApp('/?identityError=sign_up_disabled&provider=github');
    await screen.findByPlaceholderText('root');
    expect(screen.getByTestId('location').textContent).toContain('/login?identityError=sign_up_disabled');
  });

  it('shows the password form when /auth/mode answers 404 (older server)', async () => {
    installFakeServer({ mode: new Response('Not Found', { status: 404 }) });
    renderApp('/login');
    expect(await screen.findByPlaceholderText('root')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('shows the password form when /auth/mode fails to load', async () => {
    installFakeServer({ mode: 'network-error' });
    renderApp('/login');
    expect(await screen.findByPlaceholderText('root')).toBeTruthy();
  });

  it('external mode: "Sign in at <signInUrl>" and Retry instead of the password form', async () => {
    installFakeServer({ mode: json({ mode: 'external', signInUrl: 'https://app.example.com/sign-in' }) });
    renderApp('/login');

    const link = await screen.findByRole('link', { name: 'Sign in at https://app.example.com/sign-in' });
    const returnTo = new URL(link.getAttribute('href')!).searchParams.get('returnTo')!;
    const back = new URL(returnTo);
    expect(`${back.origin}${back.pathname}`).toBe(`${window.location.origin}/qd/admin/`);
    expect(back.searchParams.get('handoff')).toMatch(/^[0-9a-f]{32}$/);
    // Clicking stores that nonce (the browser would follow the link: stopped here)
    link.addEventListener('click', e => e.preventDefault());
    fireEvent.click(link);
    expect(JSON.parse(sessionStorage.getItem('qd-console-signing-in')!).nonce).toBe(back.searchParams.get('handoff'));
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByPlaceholderText('root')).toBeNull();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('external mode without a sign-in URL tells users to sign in through the host app', async () => {
    installFakeServer({ mode: json({ mode: 'external', signInUrl: null }) });
    renderApp('/login');
    expect(await screen.findByText('Sign in through the host application, then retry.')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('signed-out users of an external server land on the host sign-in screen', async () => {
    installFakeServer({ mode: json({ mode: 'external', signInUrl: '/sign-in' }) });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Sign in at /sign-in' })).toBeTruthy();
  });

  it('Retry signs in once the host session exists', async () => {
    const server = installFakeServer({ mode: json({ mode: 'external', signInUrl: '/sign-in' }) });
    renderApp('/login');
    const retry = await screen.findByRole('button', { name: 'Retry' });

    fireEvent.click(retry);
    expect(await screen.findByRole('alert')).toBeTruthy(); // still signed out

    server.hostSession = true;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('alice')).toBeTruthy(); // Console sidebar
  });

  it('a 501 EXTERNAL_AUTH login answer switches to the host sign-in screen', async () => {
    installFakeServer({
      mode: new Response('Not Found', { status: 404 }),
      login: () => json({ error: 'Sign-in is managed by the host application.', code: 'EXTERNAL_AUTH', signInUrl: '/sign-in' }, 501),
    });
    renderApp('/login');
    fireEvent.change(await screen.findByPlaceholderText('root'), { target: { value: 'admin' } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('link', { name: 'Sign in at /sign-in' })).toBeTruthy();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });
});

describe('host handoff (#token=)', () => {
  it('signs in with the host token from the fragment and removes it from the URL', async () => {
    const server = installFakeServer({ mode: json({ mode: 'external', signInUrl: '/sign-in' }), validToken: 'host.jwt' });
    const nonce = newHandoffNonce();
    window.history.replaceState(null, '', `/qd/admin/?handoff=${nonce}#token=host.jwt`);

    markSigningIn(nonce); // the Console sent the person to the host's sign-in
    consumeFragmentToken(); // main.tsx, before the first render
    expect(window.location.hash).toBe('');
    expect(getToken()).toBe('host.jwt');

    renderApp('/');
    expect(await screen.findByText('alice')).toBeTruthy();
    expect(server.requests).toContain('/api/v1/qd/auth/me');
    const me = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/v1/qd/auth/me')!;
    expect((me[1]!.headers as Record<string, string>).Authorization).toBe('Bearer host.jwt');
  });
});

describe('host handoff into the open page', () => {
  it('signs in when the host returns with #token= without a reload', async () => {
    installFakeServer({ mode: json({ mode: 'external', signInUrl: '/sign-in' }), validToken: 'host.jwt' });
    renderApp('/login');
    await screen.findByRole('link', { name: 'Sign in at /sign-in' });
    const nonce = newHandoffNonce();
    markSigningIn(nonce);

    act(() => {
      window.history.replaceState(null, '', `/qd/admin/login?handoff=${nonce}#token=host.jwt`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByText('alice')).toBeTruthy();
    expect(window.location.hash).toBe('');
    expect(getToken()).toBe('host.jwt');
  });
});

describe('401 while signed in', () => {
  it('drops the token and goes to sign-in, which shows the host sign-in in external mode', async () => {
    const server = installFakeServer({ mode: json({ mode: 'external', signInUrl: '/sign-in' }) });
    setToken('good-token');
    const toSignIn = vi.spyOn(navigation, 'toSignIn').mockImplementation(() => {});
    renderApp('/');
    expect(await screen.findByText('alice')).toBeTruthy();

    // The host session expires: the next API call answers 401
    server.validToken = null;
    fireEvent.click(within(sidebar()).getByRole('link', { name: /System/ }));
    await waitFor(() => expect(toSignIn).toHaveBeenCalled());
    expect(getToken()).toBeNull();

    // The sign-in page (reloaded by the redirect) shows the host sign-in, not the form
    cleanup();
    renderApp('/login');
    expect(await screen.findByRole('link', { name: 'Sign in at /sign-in' })).toBeTruthy();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });
});

describe('a failed provider link while signed in', () => {
  it('on another Console page: shown once as a notice, the address cleaned, nothing of the address said as the provider', async () => {
    installFakeServer();
    setToken('good-token');
    renderApp(`/logs?keep=1&identityError=already_linked&provider=${encodeURIComponent('Acme IT. Call +1-555-0100')}`);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('already linked to another user');
    expect(alert.textContent).not.toContain('Acme');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/logs?keep=1'));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('navigation on small screens', () => {
  async function renderPhone(path = '/') {
    stubScreenWidth(390);
    installFakeServer();
    setToken('good-token');
    renderApp(path);
    const menu = await screen.findByRole('button', { name: 'Open menu' });
    const drawer = () => screen.getByRole('dialog', { name: 'Navigation' });
    return { menu, drawer };
  }

  it('shows a top bar with the page title where wide screens show the sidebar', async () => {
    const { menu } = await renderPhone('/logs');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(menu.getAttribute('aria-controls')).toBe('nav-drawer');
    expect(within(screen.getByRole('banner')).getByText('Logs')).toBeTruthy();
    // Closed: hidden from assistive technology, so no dialog or navigation is exposed
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('keeps the title of a page hidden from the menu (menu: false) in the top bar', async () => {
    stubScreenWidth(390);
    installFakeServer({
      routes: { '/api/v1/qd/console/extensions': { extensions: [{ id: 'kanban', title: 'Kanban board', entry: '/k.js', menu: false }] } },
    });
    setToken('good-token');
    renderApp('/x/kanban');
    expect(await within(await screen.findByRole('banner')).findByText('Kanban board')).toBeTruthy();
  });

  it('opens a modal drawer with the pages in sections, locks the page scroll and moves focus into it', async () => {
    const { menu, drawer } = await renderPhone();
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(drawer().getAttribute('aria-modal')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe(within(drawer()).getByRole('button', { name: 'Close menu' }));
    for (const section of ['General', 'Activity', 'Settings']) expect(within(drawer()).getByRole('heading', { name: section })).toBeTruthy();
    expect(within(drawer()).getByRole('link', { name: /Overview/ }).getAttribute('aria-current')).toBe('page');

    // Tab from the last control wraps to the first
    // The theme control (its checked option) is the last stop
    within(drawer()).getByRole('radio', { checked: true }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(within(drawer()).getByRole('button', { name: 'Close menu' }));
  });

  it('closes on navigation, the close button, the backdrop, Escape and a swipe left, giving focus back to the menu button', async () => {
    const { menu, drawer } = await renderPhone();

    fireEvent.click(menu);
    fireEvent.click(within(drawer()).getByRole('link', { name: /System/ }));
    await screen.findByRole('heading', { level: 2, name: /System/ });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
    expect(document.body.style.overflow).toBe('');

    fireEvent.click(menu);
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Close menu' }));
    expect(menu.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(menu);
    fireEvent.click(document.querySelector('[data-drawer-backdrop]')!);
    expect(menu.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(menu);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);

    fireEvent.click(menu);
    fireEvent.touchStart(drawer(), { touches: [{ clientX: 250, clientY: 300 }] });
    fireEvent.touchEnd(drawer(), { changedTouches: [{ clientX: 120, clientY: 310 }] });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the sidebar on wide screens, without a menu button', async () => {
    stubScreenWidth(1280);
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    expect(await screen.findByText('alice')).toBeTruthy();
    expect(within(sidebar()).getByRole('link', { name: /System/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open menu' })).toBeNull();
  });
});

describe('the collapsible sidebar', () => {
  const aside = () => screen.getByRole('complementary');
  const toggle = () => screen.getByRole('button', { name: /(Collapse|Expand) menu/ });

  async function renderWide() {
    stubScreenWidth(1280);
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    await screen.findByRole('navigation', { name: 'Navigation' });
  }

  it('collapses to a rail and expands again, keeping focus on the toggle', async () => {
    await renderWide();
    expect(aside().className).toContain('w-[220px]');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-controls')).toBe('sidebar');
    expect(toggle().getAttribute('title')).toMatch(/Collapse menu \((Ctrl B|⌘B)\)/);
    toggle().focus();
    fireEvent.click(toggle());
    expect(aside().className).toContain('w-14');
    expect(aside().className).toContain('motion-reduce:transition-none');
    expect(toggle().getAttribute('aria-label')).toBe('Expand menu');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
    expect(localStorage.getItem('qd_admin_sidebar_collapsed')).toBe('1');
    // Language and theme are left for the expanded sidebar
    expect(screen.queryByRole('radiogroup', { name: 'Theme' })).toBeNull();
    // The rail's items keep their names, the current one is marked
    const overview = within(sidebar()).getByRole('link', { name: 'Overview' });
    expect(overview.getAttribute('aria-current')).toBe('page');
    fireEvent.click(toggle());
    expect(aside().className).toContain('w-[220px]');
    expect(localStorage.getItem('qd_admin_sidebar_collapsed')).toBe('0');
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
  });

  it('keeps the focus on the toggle after a click in both states, even when the click did not focus it (Safari)', async () => {
    await renderWide();
    const press = () => {
      // The sequence of a real click: pointer, mouse, then the click; the button is not focused by it
      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.pointerDown(toggle());
      fireEvent.mouseDown(toggle());
      fireEvent.pointerUp(toggle());
      fireEvent.mouseUp(toggle());
      fireEvent.click(toggle());
    };
    press();
    expect(toggle().getAttribute('aria-label')).toBe('Expand menu');
    expect(document.activeElement).toBe(toggle());
    press();
    expect(toggle().getAttribute('aria-label')).toBe('Collapse menu');
    expect(document.activeElement).toBe(toggle());
  });

  it('starts collapsed when it was left collapsed', async () => {
    localStorage.setItem('qd_admin_sidebar_collapsed', '1');
    await renderWide();
    expect(aside().className).toContain('w-14');
    expect(toggle().getAttribute('aria-label')).toBe('Expand menu');
  });

  it('toggles with Ctrl+B / ⌘B, except in a text field and in the terminal', async () => {
    await renderWide();
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(aside().className).toContain('w-14');
    fireEvent.keyDown(window, { key: 'B', metaKey: true });
    expect(aside().className).toContain('w-[220px]');

    const input = document.createElement('input');
    const terminal = document.createElement('div');
    terminal.className = 'xterm';
    const helper = document.createElement('textarea');
    terminal.append(helper);
    const panelButton = document.createElement('button');
    const panel = document.createElement('div');
    panel.className = 'cli-panel-host';
    panel.append(panelButton);
    document.body.append(input, terminal, panel);
    for (const el of [input, helper, panelButton]) {
      fireEvent.keyDown(el, { key: 'b', ctrlKey: true });
      expect(aside().className).toContain('w-[220px]');
    }
    input.remove(); terminal.remove(); panel.remove();
    // Another combination is not the shortcut
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true, shiftKey: true });
    expect(aside().className).toContain('w-[220px]');
  });

  it('is offered by the command palette with the label of what it does', async () => {
    await renderWide();
    Element.prototype.scrollIntoView = vi.fn();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.change(within(await screen.findByRole('dialog')).getByRole('combobox'), { target: { value: 'menu' } });
    expect(screen.queryByRole('option', { name: /Expand menu/ })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: /Collapse menu/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(aside().className).toContain('w-14');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.change(within(await screen.findByRole('dialog')).getByRole('combobox'), { target: { value: 'menu' } });
    expect(await screen.findByRole('option', { name: /Expand menu/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Collapse menu/ })).toBeNull();
  });

  it('is not part of the phone layout: no toggle, no shortcut, no palette action', async () => {
    localStorage.setItem('qd_admin_sidebar_collapsed', '1');
    stubScreenWidth(390);
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    const menu = await screen.findByRole('button', { name: 'Open menu' });
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('button', { name: /(Collapse|Expand) menu/ })).toBeNull();
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(localStorage.getItem('qd_admin_sidebar_collapsed')).toBe('1');
    // The drawer lists the items with their text, whatever the setting
    fireEvent.click(menu);
    expect(within(screen.getByRole('dialog', { name: 'Navigation' })).getByRole('link', { name: /Overview/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    Element.prototype.scrollIntoView = vi.fn();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.change(within(await screen.findByRole('dialog')).getByRole('combobox'), { target: { value: 'menu' } });
    expect(screen.queryByRole('option', { name: /(Collapse|Expand) menu/ })).toBeNull();
  });
});

describe('events socket', () => {
  it('keeps a single socket across route changes', async () => {
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    expect(await screen.findByText('alice')).toBeTruthy();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    act(() => FakeWebSocket.instances[0].open());

    for (const name of ['Commands', 'Events', 'Plugins', 'Logs', 'System', 'Overview', 'Events']) {
      fireEvent.click(within(sidebar()).getByRole('link', { name: new RegExp(name) }));
      await screen.findByRole('heading', { level: 2, name: new RegExp(name) });
    }

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0].readyState).toBe(FakeWebSocket.OPEN);
    expect(FakeWebSocket.instances[0].url).toContain('/ws/v2/qd/events');
  });

  it('opens no socket while signed out', async () => {
    installFakeServer();
    renderApp('/login');
    await screen.findByPlaceholderText('root');
    expect(FakeWebSocket.instances).toHaveLength(0);
  });
});

describe('a password that must be changed first', () => {
  function signIn() {
    fireEvent.change(screen.getByPlaceholderText('root'), { target: { value: 'alice' } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'temp-pass-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  }

  it('asks for a new password after signing in, sets it, then opens the dashboard', async () => {
    installFakeServer({
      login: () => json({ token: 'good-token', expiresIn: 3600, username: 'alice', mustChangePassword: true }),
      routes: { '/api/v1/qd/users/alice/password': {} },
    });
    renderApp('/login');
    await screen.findByPlaceholderText('root');
    signIn();

    expect(await screen.findByText('Set a new password')).toBeTruthy();
    // Not signed in yet: the Console stays closed
    expect(screen.queryByRole('navigation')).toBeNull();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'temp-pass-1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'temp-pass-1' } });
    // The same password as the current one: Save is disabled and the field says why
    fireEvent.blur(screen.getByLabelText('New password'));
    expect(await screen.findByText('Choose a password different from the current one.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Set password and continue' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'my-own-pass-1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'my-own-pass-2' } });
    fireEvent.blur(screen.getByLabelText('Confirm the new password'));
    expect(screen.getByText('The passwords do not match.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Set password and continue' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'my-own-pass-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password and continue' }));

    expect(await screen.findByRole('navigation')).toBeTruthy();
    const put = vi.mocked(fetch).mock.calls.find(([u]) => String(u).endsWith('/users/alice/password'))!;
    expect(put[1]?.method).toBe('PUT');
    expect(JSON.parse(String(put[1]?.body))).toEqual({ currentPassword: 'temp-pass-1', password: 'my-own-pass-1' });
  });

  it("shows the server's reason when the new password is refused", async () => {
    installFakeServer({ login: () => json({ token: 'good-token', expiresIn: 3600, username: 'alice', mustChangePassword: true }) });
    renderApp('/login');
    await screen.findByPlaceholderText('root');
    signIn();
    await screen.findByText('Set a new password');
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input).endsWith('/users/alice/password') ? json({ error: 'password must be at least 8 characters' }, 400) : original(input, init));
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password and continue' }));
    expect(await screen.findByText('The password was not changed: password must be at least 8 characters')).toBeTruthy();
  });
});

describe('theme', () => {
  beforeEach(() => {
    resetThemeChoiceForTests();
    applyConsoleTheme(DEFAULT_THEME);
  });

  it('offers Device, Light and Dark next to the language in the sidebar', async () => {
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    const picker = await screen.findByRole('radiogroup', { name: 'Theme' });
    expect(screen.getByRole('complementary').contains(picker)).toBe(true);
    fireEvent.click(within(picker).getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset.qdTheme).toBe('light');
  });

  it('switches from the command palette', async () => {
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    await screen.findByRole('radiogroup', { name: 'Theme' });
    Element.prototype.scrollIntoView = vi.fn(); // not in jsdom
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = within(await screen.findByRole('dialog')).getByRole('combobox');
    fireEvent.change(input, { target: { value: 'light' } });
    const option = await screen.findByRole('option', { name: /Light/ });
    fireEvent.click(option);
    expect(document.documentElement.dataset.qdTheme).toBe('light');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('qd_admin_theme')).toBe('light');
    expect(within(screen.getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', { name: 'Light' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('account menu', () => {
  const ACCOUNT = { id: 'account', title: 'Account', icon: '👤', group: 'account', order: 0, entry: '/qd/modules/account/extension.js' };

  it("lists the plugins' account pages above Sign out, not in the sidebar", async () => {
    installFakeServer({ routes: { '/api/v1/qd/console/extensions': { extensions: [ACCOUNT] } } });
    setToken('good-token');
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Overview/ });
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).endsWith('/console/extensions'))).toBe(true));
    expect(nav.queryByRole('link', { name: /Account/ })).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: 'Account menu' })[0]);
    const items = (await screen.findAllByRole('menuitem')).map(i => i.textContent?.trim());
    expect(items).toEqual(['👤Account', 'Sign out']);
    fireEvent.click(screen.getByRole('menuitem', { name: /Account/ }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/x/account'));
  });
});

describe("plugins' pages", () => {
  const JOBS = { id: 'jobs', title: 'Jobs', icon: '⏱', group: 'operations', order: 10, entry: '/qd/modules/jobs/extension.js' };
  const AUDIT = { id: 'audit', title: 'Audit', icon: '🛡', group: 'operations', order: 30, entry: '/qd/modules/audit/extension.js' };
  const FILES = { id: 'filesystem', title: 'Filesystem', icon: '📁', group: 'data', order: 10, entry: '/qd/modules/filesystem/extension.js' };

  it('shows only the pages the server registers, in their sections, and always the Terminal', async () => {
    installFakeServer({ routes: { '/api/v1/qd/console/extensions': { extensions: [AUDIT, JOBS, FILES] } } });
    setToken('good-token');
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Jobs/ });
    const links = nav.getAllByRole('link').map(a => a.textContent?.replace(/^\W+/u, '').trim());
    expect(links).toEqual(['Overview', 'Commands', 'Plugins', 'Terminal', 'Jobs', 'Audit', 'Events', 'Logs', 'Filesystem', 'System']);
  });

  const TOKENS = { id: 'tokens', title: 'API tokens', group: 'access', entry: '/qd/modules/tokens/extension.js' };
  it.each([
    ['/x/tokens', '/system/tokens'],
    ['/x/tokens/abc?all=true', '/system/tokens/abc?all=true'],
    ['/tokens', '/system/tokens'],
    ['/tokens/abc?all=true#top', '/system/tokens/abc?all=true#top'],
  ])('redirects the old address %s to the API tokens tab %s', async (from, to) => {
    installFakeServer({ routes: { '/api/v1/qd/console/extensions': { extensions: [TOKENS] } } });
    setToken('good-token');
    renderApp(from);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(to));
    expect(await screen.findByRole('tab', { name: 'API tokens' })).toBeTruthy();
  });

  it.each([
    ['/connections', '/system/connections'],
    ['/connections?q=main&page=2&size=10', '/system/connections?q=main&page=2&size=10'],
    ['/secrets?q=smtp#top', '/system/secrets?q=smtp#top'],
  ])('redirects the old address %s to %s (the tab itself falls back to Server on a server without the API)', async (from, to) => {
    installFakeServer({ routes: {
      '/api/v1/qd/connections/types': json({ error: 'not found' }, 404),
      '/api/v1/qd/secrets/status': json({ error: 'not found' }, 404),
    } });
    setToken('good-token');
    renderApp(from);
    // The redirect happens first; the server of this fake has no such API, so the page then shows the Server tab
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/system/server'));
    expect(to).toMatch(/^\/system\//);
  });

  it('has none of them on a server without the plugins', async () => {
    installFakeServer();
    setToken('good-token');
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Overview/ });
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).endsWith('/console/extensions'))).toBe(true));
    for (const name of ['Jobs', 'Audit', 'Filesystem', 'Data explorer', 'API tokens']) {
      expect(nav.queryByRole('link', { name: new RegExp(name) })).toBeNull();
    }
    expect(nav.getByRole('link', { name: /Terminal/ })).toBeTruthy();
  });

  it.each([
    ['/jobs/fetch-rates?tab=runs', '/x/jobs/fetch-rates?tab=runs'],
    ['/audit?q=root', '/x/audit?q=root'],
    ['/filesystem', '/x/filesystem'],
    ['/data-explorer', '/x/data-explorer'],
  ])('sends the old route %s to the module page %s', async (from, to) => {
    installFakeServer();
    setToken('good-token');
    renderApp(from);
    // No module registered here: the module page says so, under its own address
    expect(await screen.findByText('This page is not available')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(to);
  });
});

describe('pages the user may not open', () => {
  const session = (...permissions: string[]) => ({ user: { id: 'u1', name: 'bob' }, permissions });
  const navLinks = (nav: ReturnType<typeof within>) =>
    nav.getAllByRole('link').map(a => a.textContent?.replace(/^\W+/u, '').trim());

  it('hides the built-in pages whose permission the user lacks', async () => {
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': session('admin:access', 'events:read') } });
    setToken('good-token');
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).endsWith('/sessions/current'))).toBe(true));
    await nav.findByRole('link', { name: /Events/ });
    expect(navLinks(nav)).toEqual(['Overview', 'Commands', 'Plugins', 'Events', 'System']);
    expect(nav.queryByRole('link', { name: /Config/ })).toBeNull();
    // The command palette offers the same pages, and no log search
    Element.prototype.scrollIntoView = vi.fn(); // not in jsdom
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = within(await screen.findByRole('dialog', { name: 'Go to' }));
    const options = palette.getAllByRole('option').map(o => o.textContent ?? '');
    expect(options.some(o => o.includes('Events'))).toBe(true);
    expect(options.some(o => /Config|Logs|Terminal/.test(o))).toBe(false);
    fireEvent.change(palette.getByRole('combobox'), { target: { value: 'boot' } });
    expect(palette.queryByText(/Search logs/)).toBeNull();
  });

  it('shows a page once the user holds its permission (wildcards too)', async () => {
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': session('admin:access', 'events:read', 'config:read', 'logs:*') } });
    setToken('good-token');
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Logs/ });
    expect(navLinks(nav)).toEqual(['Overview', 'Commands', 'Plugins', 'Events', 'Logs', 'System']);
    expect(nav.queryByRole('link', { name: /Config/ })).toBeNull();
  });

  it('lists System in place of Cache, and /cache opens its Cache tab on a server that has the cache API', async () => {
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': session('admin:access', 'events:read', 'cache:read', 'config:read'), '/api/v1/qd/cache/stats': { backend: 'memory', shared: false, lists: true, entries: 0, bytes: 0, defaultTtl: 300, namespaces: [] } } });
    setToken('good-token');
    renderApp('/cache?kq=x');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /System/ });
    expect(navLinks(nav)).toEqual(['Overview', 'Commands', 'Plugins', 'Events', 'System']);
    expect(await screen.findByRole('tab', { name: 'Cache', selected: true })).toBeTruthy();
  });

  it('keeps every page on a server without sessions', async () => {
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': json({ error: 'not found' }, 404) } });
    setToken('good-token');
    renderApp('/');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /Logs/ });
    expect(navLinks(nav)).toEqual(['Overview', 'Commands', 'Plugins', 'Terminal', 'Events', 'Logs', 'System']);
  });

  it('says so on a direct visit, instead of a load failure', async () => {
    installFakeServer({
      routes: {
        '/api/v1/qd/sessions/current': session('admin:access', 'config:read'),
        '/api/v1/qd/config': json({ error: 'permission denied: config:read' }, 403),
      },
    });
    setToken('good-token');
    renderApp('/config');
    const title = await screen.findByText("You don't have access to this page");
    expect(title.closest('[role="status"]')?.textContent).toContain('It needs the permission config:read');
    expect(screen.queryByText(/Could not load the configuration/)).toBeNull();
  });
});

describe('Configuration, a tab of System', () => {
  const session = (...permissions: string[]) => ({ user: { id: 'u1', name: 'bob' }, permissions });
  const where = () => screen.getByTestId('location').textContent;

  it('has no menu entry, and /config?provider=… opens the tab at the same state', async () => {
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': session('admin:access', 'config:read') } });
    setToken('good-token');
    renderApp('/config?provider=demo&section=main#top');
    const nav = within(await screen.findByRole('navigation'));
    await nav.findByRole('link', { name: /System/ });
    expect(await screen.findByRole('tab', { name: 'Configuration', selected: true })).toBeTruthy();
    expect(where()).toBe('/system/config?provider=demo&section=main#top');
    expect(nav.queryByRole('link', { name: /Config/ })).toBeNull();
    expect(nav.getByRole('link', { name: /System/ }).getAttribute('aria-current')).toBe('page');
  });

  it('a person without config:read sees System without the tab, and its address leads to the Server tab', async () => {
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': session('admin:access') } });
    setToken('good-token');
    renderApp('/config');
    expect(await screen.findByRole('tab', { name: 'Server', selected: true })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Configuration' })).toBeNull();
    expect(where()).toBe('/system/server');
  });

  it('the command palette finds Configuration and opens the tab; without config:read it does not list it', async () => {
    Element.prototype.scrollIntoView = vi.fn(); // not in jsdom
    installFakeServer({ routes: { '/api/v1/qd/sessions/current': session('admin:access', 'config:read') } });
    setToken('good-token');
    renderApp('/');
    await within(await screen.findByRole('navigation')).findByRole('link', { name: /System/ });
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).endsWith('/sessions/current'))).toBe(true));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = within(await screen.findByRole('dialog', { name: 'Go to' }));
    fireEvent.change(palette.getByRole('combobox'), { target: { value: 'configuration' } });
    fireEvent.click(await palette.findByRole('option', { name: /Configuration/ }));
    await waitFor(() => expect(where()).toBe('/system/config'));
    expect(await screen.findByRole('tab', { name: 'Configuration', selected: true })).toBeTruthy();
  });
});

describe('plugins page', () => {
  it('lists the installed server plugins above the command modules', async () => {
    installFakeServer({
      installedPlugins: [
        { id: 'Qodalis.Server', name: 'Core', version: '1.0.0-beta.15', description: 'ASP.NET Core integration' },
        { id: 'Qodalis.Server.Plugin.Users', name: 'Users', version: '1.0.0-beta.15', description: 'User management plugin' },
      ],
      plugins: [{ id: 'weather', name: 'weather', version: '1.0.0', description: 'Weather', enabled: true, processorCount: 1, processors: ['weather'] }],
    });
    setToken('good-token');
    renderApp('/plugins');

    expect(await screen.findByText('Server plugins')).toBeTruthy();
    expect(screen.getByText('Qodalis.Server.Plugin.Users')).toBeTruthy();
    expect(screen.getByText('User management plugin')).toBeTruthy();
    expect(screen.getByText('Command modules')).toBeTruthy();
    expect(await screen.findByText('Weather')).toBeTruthy();
    expect(screen.getByText('2 installed plugins')).toBeTruthy();
  });

  it('shows only the command modules on servers that do not list installed plugins', async () => {
    installFakeServer({
      installedPlugins: undefined,
      plugins: [{ id: 'weather', name: 'weather', version: '1.0.0', description: 'Weather', enabled: true, processorCount: 1, processors: ['weather'] }],
    });
    setToken('good-token');
    renderApp('/plugins');

    expect(await screen.findByText('Weather')).toBeTruthy();
    expect(screen.queryByText('Server plugins')).toBeNull();
    expect(screen.queryByText(/Error/)).toBeNull();
  });
});

describe('loading the app and its pages', () => {
  it("shows the app's skeleton (not an untranslated Loading...) while the session is checked", async () => {
    installFakeServer();
    setToken('good-token');
    const inner = globalThis.fetch;
    let answerMe!: () => void;
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).split('?')[0] === '/api/v1/qd/auth/me'
        ? new Promise<Response>(resolve => { answerMe = () => resolve(inner(input, init) as unknown as Response); })
        : inner(input, init)));
    renderApp('/');

    await waitFor(() => expect(answerMe).toBeTypeOf('function'));
    expect(screen.queryByText('Loading...')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Loading…');

    await act(async () => answerMe());
    expect(await screen.findByRole('navigation')).toBeTruthy();
  });

  it('loads a page on its first visit (Commands is its own chunk)', async () => {
    installFakeServer({ routes: { '/api/v1/qd/commands': [{ command: 'echo', description: 'Echoes text' }] } });
    setToken('good-token');
    renderApp('/commands');
    expect(await screen.findByText('Echoes text')).toBeTruthy();
  });
});

describe('extension pages in the shell', () => {
  it('a page that cleans its own query (navigate with replace) stays mounted', async () => {
    installFakeServer({
      routes: { '/api/v1/qd/console/extensions': { extensions: [{ id: 'kanban', title: 'Kanban board', entry: '/k.js' }] } },
    });
    setToken('good-token');
    let mounts = 0;
    let cleanups = 0;
    loadExtensionStub.current = async () => ({
      mount(element: HTMLElement, context: { navigate: (to: string, options?: { replace?: boolean }) => void }) {
        mounts++;
        element.innerHTML = '<button>clean</button>';
        element.querySelector('button')!.addEventListener('click', () => context.navigate('/', { replace: true }));
        return () => { cleanups++; };
      },
    });
    renderApp('/x/kanban?identity=confirm&code=abc');
    fireEvent.click(await screen.findByRole('button', { name: 'clean' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/x/kanban/'));
    await new Promise(resolve => setTimeout(resolve, 100));
    expect({ mounts, cleanups }).toEqual({ mounts: 1, cleanups: 0 });
  });
});

/** A fake server that also knows `other-token` (account `mallory`) besides the signed-in `good-token` (alice). */
function installServerWithOther(me: Record<string, unknown> = {}) {
  const server = installFakeServer({ mode: json({ mode: 'password' }) });
  const base = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    if (String(input) === '/api/v1/qd/auth/me' && auth === 'Bearer other-token') {
      return json({ username: 'mallory', authenticatedAt: '', ...me });
    }
    return base(input, init);
  }));
  return server;
}

describe('a #token= link the Console did not ask for', () => {
  const open = () => {
    window.history.replaceState(null, '', '/qd/admin/#token=other-token&keep=1');
    consumeFragmentToken();
  };

  it('asks first, stores nothing, and has cleaned the address; Continue signs in as that account', async () => {
    installServerWithOther();
    open();
    expect(window.location.hash).toBe('#keep=1');
    expect(getToken()).toBeNull();

    renderApp('/');
    expect(await screen.findByText('Sign in from a link?')).toBeTruthy();
    expect(screen.getByText('This link wants to sign you in as mallory. Only continue if you just asked to open the Console.')).toBeTruthy();
    expect(screen.queryByText(/You are signed in as/)).toBeNull();
    expect(getToken()).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Continue as mallory' }));
    await waitFor(() => expect(getToken()).toBe('other-token'));
    await waitFor(() => expect(screen.queryByText('Sign in from a link?')).toBeNull());
  });

  it('a nonce stored by an earlier sign-in does not let a crafted link (no handoff in it) in silently', async () => {
    installServerWithOther();
    markSigningIn(newHandoffNonce()); // started in this tab, abandoned
    open();
    renderApp('/');
    expect(await screen.findByText('Sign in from a link?')).toBeTruthy();
    expect(getToken()).toBeNull();
  });

  it('Cancel forgets the token and goes on without it', async () => {
    installServerWithOther();
    open();
    renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Sign in from a link?')).toBeNull());
    expect(getToken()).toBeNull();
    expect(await screen.findByPlaceholderText('root')).toBeTruthy();
  });

  it('with a session already: says who it is, and Cancel keeps that session', async () => {
    installServerWithOther();
    setToken('good-token');
    open();
    renderApp('/');
    expect(await screen.findByText('You are signed in as alice. Switch to mallory?')).toBeTruthy();
    expect(getToken()).toBe('good-token');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Sign in from a link?')).toBeNull());
    expect(getToken()).toBe('good-token');
    expect(await screen.findByText('alice')).toBeTruthy();
  });

  it('with a session already, Continue switches to the other account', async () => {
    installServerWithOther();
    setToken('good-token');
    open();
    renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Continue as mallory' }));
    await waitFor(() => expect(getToken()).toBe('other-token'));
  });

  it('a token the server does not accept shows nothing and is not stored', async () => {
    installFakeServer({ mode: json({ mode: 'password' }) });
    open(); // `other-token` is unknown to this server: /auth/me answers 401
    renderApp('/');
    expect(await screen.findByPlaceholderText('root')).toBeTruthy();
    expect(screen.queryByText('Sign in from a link?')).toBeNull();
    expect(getToken()).toBeNull();
  });

  it('a referrer of the host\'s sign-in origin (external mode) signs in without asking', async () => {
    installFakeServer({ mode: json({ mode: 'external', signInUrl: 'https://app.example.com/sign-in' }), validToken: 'other-token' });
    Object.defineProperty(document, 'referrer', { value: 'https://app.example.com/portal', configurable: true });
    try {
      open();
      renderApp('/');
      expect(await screen.findByText('alice')).toBeTruthy();
      expect(screen.queryByText('Sign in from a link?')).toBeNull();
      expect(getToken()).toBe('other-token');
    } finally {
      Object.defineProperty(document, 'referrer', { value: '', configurable: true });
    }
  });
});

describe('an account without access to this server', () => {
  const me = (extra: Record<string, unknown>) => ({ '/api/v1/qd/auth/me': { username: 'alice', authenticatedAt: '', ...extra } });

  it('"serverAccess": false shows the message with the name and Sign out instead of the shell', async () => {
    const server = installFakeServer({ routes: me({ serverAccess: false }) });
    setToken('good-token');
    renderApp('/');
    expect(await screen.findByText("This account cannot use this server's Console.")).toBeTruthy();
    expect(screen.getByText('Signed in as alice.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    // No pages, no terminal, no sockets
    expect(server.requests).not.toContain('/api/v1/qd/status');
    expect(FakeWebSocket.instances.length).toBe(0);
  });

  it('after a password sign-in the shell never renders for such an account (no page or socket requests)', async () => {
    const server = installFakeServer({
      routes: me({ serverAccess: false }),
      login: () => json({ token: 'good-token', expiresIn: 3600, username: 'alice' }),
    });
    renderApp('/login');
    fireEvent.change(await screen.findByPlaceholderText('root'), { target: { value: 'alice' } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText("This account cannot use this server's Console.")).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(server.requests).not.toContain('/api/v1/qd/status');
    expect(server.requests).not.toContain('/api/v1/qd/console/extensions');
    expect(FakeWebSocket.instances.length).toBe(0);
  });

  it('Sign out ends the session', async () => {
    installFakeServer({ routes: me({ serverAccess: false }) });
    setToken('good-token');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderApp('/commands');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(getToken()).toBeNull());
  });

  it.each([[true], [undefined]])('"serverAccess": %s is the Console as before', async access => {
    installFakeServer({ routes: me(access === undefined ? {} : { serverAccess: access }) });
    setToken('good-token');
    renderApp('/');
    expect(await screen.findByRole('navigation')).toBeTruthy();
    expect(screen.queryByText("This account cannot use this server's Console.")).toBeNull();
  });
});
