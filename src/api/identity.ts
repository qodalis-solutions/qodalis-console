import { IDENTITY_API, isSafeReturnTo, type IdentityProviders } from '@qodalis/console-kit';

export const PROVIDERS_URL = `${IDENTITY_API}/providers`;

/** No sign-in providers: what a server without the Identity plugin (or one that fails) amounts to. */
export const NO_PROVIDERS: IdentityProviders = { providers: [], signUp: false, password: true };

/**
 * `GET /api/v1/qcli/identity/providers` (public). A 404 (older server, no Identity plugin), any other status, a
 * network error or an unreadable body is "no providers": the sign-in page stays as it was.
 */
export async function fetchIdentityProviders(): Promise<IdentityProviders> {
  try {
    const res = await fetch(PROVIDERS_URL, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) return NO_PROVIDERS;
    const body = (await res.json()) as Partial<IdentityProviders> | null;
    const providers = Array.isArray(body?.providers)
      ? body.providers.filter(p => !!p && typeof p.id === 'string' && p.id !== '' && typeof p.title === 'string')
      : [];
    return { providers, signUp: body?.signUp === true, password: body?.password !== false };
  } catch {
    return NO_PROVIDERS;
  }
}

/**
 * The Console page the person wanted, as the root-relative path the server takes (`/qcli/admin/x/users?tab=groups`):
 * the router's path behind the Console's base. Anything that is not a root-relative path of this origin is left out
 * (the server then returns to the Console's root).
 */
export function consoleReturnTo(from: unknown, base: string = import.meta.env.BASE_URL): string | undefined {
  if (typeof from !== 'string' || !isSafeReturnTo(from)) return undefined;
  // The sign-in page itself is never where a person wants to land
  if (from === '/login' || from.startsWith('/login?')) return undefined;
  const candidate = `${base.replace(/\/+$/, '')}${from}`;
  return isSafeReturnTo(candidate) ? candidate : undefined;
}

/**
 * Where a password sign-in goes: the page that was asked for (`state.from` of the redirect to the sign-in page) when it
 * is a safe root-relative path and not the sign-in page itself, else the Console's root.
 */
export function wantedPage(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  if (!isSafeReturnTo(from) || from === '/login' || from.startsWith('/login?') || from.startsWith('/login/')) return '/';
  return from;
}
