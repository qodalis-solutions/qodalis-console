/** `GET /providers` entry: a sign-in provider the server offers. */
export interface IdentityProvider {
  id: string;
  /** What people read: "GitHub". */
  title: string;
  /** The mark: `github`, `google`, `microsoft`, `gitlab`, `apple`; anything else shows a key. */
  icon?: string;
}

/** `GET /api/v1/qcli/identity/providers` (public). */
export interface IdentityProviders {
  providers: IdentityProvider[];
  /** A new person gets an account on first sign-in. */
  signUp: boolean;
  /** The users plugin's password form works on this server. */
  password: boolean;
}

/** One linked account of a user (`GET /links`, `GET /users/{id}/links`). */
export interface IdentityLink {
  provider: string;
  title?: string;
  icon?: string;
  login?: string;
  email?: string;
  createdAt?: number;
  lastUsedAt?: number;
}

/** `GET /api/v1/qcli/identity/links` (signed in). */
export interface IdentityLinks {
  links: IdentityLink[];
  providers: IdentityProvider[];
  hasPassword: boolean;
}

export const IDENTITY_API = '/api/v1/qcli/identity';

/**
 * A root-relative path of this origin (`/qcli/admin/x/users?tab=groups`): never `//host`, `/\host`, an absolute URL
 * or anything with control characters or spaces. The server checks it again; this keeps the Console from sending
 * anything else.
 */
export function isSafeReturnTo(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('/')) return false;
  if (value.length > 1 && (value[1] === '/' || value[1] === '\\')) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || value[i] === '\\') return false;
  }
  return true;
}

/**
 * Where the browser goes to sign in with (or, with `intent`, to link) a provider: the server redirects to the
 * provider and back. `returnTo` is dropped when it is not a safe root-relative path (the server then uses the Console).
 */
export function identityStartHref(provider: string, options: { returnTo?: string; intent?: string } = {}): string {
  const params = new URLSearchParams();
  if (options.intent) {
    params.set('mode', 'link');
    params.set('intent', options.intent);
  }
  if (options.returnTo !== undefined && isSafeReturnTo(options.returnTo)) params.set('returnTo', options.returnTo);
  const query = params.toString();
  return `${IDENTITY_API}/${encodeURIComponent(provider)}/start${query ? `?${query}` : ''}`;
}

/** The query parameters the server adds when it sends a person back (callback). */
export const IDENTITY_PARAMS = ['identityError', 'provider', 'identity', 'code'] as const;

/**
 * What the callback told: a failure (`error`), or a link waiting for the Console's confirmation (`confirm`: the sealed
 * code to post to `/links/confirm`), for `provider`.
 */
export interface IdentityResult {
  error?: string;
  confirm?: string;
  provider?: string;
}

/** Reads the callback's answer from a query; `null` when it has none. */
export function readIdentityResult(params: URLSearchParams): IdentityResult | null {
  const error = params.get('identityError');
  const code = params.get('identity') === 'confirm' ? params.get('code') : null;
  if (!error && !code) return null;
  const provider = params.get('provider') ?? undefined;
  return error ? { error, provider } : { confirm: code ?? undefined, provider };
}

/** The query without the callback's parameters (other parameters stay). */
export function withoutIdentityParams(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  IDENTITY_PARAMS.forEach(name => next.delete(name));
  return next;
}

const ERROR_KEYS = {
  invalid_state: 'identity.errInvalidState',
  access_denied: 'identity.errAccessDenied',
  provider_error: 'identity.errProviderError',
  not_allowed: 'identity.errNotAllowed',
  sign_up_disabled: 'identity.errSignUpDisabled',
  domain_not_allowed: 'identity.errDomainNotAllowed',
  sign_up_refused: 'identity.errSignUpRefused',
  account_disabled: 'identity.errAccountDisabled',
  already_linked: 'identity.errAlreadyLinked',
  provider_already_linked: 'identity.errProviderAlreadyLinked',
  rate_limited: 'identity.errRateLimited',
} as const;

/** The message key of an `identityError` code; any code this Console does not know gets the general text. */
export function identityErrorKey(code: string): (typeof ERROR_KEYS)[keyof typeof ERROR_KEYS] | 'identity.errFallback' {
  return Object.prototype.hasOwnProperty.call(ERROR_KEYS, code) ? ERROR_KEYS[code as keyof typeof ERROR_KEYS] : 'identity.errFallback';
}

const KNOWN_TITLES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', google: 'Google', microsoft: 'Microsoft', apple: 'Apple' };

/**
 * A provider's name for a sentence: the server's title for an id in its list, else a known brand's spelling; `undefined`
 * for any other id. The id comes from the address, so it is never shown as text (a crafted link could put a sentence
 * of its own in the error); callers fall back to the neutral `identity.thisProvider`.
 */
export function providerTitle(id: string | undefined, providers: readonly IdentityProvider[] = []): string | undefined {
  if (!id) return undefined;
  const offered = providers.find(p => p.id === id)?.title;
  if (offered) return offered;
  const key = id.toLowerCase();
  return Object.prototype.hasOwnProperty.call(KNOWN_TITLES, key) ? KNOWN_TITLES[key] : undefined;
}
