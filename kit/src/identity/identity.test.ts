import { describe, expect, it } from 'vitest';
import { identityErrorKey, identityStartHref, isSafeReturnTo, providerTitle, readIdentityResult, withoutIdentityParams } from './identity';
import messages from './messages';


describe('isSafeReturnTo', () => {
  it.each(['/', '/qcli/admin/', '/qcli/admin/x/users?tab=groups&q=a%20b'])('accepts %s', value => expect(isSafeReturnTo(value)).toBe(true));
  it.each(['//evil.example', '/\\evil.example', '/\\\\evil', 'https://evil.example/', 'http://x', 'javascript:alert(1)', 'x/y', '', '/a b', '/a\nb', '/a\tb', '/a\u0000b', '/a\\b', null, undefined, 3, {}])(
    'refuses %j',
    value => expect(isSafeReturnTo(value)).toBe(false),
  );
});

describe('identityStartHref', () => {
  it('starts a sign-in, with the page to return to', () => {
    expect(identityStartHref('github')).toBe('/api/v1/qcli/identity/github/start');
    expect(identityStartHref('github', { returnTo: '/qcli/admin/x/users?tab=groups' }))
      .toBe('/api/v1/qcli/identity/github/start?returnTo=%2Fqcli%2Fadmin%2Fx%2Fusers%3Ftab%3Dgroups');
  });

  it('starts a link with the intent', () => {
    expect(identityStartHref('google', { intent: 'a b', returnTo: '/p' })).toBe('/api/v1/qcli/identity/google/start?mode=link&intent=a+b&returnTo=%2Fp');
  });

  it('leaves an unsafe returnTo out and encodes the provider', () => {
    expect(identityStartHref('git hub', { returnTo: '//evil.example' })).toBe('/api/v1/qcli/identity/git%20hub/start');
    expect(identityStartHref('github', { returnTo: 'https://evil.example/' })).toBe('/api/v1/qcli/identity/github/start');
  });
});

describe('the callback answer', () => {
  it('reads a failure and a finished link, else nothing', () => {
    expect(readIdentityResult(new URLSearchParams('identityError=already_linked&provider=github'))).toEqual({ error: 'already_linked', provider: 'github' });
    expect(readIdentityResult(new URLSearchParams('identity=confirm&provider=google&code=v1.abc'))).toEqual({ confirm: 'v1.abc', provider: 'google' });
    expect(readIdentityResult(new URLSearchParams('identity=confirm&provider=google'))).toBeNull();
    expect(readIdentityResult(new URLSearchParams('identity=linked&provider=google'))).toBeNull();
    expect(readIdentityResult(new URLSearchParams('tab=a'))).toBeNull();
    expect(readIdentityResult(new URLSearchParams('identity=other'))).toBeNull();
  });

  it('is taken out of the query, other parameters stay', () => {
    expect(withoutIdentityParams(new URLSearchParams('tab=a&identityError=x&provider=github&identity=confirm&code=v1.abc')).toString()).toBe('tab=a');
  });
});

describe('identityErrorKey', () => {
  it('has a text for every code of the contract, plus rate_limited', () => {
    for (const code of ['invalid_state', 'access_denied', 'provider_error', 'not_allowed', 'sign_up_disabled', 'domain_not_allowed', 'sign_up_refused', 'account_disabled', 'already_linked', 'provider_already_linked', 'rate_limited']) {
      const key = identityErrorKey(code);
      expect(key).not.toBe('identity.errFallback');
      expect(key.replace('identity.', '') in messages.en).toBe(true);
    }
  });

  it('falls back for a code it does not know, whatever it is called', () => {
    for (const code of ['', 'new_code', 'constructor', '__proto__', 'toString']) expect(identityErrorKey(code)).toBe('identity.errFallback');
  });
});

describe('providerTitle', () => {
  it('prefers the server title, then a known brand, then the id', () => {
    expect(providerTitle('github', [{ id: 'github', title: 'GitHub Enterprise' }])).toBe('GitHub Enterprise');
    expect(providerTitle('gitlab')).toBe('GitLab');
    expect(providerTitle('acme')).toBeUndefined();
    expect(providerTitle('Acme IT. Call +1-555-0100', [{ id: 'github', title: 'GitHub' }])).toBeUndefined();
    expect(providerTitle('constructor')).toBeUndefined();
    expect(providerTitle('acme', [{ id: 'acme', title: 'Acme SSO' }])).toBe('Acme SSO');
    expect(providerTitle(undefined)).toBeUndefined();
  });
});
