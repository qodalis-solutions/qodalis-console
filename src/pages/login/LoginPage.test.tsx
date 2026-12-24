// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { IdentityProviders } from '@qodalis/console-kit';
import LoginPage from './LoginPage';
import { I18nProvider } from '../../i18n';

const login = vi.fn();
const retry = vi.fn();
const changeOwnPassword = vi.fn();

let signedIn = false;
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: signedIn ? { id: '1', name: 'ann' } : null, loading: false, authMode: { mode: 'password' }, login, retry, mustChangePassword: false }),
}));
vi.mock('../../api/auth', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/auth')>()),
  changeOwnPassword: (...args: unknown[]) => changeOwnPassword(...args),
}));

/** What `/identity/providers` answers (`null`: a server without the Identity plugin, 404; `'fail'`: the request fails). */
function serveProviders(answer: IdentityProviders | null | 'fail') {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) !== '/api/v1/qcli/identity/providers') return new Response('{}', { status: 404 });
    if (answer === 'fail') throw new TypeError('network');
    if (answer === null) return new Response('{"error":"not found"}', { status: 404 });
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  serveProviders(null);
  window.history.replaceState(null, '', '/');
  localStorage.setItem('qcli_admin_locale', 'en');
  login.mockReset();
  retry.mockReset();
  changeOwnPassword.mockReset();
  signedIn = false;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The sign-in page once the server's providers are known (the form, or the buttons). */
async function renderPage(state?: unknown) {
  render(<MemoryRouter initialEntries={[{ pathname: '/login', state }]}><I18nProvider><LoginPage /></I18nProvider></MemoryRouter>);
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
}
const buttonOf = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('sign-in form', () => {
  it('links the Username and Password labels to their inputs', async () => {
    await renderPage();
    const username = screen.getByLabelText('Username') as HTMLInputElement;
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    expect(username.type).toBe('text');
    expect(password.type).toBe('password');
  });

  it('keeps Sign in off, with the reason, until both fields are filled, then sends them unchanged', async () => {
    login.mockResolvedValue({ passwordChangeRequired: false });
    await renderPage();
    expect(buttonOf('Sign in').disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Username, Password');

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    expect(buttonOf('Sign in').disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Password');

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    expect(buttonOf('Sign in').disabled).toBe(false);
    fireEvent.click(buttonOf('Sign in'));
    await waitFor(() => expect(login).toHaveBeenCalledWith('ann', 'secret'));
  });

  it('shows an error under a field once it was left empty', async () => {
    await renderPage();
    fireEvent.blur(screen.getByLabelText('Username'));
    expect(screen.getByRole('alert').textContent).toBeTruthy();
  });

  it('shows the invalid credentials banner when sign-in fails', async () => {
    login.mockRejectedValue(new Error('401'));
    await renderPage();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'bad' } });
    fireEvent.click(buttonOf('Sign in'));
    expect(await screen.findByText(/invalid/i)).toBeTruthy();
  });
});

describe('new password step', () => {
  async function toNewPassword() {
    login.mockResolvedValue({ passwordChangeRequired: true });
    await renderPage();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'oldpass' } });
    fireEvent.click(buttonOf('Sign in'));
    await screen.findByLabelText('New password');
  }

  it('keeps Set password off until the passwords match and differ from the current one', async () => {
    await toNewPassword();
    const set = () => screen.getByRole('button', { name: /set password/i }) as HTMLButtonElement;
    expect(set().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: New password, Confirm the new password');

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'oldpass' } });
    fireEvent.blur(screen.getByLabelText('New password'));
    expect(set().disabled).toBe(true);
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'other' } });
    fireEvent.blur(screen.getByLabelText('Confirm the new password'));
    expect(set().disabled).toBe(true);
    expect(screen.getByLabelText('Confirm the new password').getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'newpass1' } });
    expect(set().disabled).toBe(false);
  });

  it('changes the password with the typed values and goes on', async () => {
    changeOwnPassword.mockResolvedValue(undefined);
    retry.mockResolvedValue(true);
    await toNewPassword();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: /set password/i }));
    await waitFor(() => expect(changeOwnPassword).toHaveBeenCalledWith('ann', 'oldpass', 'newpass1'));
  });

  it('shows the failure of the change in a banner', async () => {
    changeOwnPassword.mockRejectedValue(new Error('too short'));
    await toNewPassword();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: /set password/i }));
    expect((await screen.findByText(/too short/)).textContent).toContain('too short');
  });
});

const GITHUB = { id: 'github', title: 'GitHub', icon: 'github' };
const GOOGLE = { id: 'google', title: 'Google', icon: 'google' };
const linkOf = (name: string) => screen.getByRole('link', { name }) as HTMLAnchorElement;

/** The `returnTo` of a provider's start link, with the nonce it carries split off (`handoff=<32 hex>`). */
function returnToOf(name: string): { path: string; nonce: string } {
  const href = linkOf(name).getAttribute('href')!;
  expect(href.startsWith('/api/v1/qcli/identity/')).toBe(true);
  const returnTo = new URL(href, 'http://x').searchParams.get('returnTo')!;
  const url = new URL(returnTo, 'http://x');
  const nonce = url.searchParams.get('handoff')!;
  expect(nonce).toMatch(/^[0-9a-f]{32}$/);
  url.searchParams.delete('handoff');
  return { path: `${url.pathname}${url.search}`, nonce };
}

describe('sign-in with a provider', () => {
  it('shows one full-width link per provider with its icon, then the divider and the password form', async () => {
    serveProviders({ providers: [GITHUB, GOOGLE], signUp: false, password: true });
    await renderPage();
    expect(linkOf('Continue with GitHub').getAttribute('href')).toMatch(/^\/api\/v1\/qcli\/identity\/github\/start\?returnTo=/);
    expect(linkOf('Continue with Google').getAttribute('href')).toMatch(/^\/api\/v1\/qcli\/identity\/google\/start\?returnTo=/);
    expect(returnToOf('Continue with GitHub').path).toBe('/qcli/admin/');
    expect(linkOf('Continue with GitHub').querySelector('svg')?.getAttribute('data-icon')).toBe('github');
    expect(linkOf('Continue with Google').querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('separator').textContent).toBe('or sign in with a password');
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(screen.queryByText('New here? Continuing creates your account.')).toBeNull();
  });

  it('says that continuing creates an account when the server signs new people up', async () => {
    serveProviders({ providers: [GITHUB], signUp: true, password: true });
    await renderPage();
    expect(screen.getByText('New here? Continuing creates your account.')).toBeTruthy();
  });

  it('gives an unknown provider the generic key icon', async () => {
    serveProviders({ providers: [{ id: 'acme', title: 'Acme SSO', icon: 'acme' }], signUp: false, password: true });
    await renderPage();
    expect(linkOf('Continue with Acme SSO').querySelector('svg')?.getAttribute('data-icon')).toBe('key');
  });

  it('shows the page as it was when the server has no Identity plugin (404)', async () => {
    serveProviders(null);
    await renderPage();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.getByLabelText('Username')).toBeTruthy();
  });

  it('shows the page as it was when the providers cannot be read', async () => {
    serveProviders('fail');
    await renderPage();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByLabelText('Username')).toBeTruthy();
  });

  it('shows the page as it was when the server lists no providers', async () => {
    serveProviders({ providers: [], signUp: false, password: true });
    await renderPage();
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.getByLabelText('Username')).toBeTruthy();
  });

  it('hides the password form when the server turned it off, behind a link that reveals it', async () => {
    serveProviders({ providers: [GITHUB], signUp: false, password: false });
    await renderPage();
    expect(screen.queryByLabelText('Username')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();

    fireEvent.click(buttonOf('Sign in with a password instead'));
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(screen.getByRole('separator').textContent).toBe('or sign in with a password');
    expect(screen.queryByRole('button', { name: 'Sign in with a password instead' })).toBeNull();
  });

  it('keeps working with the password form beside the buttons', async () => {
    serveProviders({ providers: [GITHUB], signUp: false, password: true });
    login.mockResolvedValue({ passwordChangeRequired: false });
    await renderPage();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.click(buttonOf('Sign in'));
    await waitFor(() => expect(login).toHaveBeenCalledWith('ann', 'secret'));
  });

  it('returns to the Console page that was asked for, behind the Console base', async () => {
    serveProviders({ providers: [GITHUB], signUp: false, password: true });
    await renderPage({ from: '/x/users?tab=groups' });
    expect(returnToOf('Continue with GitHub').path).toBe('/qcli/admin/x/users?tab=groups');
  });

  it('puts a fresh random nonce in the return URL and stores it when the link is clicked', async () => {
    serveProviders({ providers: [GITHUB, GOOGLE], signUp: false, password: true });
    sessionStorage.clear();
    await renderPage();
    const { nonce } = returnToOf('Continue with GitHub');
    expect(returnToOf('Continue with Google').nonce).toBe(nonce);
    expect(sessionStorage.getItem('qcli-console-signing-in')).toBeNull();
    // Only the click starts a sign-in (the browser would follow the link: here it is stopped)
    const link = linkOf('Continue with GitHub');
    link.addEventListener('click', e => e.preventDefault());
    fireEvent.click(link);
    expect(JSON.parse(sessionStorage.getItem('qcli-console-signing-in')!).nonce).toBe(nonce);
  });

  it.each([['//evil.example/x'], ['/\\evil.example'], ['https://evil.example/x'], ['javascript:alert(1)'], [42], ['/login']])(
    'never sends %s as returnTo',
    async from => {
      serveProviders({ providers: [GITHUB], signUp: false, password: true });
      await renderPage({ from });
      expect(returnToOf('Continue with GitHub').path).toBe('/qcli/admin/');
    },
  );
});

describe('identity errors', () => {
  const alertText = () => screen.getByRole('alert').textContent;

  it('turns identityError into a message above the buttons and takes it out of the address', async () => {
    serveProviders({ providers: [GITHUB], signUp: true, password: true });
    window.history.replaceState(null, '', '/login?identityError=sign_up_disabled&provider=github&keep=1#x');
    await renderPage();
    expect(alertText()).toBe('This server does not create accounts from GitHub. Ask an administrator for an account, then link GitHub on your Account page.');
    expect(window.location.search).toBe('?keep=1');
    expect(window.location.hash).toBe('#x');
    // above the buttons
    const alert = screen.getByRole('alert');
    expect(alert.compareDocumentPosition(linkOf('Continue with GitHub')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['access_denied', 'GitHub sign-in was cancelled. Press the button to try again.'],
    ['account_disabled', 'This account is disabled. Contact an administrator.'],
    ['rate_limited', 'Too many attempts. Wait a minute, then try again.'],
    ['something_new', 'The sign-in did not work. Try again; if it keeps happening, contact an administrator.'],
  ])('says what happened for %s', async (code, text) => {
    serveProviders({ providers: [GITHUB], signUp: false, password: true });
    window.history.replaceState(null, '', `/login?identityError=${code}&provider=github`);
    await renderPage();
    expect(alertText()).toBe(text);
    expect(window.location.search).toBe('');
  });

  it('shows the message on a server that no longer lists providers, and cleans the address', async () => {
    serveProviders(null);
    window.history.replaceState(null, '', '/login?identityError=invalid_state');
    await renderPage();
    expect(alertText()).toMatch(/could not be completed/);
    expect(window.location.search).toBe('');
  });

  it('is translated', async () => {
    localStorage.setItem('qcli_admin_locale', 'ro');
    serveProviders({ providers: [GITHUB], signUp: false, password: true });
    window.history.replaceState(null, '', '/login?identityError=account_disabled');
    await renderPage();
    expect(alertText()).toBe('Acest cont este dezactivat. Contactează un administrator.');
    expect(linkOf('Continuă cu GitHub')).toBeTruthy();
  });
});

describe('the page that was asked for', () => {
  function Where() {
    const { pathname, search } = useLocation();
    return <div data-testid="where">{`${pathname}${search}`}</div>;
  }
  function renderRouted(state?: unknown) {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
        <I18nProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </I18nProvider>
      </MemoryRouter>,
    );
  }

  it('goes there after a password sign-in', async () => {
    login.mockImplementation(async () => { signedIn = true; return { passwordChangeRequired: false }; });
    renderRouted({ from: '/x/users?tab=groups' });
    await screen.findByLabelText('Username');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.click(buttonOf('Sign in'));
    expect((await screen.findByTestId('where')).textContent).toBe('/x/users?tab=groups');
  });

  it('goes there when already signed in', async () => {
    signedIn = true;
    renderRouted({ from: '/logs' });
    expect((await screen.findByTestId('where')).textContent).toBe('/logs');
  });

  it.each([['//evil.example'], ['https://evil.example'], ['/login'], ['/login?x=1'], [undefined]])('goes to the root instead of %s', async from => {
    signedIn = true;
    renderRouted(from === undefined ? undefined : { from });
    expect((await screen.findByTestId('where')).textContent).toBe('/');
  });
});

describe('a crafted provider id', () => {
  it('never reaches the error text', async () => {
    serveProviders({ providers: [GITHUB], signUp: false, password: true });
    window.history.replaceState(null, '', '/login?identityError=sign_up_disabled&provider=' + encodeURIComponent('Acme IT. Call +1-555-0100'));
    await renderPage();
    const text = screen.getByRole('alert').textContent!;
    expect(text).not.toContain('Acme');
    expect(text).toContain('the provider');
  });
});
