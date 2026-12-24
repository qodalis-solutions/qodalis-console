// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, defineExtension, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension, type FakeServer } from '@qodalis/console-kit/testing';
import extension from './index';
import AccountPage from './AccountPage';
import { messages } from './messages';

const goTo = vi.fn();
vi.mock('./redirect', async importOriginal => ({ ...(await importOriginal<typeof import('./redirect')>()), goTo: (url: string) => goTo(url) }));

const NOW = Date.now();
const GITHUB = { id: 'github', title: 'GitHub', icon: 'github' };
const GOOGLE = { id: 'google', title: 'Google', icon: 'google' };
const OCTOCAT = { provider: 'github', title: 'GitHub', icon: 'github', login: 'octocat', email: 'o@example.com', createdAt: NOW - 9 * 86_400_000, lastUsedAt: NOW - 2 * 86_400_000 };
const USER = { id: '1', name: 'root', email: 'root@example.com', groups: ['admin'], disabled: false, mustChangePassword: false, createdAt: NOW, updatedAt: NOW };
const ALICE = { ...USER, id: '2', name: 'alice', email: 'alice@example.com', groups: ['users'] };

interface Options {
  /** `null`: a server without the Identity plugin. */
  links?: { links: unknown[]; providers: unknown[]; hasPassword: boolean } | null;
  /** The answer of `DELETE /identity/links/{provider}`. */
  unlinkStatus?: number;
  /** `GET /identity/users/{id}/links`: a list, or a status. */
  userLinks?: unknown[] | number;
}

function server(calls: string[], options: Options = {}): FakeServer {
  return async (path, init) => {
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${path}${init?.body ? ` ${init.body}` : ''}`);
    if (path === '/api/v1/qcli/auth/mode') return json({ mode: 'password' });
    if (path === '/api/v1/qcli/sessions/current') return json({ user: USER, permissions: ['*'], usersReadOnly: false, groupsReadOnly: false });
    if (path.startsWith('/api/v1/qcli/permissions')) return json([]);
    if (path === '/api/v1/qcli/identity/links' && method === 'GET') {
      return options.links === null ? json({ error: 'not found' }, 404) : json(options.links ?? { links: [OCTOCAT], providers: [GITHUB, GOOGLE], hasPassword: true });
    }
    if (path === '/api/v1/qcli/identity/link-intents') return json({ intent: 'abc123', expiresIn: 120 });
    if (path.startsWith('/api/v1/qcli/identity/links/') && method === 'DELETE') {
      return options.unlinkStatus === 409 ? json({ error: 'last sign-in method', code: 'last_sign_in_method' }, 409) : new Response(null, { status: options.unlinkStatus ?? 204 });
    }
    if (path === '/api/v1/qcli/identity/users/2/links' && method === 'GET') {
      const answer = options.userLinks ?? [];
      return typeof answer === 'number' ? json({ error: 'no' }, answer) : json({ links: answer });
    }
    if (path.startsWith('/api/v1/qcli/identity/users/2/links/') && method === 'DELETE') return new Response(null, { status: 204 });
    if (path.startsWith('/api/v1/qcli/users/stats')) return json({ error: 'not found' }, 404);
    if (path.startsWith('/api/v1/qcli/users')) return json([USER, ALICE]);
    if (path.startsWith('/api/v1/qcli/groups')) return json([]);
    if (path.startsWith('/api/v1/qcli/sessions')) return json([]);
    return json({ error: 'not found' }, 404);
  };
}

let unmount: (() => void) | undefined;
let console_: ReturnType<typeof fakeConsole>;
async function render(id: 'users' | 'account', calls: string[], options: Options = {}, extra: { path?: string; language?: string } = {}) {
  console_ = fakeConsole(id, { server: server(calls, options), ...extra });
  unmount = await mountExtension(extension as ConsoleExtension, console_.context);
}

beforeEach(() => {
  goTo.mockReset();
  window.history.replaceState(null, '', '/qcli/admin/x/account');
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

describe('Account page: sign-in methods', () => {
  it('lists the password and a row per provider: linked (who, last used) or not (Link)', async () => {
    await render('account', []);
    const card = (await screen.findByRole('heading', { name: 'Sign-in methods' })).closest('section')!;
    expect(within(card).getByText('Password').nextElementSibling?.textContent).toBe('Set');
    expect(card.textContent).toContain('GitHub · octocat · last used 2 days ago');
    expect(within(card).getByRole('button', { name: 'Unlink GitHub' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Link Google' })).toBeTruthy();
    expect(card.textContent).toContain('Google · Not linked');
  });

  it('says when there is no password and when a link was never used', async () => {
    await render('account', [], { links: { links: [{ ...OCTOCAT, lastUsedAt: undefined }, { provider: 'google', title: 'Google', login: 'me' }], providers: [GITHUB, GOOGLE], hasPassword: false } });
    const card = (await screen.findByRole('heading', { name: 'Sign-in methods' })).closest('section')!;
    expect(within(card).getByText('Password').nextElementSibling?.textContent).toBe('Not set');
    expect(card.textContent).toContain('GitHub · octocat · not used yet');
  });

  it('is not shown when the server has no Identity plugin (404)', async () => {
    const calls: string[] = [];
    await render('account', calls, { links: null });
    expect(await screen.findByText('Profile')).toBeTruthy();
    await waitFor(() => expect(calls).toContain('GET /api/v1/qcli/identity/links'));
    expect(screen.queryByText('Sign-in methods')).toBeNull();
  });

  it('links a provider: posts the intent, then goes to /start with the intent and this page', async () => {
    const calls: string[] = [];
    await render('account', calls);
    fireEvent.click(await screen.findByRole('button', { name: 'Link Google' }));
    await waitFor(() => expect(goTo).toHaveBeenCalledTimes(1));
    expect(calls).toContain('POST /api/v1/qcli/identity/link-intents {"provider":"google"}');
    expect(goTo).toHaveBeenCalledWith('/api/v1/qcli/identity/google/start?mode=link&intent=abc123&returnTo=%2Fqcli%2Fadmin%2Fx%2Faccount');
  });

  it('keeps the page query in returnTo but never the callback parameters', async () => {
    window.history.replaceState(null, '', '/qcli/admin/x/account?tab=a&identityError=x&provider=github');
    await render('account', []);
    fireEvent.click(await screen.findByRole('button', { name: 'Link Google' }));
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(goTo.mock.calls[0][0]).toMatch(/returnTo=%2Fqcli%2Fadmin%2Fx%2Faccount%3Ftab%3Da$/);
  });

  it('says so when the link intent cannot be made, and stays on the page', async () => {
    const base = server([]);
    console_ = fakeConsole('account', { server: (path, init) => (path.endsWith('/link-intents') ? json({ error: 'too many requests' }, 429) : base(path, init)) });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    fireEvent.click(await screen.findByRole('button', { name: 'Link Google' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Linking Google did not start: too many requests');
    expect(goTo).not.toHaveBeenCalled();
  });

  it('unlinks after a confirmation', async () => {
    const calls: string[] = [];
    await render('account', calls);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink GitHub' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unlink GitHub?' });
    expect(calls.some(c => c.startsWith('DELETE'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(calls).toContain('DELETE /api/v1/qcli/identity/links/github'));
    await waitFor(() => expect(console_.state.notices).toContainEqual({ message: 'GitHub unlinked', kind: 'success' }));
  });

  it('does not unlink when the confirmation is cancelled', async () => {
    const calls: string[] = [];
    await render('account', calls);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink GitHub' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(calls.some(c => c.startsWith('DELETE'))).toBe(false);
  });

  it('disables Unlink, with the reason, for the last way to sign in', async () => {
    await render('account', [], { links: { links: [OCTOCAT], providers: [GITHUB], hasPassword: false } });
    const unlink = (await screen.findByRole('button', { name: 'Unlink GitHub' })) as HTMLButtonElement;
    expect(unlink.disabled).toBe(true);
    const hint = 'This is your only way to sign in. Set a password or link another account first.';
    expect(unlink.title).toBe(hint);
    expect(document.getElementById(unlink.getAttribute('aria-describedby')!)?.textContent).toBe(hint);
  });

  it('keeps Unlink on with a password, or with two links', async () => {
    await render('account', [], { links: { links: [OCTOCAT, { ...OCTOCAT, provider: 'google', title: 'Google' }], providers: [GITHUB, GOOGLE], hasPassword: false } });
    expect(((await screen.findByRole('button', { name: 'Unlink GitHub' })) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Unlink Google' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the 409 last_sign_in_method answer in the dialog', async () => {
    await render('account', [], { unlinkStatus: 409 });
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink GitHub' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('the only way to sign in');
  });

  it('confirms a link: cleans the address first, posts the code, tells "<Provider> linked" and refreshes the card', async () => {
    const calls: string[] = [];
    let linked = false;
    const base = server(calls);
    console_ = fakeConsole('account', {
      path: '/x/account?identity=confirm&provider=google&code=v1.sealed&keep=1',
      server: async (path, init) => {
        if (path === '/api/v1/qcli/identity/links/confirm') {
          // The address was already cleaned when the request went out
          expect(console_.state.path).toBe('/x/account?keep=1');
          linked = true;
          calls.push(`POST ${path} ${init?.body}`);
          return json({ link: { ...OCTOCAT, provider: 'google', title: 'Google', login: 'me' } });
        }
        if (path === '/api/v1/qcli/identity/links' && linked) calls.push('refreshed');
        return base(path, init);
      },
    });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    await waitFor(() => expect(console_.state.notices).toContainEqual({ message: 'Google linked', kind: 'success' }));
    expect(calls).toContain('POST /api/v1/qcli/identity/links/confirm {"code":"v1.sealed"}');
    await waitFor(() => expect(calls).toContain('refreshed'));
    expect(console_.state.path).toBe('/x/account?keep=1');
    expect(console_.state.notices.filter(n => n.message === 'Google linked')).toHaveLength(1);
    expect(calls.filter(c => c.startsWith('POST /api/v1/qcli/identity/links/confirm'))).toHaveLength(1);
  });

  it('shows "Linking <Provider>…" while the confirmation runs', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const base = server([]);
    console_ = fakeConsole('account', {
      path: '/x/account?identity=confirm&provider=google&code=v1.sealed',
      server: async (path, init) => (path === '/api/v1/qcli/identity/links/confirm' ? (await gate, json({ link: OCTOCAT })) : base(path, init)),
    });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    expect((await screen.findByRole('status')).textContent).toBe('Linking Google…');
    release();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Google linked'));
  });

  it.each([
    [400, 'invalid_code', 'That link attempt expired. Try linking again.'],
    [403, 'forbidden', 'This link was started from another account. Sign in to that account, or start again here.'],
    [409, 'already_linked', 'This Google account is already linked to another user. Sign in as that user and unlink it there, or use a different Google account.'],
    [409, 'provider_already_linked', 'Your account already has a different Google account linked. Unlink it first, then link the new one.'],
    [429, 'rate_limited', 'Too many attempts. Wait a minute, then try again.'],
    [500, 'boom', 'Linking Google did not complete. Try again; if it keeps happening, contact an administrator.'],
  ])('explains a refused confirmation (%i %s)', async (status, code, text) => {
    const base = server([]);
    console_ = fakeConsole('account', {
      path: '/x/account?identity=confirm&provider=google&code=v1.sealed',
      server: (path, init) => (path === '/api/v1/qcli/identity/links/confirm' ? json({ error: 'no', code }, status) : base(path, init)),
    });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(console_.state.notices.some(n => n.kind === 'success')).toBe(false);
    expect(console_.state.path).toBe('/x/account');
  });

  it('does not confirm without a code, and the old identity=linked is ignored', async () => {
    const calls: string[] = [];
    await render('account', calls, {}, { path: '/x/account?identity=linked&provider=github' });
    await screen.findByRole('heading', { name: 'Sign-in methods' });
    expect(calls.some(c => c.includes('/links/confirm'))).toBe(false);
    expect(console_.state.notices).toEqual([]);
  });

  it('explains a failed link (already linked to someone else) in the card and cleans the address', async () => {
    await render('account', [], {}, { path: '/x/account?identityError=already_linked&provider=google' });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('This Google account is already linked to another user. Sign in as that user and unlink it there, or use a different Google account.');
    expect(console_.state.path).toBe('/x/account');
  });

  it('is translated', async () => {
    await render('account', [], {}, { language: 'de' });
    expect(await screen.findByRole('heading', { name: 'Anmeldemethoden' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Google verknüpfen' })).toBeTruthy();
  });
});

describe('Account page: the callback', () => {
  const GATED = (calls: string[], gate: Promise<void>, base = server(calls)): FakeServer => async (path, init) => {
    if (path === '/api/v1/qcli/identity/links/confirm') {
      calls.push(`POST ${path} ${init?.body}`);
      await gate;
      return json({ link: { ...OCTOCAT, provider: 'google', title: 'Google', login: 'me' } });
    }
    return base(path, init);
  };
  const CONFIRM_PATH = '/x/account?identity=confirm&provider=google&code=v1.sealed';

  it('never says text from the address as the provider: an unknown id gets "the provider"', async () => {
    const crafted = encodeURIComponent('Acme IT. Call +1-555-0100');
    await render('account', [], {}, { path: `/x/account?identityError=sign_up_disabled&provider=${crafted}` });
    const text = (await screen.findByRole('alert')).textContent!;
    expect(text).not.toContain('Acme');
    expect(text).toContain('the provider');
  });

  it('says "Linking the provider…" and the outcome without the crafted id', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const crafted = encodeURIComponent('Acme IT. Call +1-555-0100');
    console_ = fakeConsole('account', { path: `/x/account?identity=confirm&provider=${crafted}&code=v1.sealed`, server: GATED([], gate) });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    expect((await screen.findByRole('status')).textContent).toBe('Linking the provider…');
    release();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('the provider linked'));
    expect(console_.state.notices.map(n => n.message).join()).not.toContain('Acme');
  });

  it('confirms a link under React.StrictMode (it does not stay on "Linking…")', async () => {
    const calls: string[] = [];
    const strict = defineExtension(() => <StrictMode><AccountPage /></StrictMode>);
    console_ = fakeConsole('account', { path: CONFIRM_PATH, server: GATED(calls, Promise.resolve()) });
    unmount = await mountExtension(strict, console_.context);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Google linked'));
    expect(screen.queryByText('Linking Google…')).toBeNull();
    expect(calls.filter(c => c.startsWith('POST'))).toHaveLength(1);
  });

  it('cleans the callback parameters from the address even when the session cannot be read', async () => {
    const base = server([]);
    console_ = fakeConsole('account', {
      path: '/x/account?identityError=access_denied&provider=github&keep=1',
      server: (path, init) => (path === '/api/v1/qcli/sessions/current' ? json({ error: 'boom' }, 500) : base(path, init)),
    });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    await waitFor(() => expect(console_.state.path).toBe('/x/account?keep=1'));
  });

  it('says Sign-in methods could not be loaded (not "unlink failed") when the links request fails', async () => {
    const base = server([]);
    console_ = fakeConsole('account', {
      server: (path, init) => (path === '/api/v1/qcli/identity/links' ? json({ error: 'boom' }, 500) : base(path, init)),
    });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    const alert = await screen.findByText(/could not be loaded/);
    expect(alert.textContent).toMatch(/^Sign-in methods could not be loaded: /);
    expect(alert.textContent).not.toContain('not unlinked');
  });
});

describe('Account page: password form', () => {
  const PASSWORD_PUT = '/api/v1/qcli/users/1/password';
  function passwordServer(calls: string[], links: Options['links']): FakeServer {
    const base = server(calls, { links });
    return (path, init) => (path === PASSWORD_PUT ? (calls.push(`PUT ${path} ${init?.body}`), new Response(null, { status: 204 })) : base(path, init));
  }

  it('sets a password without a current one when none is set, then shows Password as set', async () => {
    const calls: string[] = [];
    let hasPassword = false;
    const base = passwordServer(calls, undefined);
    console_ = fakeConsole('account', {
      server: (path, init) => (path === '/api/v1/qcli/identity/links' && (init?.method ?? 'GET') === 'GET'
        ? json({ links: [OCTOCAT], providers: [GITHUB], hasPassword })
        : (path === PASSWORD_PUT && (hasPassword = true), base(path, init))),
    });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    const heading = await screen.findByRole('heading', { name: 'Set a password' });
    const card = heading.closest('section')!;
    expect(within(card).queryByLabelText('Current password')).toBeNull();
    fireEvent.change(within(card).getByLabelText('New password'), { target: { value: 'hunter22!' } });
    fireEvent.change(within(card).getByLabelText('Confirm the new password'), { target: { value: 'hunter22!' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Set a password' }));
    await waitFor(() => expect(calls).toContain(`PUT ${PASSWORD_PUT} {"password":"hunter22!"}`));
    await waitFor(() => expect(console_.state.notices).toContainEqual({ message: 'Password set', kind: 'success' }));
    const methods = (await screen.findByRole('heading', { name: 'Sign-in methods' })).closest('section')!;
    await waitFor(() => expect(within(methods).getByText('Password').nextElementSibling?.textContent).toBe('Set'));
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeTruthy();
  });

  it('keeps the current-password form when a password is set', async () => {
    const calls: string[] = [];
    console_ = fakeConsole('account', { server: passwordServer(calls, undefined) });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    const card = (await screen.findByRole('heading', { name: 'Change password' })).closest('section')!;
    fireEvent.change(within(card).getByLabelText('Current password'), { target: { value: 'old-pass' } });
    fireEvent.change(within(card).getByLabelText('New password'), { target: { value: 'new-pass-1' } });
    fireEvent.change(within(card).getByLabelText('Confirm the new password'), { target: { value: 'new-pass-1' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(calls).toContain(`PUT ${PASSWORD_PUT} {"currentPassword":"old-pass","password":"new-pass-1"}`));
  });

  it('treats a server without the Identity plugin (404) as having a password', async () => {
    console_ = fakeConsole('account', { server: passwordServer([], null) });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    const card = (await screen.findByRole('heading', { name: 'Change password' })).closest('section')!;
    expect(within(card).getByLabelText('Current password')).toBeTruthy();
    expect(screen.queryByText('Set a password')).toBeNull();
  });

  it('is translated', async () => {
    console_ = fakeConsole('account', { server: server([], { links: { links: [], providers: [GITHUB], hasPassword: false } }), language: 'de' });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    expect(await screen.findByRole('heading', { name: 'Passwort festlegen' })).toBeTruthy();
  });
});

describe('Users page: linked accounts of a user', () => {
  async function openAlice(calls: string[], options: Options) {
    await render('users', calls, options);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit alice' }));
    return screen.findByRole('dialog', { name: 'Edit alice' });
  }

  it('lists them in the user dialog and unlinks one after a confirmation', async () => {
    const calls: string[] = [];
    const dialog = await openAlice(calls, { userLinks: [OCTOCAT] });
    const list = await within(dialog).findByRole('list', { name: 'Linked sign-in accounts' });
    expect(list.textContent).toContain('GitHub · octocat');
    fireEvent.click(within(list).getByRole('button', { name: 'Unlink GitHub' }));
    const confirm = await screen.findByRole('dialog', { name: 'Unlink GitHub?' });
    expect(confirm.textContent).toContain('Unlink GitHub from alice?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(calls).toContain('DELETE /api/v1/qcli/identity/users/2/links/github'));
  });

  it.each([[404], [403]])('shows nothing when the endpoint answers %s', async status => {
    const calls: string[] = [];
    const dialog = await openAlice(calls, { userLinks: status });
    await waitFor(() => expect(calls).toContain('GET /api/v1/qcli/identity/users/2/links'));
    expect(within(dialog).queryByText('Linked sign-in accounts')).toBeNull();
  });

  it('shows nothing for a user without linked accounts', async () => {
    const calls: string[] = [];
    const dialog = await openAlice(calls, { userLinks: [] });
    await waitFor(() => expect(calls).toContain('GET /api/v1/qcli/identity/users/2/links'));
    expect(within(dialog).queryByText('Linked sign-in accounts')).toBeNull();
  });

  it('does not ask for them when the caller may not read users', async () => {
    const calls: string[] = [];
    console_ = fakeConsole('users', { server: server(calls, { userLinks: [OCTOCAT] }), permissions: ['users:update', 'sessions:read'] });
    unmount = await mountExtension(extension as ConsoleExtension, console_.context);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit alice' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit alice' });
    await new Promise(r => setTimeout(r, 30));
    expect(within(dialog).queryByText('Linked sign-in accounts')).toBeNull();
    expect(calls.some(c => c.includes('/identity/users/2/links'))).toBe(false);
  });

  it('shows a small error, not nothing, when the request fails with a 500', async () => {
    const dialog = await openAlice([], { userLinks: 500 });
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/^Sign-in methods could not be loaded: /);
  });
});

describe('identity messages', () => {
  it('has no unused keys and "Sie" throughout in German', () => {
    const de = messages.identity.de as Record<string, string>;
    expect('loading' in (messages.identity.en as object)).toBe(false);
    expect('adminNone' in (messages.identity.en as object)).toBe(false);
    for (const [key, text] of Object.entries(de)) expect({ key, du: /\b(du|dich|dir|dein\w*|Melde|Lege|wende|beginne)\b/.test(text) }).toEqual({ key, du: false });
    expect(messages.users.de.setOwnPasswordHint).toContain('Sie haben');
  });

  it('translate every English text in the 10 other languages, with the same placeholders', () => {
    const en = messages.identity.en as Record<string, string>;
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
      const own = (messages.identity as Record<string, Record<string, string> | undefined>)[code] ?? {};
      expect({ code, missing: Object.keys(en).filter(key => !(key in own)) }).toEqual({ code, missing: [] });
      for (const key of Object.keys(en)) {
        // A one-word text may be the same word (Italian "Password")
        expect({ code, key, text: own[key] === en[key] && /\s/.test(en[key]) ? 'same as English' : 'translated' }).toEqual({ code, key, text: 'translated' });
        expect({ code, key, placeholders: placeholders(own[key]) }).toEqual({ code, key, placeholders: placeholders(en[key]) });
      }
    }
  });
});
