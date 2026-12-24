import { setToken } from './client';

/**
 * How the server signs Console users in: `password` (this Console's own form) or
 * `external` (the host application signs users in and hands its token over in the URL
 * fragment, see {@link consumeFragmentToken}).
 */
export interface AuthMode {
  mode: 'password' | 'external';
  /** The host application's sign-in page (absolute http(s) URL or root-relative path), if configured. */
  signInUrl: string | null;
}

export const AUTH_MODE_URL = '/api/v1/qcli/auth/mode';

/** Servers without `/auth/mode` (older versions) only have the password form. */
export const PASSWORD_MODE: AuthMode = { mode: 'password', signInUrl: null };

/**
 * An absolute `http(s)` URL or a root-relative path (`/sign-in`, not `//host`). Anything else
 * (e.g. `javascript:`) is never used as a link, whatever the server sends.
 */
export function isSafeSignInUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || /\s/.test(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false; // control characters
  }
  if (value.startsWith('/')) return value.length === 1 || (value[1] !== '/' && value[1] !== '\\');
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** Normalises a `/auth/mode` body (or a 501 login error body) into an {@link AuthMode}. */
export function toAuthMode(body: unknown): AuthMode {
  if (!body || typeof body !== 'object') return PASSWORD_MODE;
  const { mode, signInUrl } = body as { mode?: unknown; signInUrl?: unknown };
  if (mode !== 'external') return PASSWORD_MODE;
  return { mode: 'external', signInUrl: isSafeSignInUrl(signInUrl) ? signInUrl : null };
}

/**
 * `GET /api/v1/qcli/auth/mode` (public). A 404, any other error status, a network error or
 * an unreadable body means an older server: password sign-in.
 */
export async function fetchAuthMode(): Promise<AuthMode> {
  try {
    const res = await fetch(AUTH_MODE_URL, { headers: { Accept: 'application/json' } });
    if (!res.ok) return PASSWORD_MODE;
    return toAuthMode(await res.json());
  } catch {
    return PASSWORD_MODE;
  }
}

/** sessionStorage key of the "this Console is sending the person to sign in" nonce (`{ nonce, at }`, single use). */
export const SIGNING_IN_MARKER = 'qcli-console-signing-in';
/** The query parameter that brings the nonce back on the Console URL the sign-in returns to. */
export const HANDOFF_PARAM = 'handoff';
/** How long the nonce stays valid. */
export const SIGNING_IN_MAX_AGE_MS = 10 * 60 * 1000;

/** A fresh random nonce (128 bits, hex): put it in the return URL ({@link withHandoff}), store it on click ({@link markSigningIn}). */
export function newHandoffNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** The Console URL (root-relative path or absolute) with `?handoff=<nonce>`: where the sign-in returns to. */
export function withHandoff(url: string, nonce: string): string {
  const absolute = !url.startsWith('/');
  const parsed = new URL(url, window.location.origin);
  parsed.searchParams.set(HANDOFF_PARAM, nonce);
  return absolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Called when the person clicks to sign in (an identity provider's button, the host's sign-in link) with the nonce
 * that is in that link's return URL: the `#token=` that comes back with the same `?handoff=` is then expected and
 * accepted without asking. Single use, valid 10 minutes; any Console load that does not bring a token clears it.
 */
export function markSigningIn(nonce: string): void {
  try {
    window.sessionStorage.setItem(SIGNING_IN_MARKER, JSON.stringify({ nonce, at: Date.now() }));
  } catch {
    // storage blocked: the person is asked to confirm when they come back
  }
}

/** Forgets a nonce that was stored (an abandoned or failed sign-in). */
export function clearSigningIn(): void {
  try {
    window.sessionStorage.removeItem(SIGNING_IN_MARKER);
  } catch {
    // nothing stored
  }
}

/** Reads and clears the stored nonce when it is fresh. */
function takeSigningInNonce(): string | null {
  try {
    const raw = window.sessionStorage.getItem(SIGNING_IN_MARKER);
    window.sessionStorage.removeItem(SIGNING_IN_MARKER);
    if (!raw) return null;
    const { nonce, at } = JSON.parse(raw) as { nonce?: unknown; at?: unknown };
    const age = Date.now() - Number(at);
    return typeof nonce === 'string' && nonce.length >= 16 && Number.isFinite(age) && age >= 0 && age <= SIGNING_IN_MAX_AGE_MS ? nonce : null;
  } catch {
    return null;
  }
}

/**
 * A page restored from the back/forward cache is not a sign-in coming back: a nonce stored before the person left
 * (and came back without signing in) is forgotten. Call once at startup.
 */
export function guardRestoredPages(): void {
  window.addEventListener('pageshow', event => {
    if (event.persisted && !/(^#|&)token=/.test(window.location.hash)) clearSigningIn();
  });
}

function originOf(url: string): string | null {
  try {
    return new URL(url, window.location.href).origin;
  } catch {
    return null;
  }
}

/** A token that arrived in the address without the Console having sent the person to sign in: not stored until confirmed. */
export interface PendingHandoff {
  /** Tells one waiting token from the next (the confirmation page is keyed by it, not by the token). */
  id: number;
  token: string;
  /** `document.referrer` of a full page load that brought the token (empty on a hash change or when the browser sent none). */
  referrer: string;
}

let handoffIds = 0;

let pending: PendingHandoff | null = null;
const pendingListeners = new Set<() => void>();

function setPending(next: PendingHandoff | null): void {
  pending = next;
  pendingListeners.forEach(listener => listener());
}

/** The token waiting for the person's confirmation, if any. */
export function getPendingHandoff(): PendingHandoff | null {
  return pending;
}

/** Calls `listener` when a token starts or stops waiting for confirmation. Returns the unsubscribe. */
export function onPendingHandoff(listener: () => void): () => void {
  pendingListeners.add(listener);
  return () => void pendingListeners.delete(listener);
}

/** The person confirmed: the token is stored as the Console's session. */
export function acceptPendingHandoff(): void {
  if (!pending) return;
  const { token } = pending;
  setPending(null);
  setToken(token);
}

/** The person declined (or the token was no good): it is forgotten. */
export function dropPendingHandoff(): void {
  if (pending) setPending(null);
}

/**
 * The server-provided sign-in page's origin is a trusted source of a token (a host application that sends its users
 * to the Console from its own sign-in): accepts a waiting token whose referrer is of that origin. True when it did.
 */
export function acceptPendingHandoffFrom(signInUrl: string | null): boolean {
  if (!pending || !pending.referrer || !signInUrl) return false;
  const referrer = originOf(pending.referrer);
  const trusted = originOf(signInUrl);
  if (!referrer || !trusted || referrer !== trusted) return false;
  acceptPendingHandoff();
  return true;
}

/**
 * Host handoff: a link `/qcli/admin/#token=<bearer token>` (the host application opens it, or this Console's own
 * sign-in comes back with it). A fragment never reaches servers or their logs, and it is always removed from the
 * address bar (and history) so it can't be copied or bookmarked; other fragment parameters are kept. `?handoff=` is
 * always removed too.
 *
 * Anyone can craft such a link with their own session token (login CSRF), so the token is stored silently only when
 * it was expected:
 * - the URL carries the same `?handoff=<nonce>` as the nonce this Console stored when the person clicked to sign in
 *   ({@link markSigningIn}; single use, 10 minutes, cleared by any load that brings no token and by a failed sign-in); or
 * - on a full page load only (`load`), the page that linked here is the Console's own origin.
 * Otherwise it waits in memory ({@link getPendingHandoff}) for the person's confirmation, or, for a full page load,
 * for {@link acceptPendingHandoffFrom} (a referrer of the host's sign-in origin). A hash change never trusts the
 * referrer. Returns true when a token was stored.
 */
export function consumeFragmentToken(load = true): boolean {
  const { pathname, hash } = window.location;
  const query = new URLSearchParams(window.location.search);
  const claimed = query.get(HANDOFF_PARAM);
  const failed = query.has('identityError');

  const params = new URLSearchParams(hash.length >= 2 ? hash.slice(1) : '');
  const hasToken = params.has('token');
  if (!hasToken) {
    // A load without a token is not a sign-in coming back; a hash change (another fragment) says nothing
    if (load) clearSigningIn();
    if (claimed !== null) replaceUrl(pathname, withoutParam(query, HANDOFF_PARAM), hash);
    return false;
  }

  const token = params.get('token');
  params.delete('token');
  const rest = params.toString();
  replaceUrl(pathname, withoutParam(query, HANDOFF_PARAM), rest ? `#${rest}` : '');

  const nonce = takeSigningInNonce();
  if (!token) return false;

  const referrer = load ? document.referrer : '';
  const expected = !failed && claimed !== null && nonce !== null && claimed === nonce;
  if (expected || (referrer !== '' && originOf(referrer) === window.location.origin)) {
    setToken(token);
    return true;
  }
  setPending({ id: ++handoffIds, token, referrer });
  return false;
}

function withoutParam(query: URLSearchParams, name: string): string {
  const copy = new URLSearchParams(query);
  copy.delete(name);
  const text = copy.toString();
  return text ? `?${text}` : '';
}

function replaceUrl(pathname: string, search: string, hash: string): void {
  window.history.replaceState(window.history.state, '', `${pathname}${search}${hash}`);
}

/** The page the user is on, without its fragment: where the host's sign-in sends the user back. */
export function currentConsoleUrl(): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}`;
}

const RETURN_TO_PLACEHOLDER = /\{returnTo\}|%7BreturnTo%7D/gi;

/**
 * The host's sign-in link for this page: `{returnTo}` in the server's `signInUrl` becomes the URL-encoded current
 * Console URL, or `returnTo=<encoded>` is added to its query when it has no placeholder. The host signs the user in
 * and returns to that URL with `#token=<session token>` (see {@link consumeFragmentToken}).
 */
export function signInHref(signInUrl: string, returnTo: string = currentConsoleUrl()): string {
  const encoded = encodeURIComponent(returnTo);
  const replaced = signInUrl.replace(RETURN_TO_PLACEHOLDER, encoded);
  if (replaced !== signInUrl) return replaced;
  const hashAt = signInUrl.indexOf('#');
  const base = hashAt === -1 ? signInUrl : signInUrl.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : signInUrl.slice(hashAt);
  const sep = !base.includes('?') ? '?' : base.endsWith('?') || base.endsWith('&') ? '' : '&';
  return `${base}${sep}returnTo=${encoded}${fragment}`;
}

const fragmentListeners = new Set<() => void>();

function onHashChange(): void {
  if (consumeFragmentToken(false)) fragmentListeners.forEach(listener => listener());
}

/**
 * Calls `listener` when a `#token=` handoff arrives while the page is open (the host changed only the fragment, so
 * the page did not reload); the token is already stored and removed from the URL then. Returns the unsubscribe.
 */
export function onFragmentToken(listener: () => void): () => void {
  if (fragmentListeners.size === 0) window.addEventListener('hashchange', onHashChange);
  fragmentListeners.add(listener);
  return () => {
    fragmentListeners.delete(listener);
    if (fragmentListeners.size === 0) window.removeEventListener('hashchange', onHashChange);
  };
}

/** The sign-in URL as shown to the user: without its query and fragment (where `{returnTo}` goes). */
export function signInLabel(signInUrl: string): string {
  return signInUrl.split(/[?#]/)[0] || signInUrl;
}
