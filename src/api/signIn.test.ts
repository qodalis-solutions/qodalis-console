// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptPendingHandoff, acceptPendingHandoffFrom, consumeFragmentToken, dropPendingHandoff, fetchAuthMode, getPendingHandoff, isSafeSignInUrl,
  clearSigningIn, guardRestoredPages, markSigningIn, newHandoffNonce, onFragmentToken, PASSWORD_MODE, signInHref, signInLabel, SIGNING_IN_MARKER,
  SIGNING_IN_MAX_AGE_MS, withHandoff,
} from './signIn';
import { apiFetch, getToken, LOGIN_URL, navigation, setToken } from './client';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function referrer(value: string): void {
  Object.defineProperty(document, 'referrer', { value, configurable: true });
}

beforeEach(() => {
  sessionStorage.clear();
  referrer('');
  dropPendingHandoff();
  localStorage.clear();
  window.history.replaceState(null, '', '/qcli/admin/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The Console's click on "sign in": stores a nonce and returns the URL the sign-in comes back to with `fragment`. */
function signedInUrl(fragment: string, { nonce = newHandoffNonce(), stored = nonce, extra = '' } = {}): string {
  markSigningIn(stored);
  return `/qcli/admin/?tab=1&handoff=${nonce}${extra}${fragment}`;
}

describe('the nonce', () => {
  it('is 128 random bits of hex, different every time', () => {
    const a = newHandoffNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newHandoffNonce()).not.toBe(a);
  });

  it('is added to the Console URL the sign-in returns to (relative or absolute), keeping the rest', () => {
    expect(withHandoff('/qcli/admin/x/users?tab=groups#a', 'n1')).toBe('/qcli/admin/x/users?tab=groups&handoff=n1#a');
    expect(withHandoff('/qcli/admin/', 'n1')).toBe('/qcli/admin/?handoff=n1');
    expect(withHandoff('https://c.example/qcli/admin/?x=1', 'n1')).toBe('https://c.example/qcli/admin/?x=1&handoff=n1');
    expect(withHandoff('/qcli/admin/?handoff=old', 'n2')).toBe('/qcli/admin/?handoff=n2');
  });
});

describe('consumeFragmentToken (host handoff)', () => {
  it('stores the token and removes it (and handoff) from the URL', () => {
    window.history.replaceState(null, '', signedInUrl('#token=host.jwt.value'));
    const replace = vi.spyOn(window.history, 'replaceState');

    expect(consumeFragmentToken()).toBe(true);

    expect(localStorage.getItem('qcli_admin_token')).toBe('host.jwt.value');
    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/qcli/admin/?tab=1');
    expect(window.location.href).not.toContain('host.jwt.value');
    // Replaced, not pushed: the token is not left in history either
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('decodes an encoded token and keeps other fragment parameters', () => {
    window.history.replaceState(null, '', signedInUrl('#token=a%2Bb%3Dc&view=jobs'));
    expect(consumeFragmentToken()).toBe(true);
    expect(getToken()).toBe('a+b=c');
    expect(window.location.hash).toBe('#view=jobs');
  });

  it('replaces a stored token', () => {
    setToken('old');
    window.history.replaceState(null, '', signedInUrl('#token=new'));
    consumeFragmentToken();
    expect(getToken()).toBe('new');
  });

  it('does nothing without a token in the fragment (and forgets the nonce on a load)', () => {
    setToken('kept');
    window.history.replaceState(null, '', signedInUrl('#section'));
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBe('kept');
    expect(window.location.hash).toBe('#section');
    expect(window.location.search).toBe('?tab=1');
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('drops an empty token parameter without storing it', () => {
    window.history.replaceState(null, '', signedInUrl('#token='));
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()).toBeNull();
    expect(window.location.hash).toBe('');
  });
});

describe('a token in a link nobody asked for (login CSRF)', () => {
  const crafted = (hash = '#token=attacker.jwt&view=jobs', query = '?tab=1') => window.history.replaceState(null, '', `/qcli/admin/${query}${hash}`);
  const cleaned = () => {
    expect(window.location.hash).toBe('#view=jobs');
    expect(window.location.href).not.toContain('attacker.jwt');
    expect(window.location.search).not.toContain('handoff');
  };

  it('the same nonce in the returning URL makes it silent, once', () => {
    window.history.replaceState(null, '', signedInUrl('#token=attacker.jwt&view=jobs'));
    expect(consumeFragmentToken()).toBe(true);
    expect(getToken()).toBe('attacker.jwt');
    expect(getPendingHandoff()).toBeNull();
    cleaned();
    // Single use: the same URL again is not expected
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
    window.history.replaceState(null, '', '/qcli/admin/?handoff=' + 'a'.repeat(32) + '#token=second.jwt&view=jobs');
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBe('attacker.jwt');
    expect(getPendingHandoff()?.token).toBe('second.jwt');
  });

  it('a stored nonce does not make a link without it silent (an attacker page in the same tab)', () => {
    markSigningIn(newHandoffNonce());
    crafted();
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()?.token).toBe('attacker.jwt');
    cleaned();
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('another nonce (a guess or an old one) does not count', () => {
    window.history.replaceState(null, '', signedInUrl('#token=attacker.jwt&view=jobs', { nonce: 'b'.repeat(32), stored: 'a'.repeat(32) }));
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()?.token).toBe('attacker.jwt');
    cleaned();
  });

  it('the nonce in the address without one stored does not count', () => {
    crafted('#token=attacker.jwt&view=jobs', '?handoff=' + 'a'.repeat(32));
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    cleaned();
  });

  it('an expired nonce does not count, and is cleared', () => {
    const nonce = newHandoffNonce();
    sessionStorage.setItem(SIGNING_IN_MARKER, JSON.stringify({ nonce, at: Date.now() - SIGNING_IN_MAX_AGE_MS - 1000 }));
    window.history.replaceState(null, '', `/qcli/admin/?handoff=${nonce}#token=attacker.jwt&view=jobs`);
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()?.token).toBe('attacker.jwt');
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('a garbled or future stored value does not count', () => {
    const nonce = newHandoffNonce();
    for (const value of ['soon', JSON.stringify({ nonce, at: Date.now() + 60_000 }), JSON.stringify({ nonce: 'short', at: Date.now() })]) {
      sessionStorage.setItem(SIGNING_IN_MARKER, value);
      window.history.replaceState(null, '', `/qcli/admin/?handoff=${nonce}#token=attacker.jwt`);
      expect(consumeFragmentToken()).toBe(false);
      expect(getToken()).toBeNull();
      dropPendingHandoff();
    }
  });

  it('a failed sign-in (identityError) never makes a token silent, and forgets the nonce', () => {
    window.history.replaceState(null, '', signedInUrl('#token=attacker.jwt&view=jobs', { extra: '&identityError=access_denied' }));
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('a load that arrives without a token forgets the nonce', () => {
    markSigningIn(newHandoffNonce());
    window.history.replaceState(null, '', '/qcli/admin/login');
    consumeFragmentToken();
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('a page restored from the back/forward cache forgets the nonce; a normal pageshow does not', () => {
    guardRestoredPages();
    markSigningIn(newHandoffNonce());
    window.history.replaceState(null, '', '/qcli/admin/login');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).not.toBeNull();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('clearSigningIn forgets it', () => {
    markSigningIn(newHandoffNonce());
    clearSigningIn();
    expect(sessionStorage.getItem(SIGNING_IN_MARKER)).toBeNull();
  });

  it('a referrer of the Console\'s own origin is silent on a full page load', () => {
    referrer(`${window.location.origin}/some/page?x=1`);
    crafted();
    expect(consumeFragmentToken()).toBe(true);
    expect(getToken()).toBe('attacker.jwt');
    cleaned();
  });

  it('a referrer of another origin waits for confirmation: nothing stored, the address cleaned', () => {
    referrer('https://evil.example/login-me-in');
    crafted();
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()).toMatchObject({ token: 'attacker.jwt', referrer: 'https://evil.example/login-me-in' });
    cleaned();
  });

  it('no referrer waits for confirmation; Continue stores it, Cancel forgets it; each waiting token has its own id', () => {
    crafted();
    expect(consumeFragmentToken()).toBe(false);
    expect(getToken()).toBeNull();
    const first = getPendingHandoff()!;
    expect(first.token).toBe('attacker.jwt');
    acceptPendingHandoff();
    expect(getToken()).toBe('attacker.jwt');
    expect(getPendingHandoff()).toBeNull();

    localStorage.clear();
    crafted();
    consumeFragmentToken();
    expect(getPendingHandoff()!.id).not.toBe(first.id);
    dropPendingHandoff();
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()).toBeNull();
  });

  it('a referrer of the host\'s sign-in origin (external mode) is accepted once the mode is known', () => {
    referrer('https://app.example.com/some/page');
    crafted();
    expect(consumeFragmentToken()).toBe(false);
    expect(getPendingHandoff()).not.toBeNull();

    expect(acceptPendingHandoffFrom('https://other.example.com/sign-in')).toBe(false);
    expect(acceptPendingHandoffFrom(null)).toBe(false);
    expect(getToken()).toBeNull();
    expect(acceptPendingHandoffFrom('https://app.example.com/sign-in?x=1')).toBe(true);
    expect(getToken()).toBe('attacker.jwt');
    expect(getPendingHandoff()).toBeNull();
  });

  it('no referrer is never trusted by the sign-in origin', () => {
    crafted();
    consumeFragmentToken();
    expect(acceptPendingHandoffFrom('https://app.example.com/sign-in')).toBe(false);
    expect(getToken()).toBeNull();
  });

  it('a hash change never trusts the referrer (own origin or the sign-in origin)', () => {
    referrer(`${window.location.origin}/`);
    const listener = vi.fn();
    const off = onFragmentToken(listener);
    crafted();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(listener).not.toHaveBeenCalled();
    expect(getToken()).toBeNull();
    expect(getPendingHandoff()).toMatchObject({ token: 'attacker.jwt', referrer: '' });
    expect(acceptPendingHandoffFrom(window.location.origin + '/sign-in')).toBe(false);
    off();
  });
});

describe('fetchAuthMode', () => {
  it('returns the external mode and its sign-in URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ mode: 'external', signInUrl: 'https://app.example.com/sign-in' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchAuthMode()).toEqual({ mode: 'external', signInUrl: 'https://app.example.com/sign-in' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/qcli/auth/mode');
  });

  it('returns password mode', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ mode: 'password', signInUrl: null })));
    expect(await fetchAuthMode()).toEqual(PASSWORD_MODE);
  });

  it('treats a 404 (older server) as password mode', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })));
    expect(await fetchAuthMode()).toEqual(PASSWORD_MODE);
  });

  it('treats a network error as password mode', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await fetchAuthMode()).toEqual(PASSWORD_MODE);
  });

  it('treats a non-JSON body as password mode', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })));
    expect(await fetchAuthMode()).toEqual(PASSWORD_MODE);
  });

  it('never uses an unsafe sign-in URL', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ mode: 'external', signInUrl: 'javascript:alert(1)' })));
    expect(await fetchAuthMode()).toEqual({ mode: 'external', signInUrl: null });
  });
});

describe('isSafeSignInUrl', () => {
  it.each(['https://app.example.com/sign-in', 'http://localhost:5000/login?next=%2F', '/sign-in', '/'])(
    'accepts %s',
    url => expect(isSafeSignInUrl(url)).toBe(true),
  );

  it.each(['', 'sign-in', '//evil.example.com', '/\\evil.example.com', 'javascript:alert(1)', 'ftp://x.test/a',
    'https://app.example.com/a b', '/a\n', null, 42])('rejects %s', url => expect(isSafeSignInUrl(url)).toBe(false));
});

describe('apiFetch on 401', () => {
  it('drops the token and goes to the sign-in page', async () => {
    setToken('expired');
    const toSignIn = vi.spyOn(navigation, 'toSignIn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: 'Invalid or expired token' }, 401)));

    await expect(apiFetch('/api/v1/qcli/status')).rejects.toThrow('Unauthorized');

    expect(getToken()).toBeNull();
    expect(toSignIn).toHaveBeenCalledTimes(1);
  });

  it('sends the stored token as Bearer', async () => {
    setToken('host-token');
    const fetchMock = vi.fn().mockResolvedValue(json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/api/v1/qcli/status');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer host-token');
  });

  it('leaves anonymous requests and quiet checks on the page', async () => {
    const toSignIn = vi.spyOn(navigation, 'toSignIn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ error: 'no' }, 401)));
    await expect(apiFetch('/api/v1/qcli/auth/login', { anonymous: true })).rejects.toThrow();
    await expect(apiFetch('/api/v1/qcli/auth/me', { quiet: true })).rejects.toThrow('Unauthorized');
    expect(toSignIn).not.toHaveBeenCalled();
  });

  it('targets the sign-in page under the base path', () => {
    expect(LOGIN_URL).toBe('/qcli/admin/login');
  });
});

describe('signInHref (returnTo)', () => {
  const back = 'https://dash.example.com/qcli/admin/link?code=ABCD-2345';
  const encoded = encodeURIComponent(back);

  it('replaces the {returnTo} placeholder', () => {
    expect(signInHref('https://app.example.com/login?next={returnTo}', back)).toBe(`https://app.example.com/login?next=${encoded}`);
    expect(signInHref('/sso/{returnTo}', back)).toBe(`/sso/${encoded}`);
    expect(signInHref('https://app.example.com/login?next=%7BreturnTo%7D', back)).toBe(`https://app.example.com/login?next=${encoded}`);
  });

  it('appends returnTo without a placeholder', () => {
    expect(signInHref('https://app.example.com/login', back)).toBe(`https://app.example.com/login?returnTo=${encoded}`);
    expect(signInHref('/login?tenant=a', back)).toBe(`/login?tenant=a&returnTo=${encoded}`);
    expect(signInHref('/login?', back)).toBe(`/login?returnTo=${encoded}`);
    expect(signInHref('/login#sso', back)).toBe(`/login?returnTo=${encoded}#sso`);
  });

  it('returns to the current page without its fragment by default', () => {
    window.history.replaceState(null, '', '/qcli/admin/jobs?x=1#section');
    expect(signInHref('/login')).toBe(`/login?returnTo=${encodeURIComponent(`${window.location.origin}/qcli/admin/jobs?x=1`)}`);
  });

  it('labels the link without its query', () => {
    expect(signInLabel('https://app.example.com/login?next={returnTo}')).toBe('https://app.example.com/login');
    expect(signInLabel('/sign-in')).toBe('/sign-in');
  });
});

describe('onFragmentToken (handoff into the open page)', () => {
  it('stores the token, strips it and notifies every listener', () => {
    const a = vi.fn();
    const b = vi.fn();
    const nonce = newHandoffNonce();
    markSigningIn(nonce);
    const offA = onFragmentToken(a);
    const offB = onFragmentToken(b);
    window.history.replaceState(null, '', `/qcli/admin/?handoff=${nonce}#token=fresh`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(getToken()).toBe('fresh');
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('');
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);

    offA();
    offB();
    window.history.replaceState(null, '', '/qcli/admin/#token=later');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(getToken()).toBe('fresh');
    expect(a).toHaveBeenCalledTimes(1);
  });

  it('ignores fragments without a token', () => {
    const listener = vi.fn();
    const off = onFragmentToken(listener);
    window.history.replaceState(null, '', '/qcli/admin/#section');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(listener).not.toHaveBeenCalled();
    off();
  });
});
