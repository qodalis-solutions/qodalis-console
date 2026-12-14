import { pageOrSlice, type ExtensionApi } from '@qodalis/console-kit';

/** An API token (`qcli_pat_…`) as `GET /api/v1/qcli/tokens` lists it (users plugin): never the token itself. */
export interface ApiTokenView {
  id: string;
  name: string;
  userId: string;
  userName: string;
  /** Unix time in milliseconds. */
  createdAt: number;
  /** Null: never expires. */
  expiresAt: number | null;
  /** Null: never used (updated at most once a minute). */
  lastUsedAt: number | null;
  /** `host`: created by the host application, accepted only by its own API. Absent on servers before 1.0.0-beta.29. */
  audience?: 'cli' | 'host';
  /** Absent: the owner's full permissions. */
  permissions?: string[];
  /** Requests made with the token (UTC days); only when the server counts API usage (its public-api plugin). */
  usage?: ApiTokenUsage;
}

export interface ApiTokenUsage {
  today: number;
  /** The sum of `days`. */
  last30Days: number;
  /** Exactly 30 days, oldest first, the last one today (UTC). */
  days: { date: string; requests: number }[];
}

/** A permission the server, its plugins or the host application declare (`GET /api/v1/qcli/permissions`). */
export interface CliPermission {
  /** A concrete permission (`files:read`): lower case, no wildcard. */
  name: string;
  /** One line, as the server words it (not translated). */
  description: string;
  /** Heading the entry is listed under (`Files`, `Jobs`, …). */
  group: string;
  /** `cli`: the server's routes; `host`: the host application's own API (host tokens only). */
  surface: 'cli' | 'host';
}

export const API = '/api/v1/qcli/tokens';

export interface TokensQuery {
  /** 1-based. */
  page: number;
  size: number;
  /** Every user's tokens (needs `tokens:read`) instead of the signed-in user's. */
  all?: boolean;
  /** Over the token's name and its owner's. */
  q?: string;
  /** One owner, by id or name. */
  user?: string;
}

/** What the server answers for a page: its rows and how many match in all. */
export interface TokensPage {
  items: ApiTokenView[];
  total: number;
}

const has = (text: string | undefined, q: string) => (text ?? '').toLowerCase().includes(q.trim().toLowerCase());

/**
 * A page of the signed-in user's tokens, or every user's with `all`, newest first. A server that does not page yet
 * answers the whole list and ignores the filters: they are applied, and the page cut, here.
 */
export async function getApiTokens(api: ExtensionApi, { page, size, all = false, q, user }: TokensQuery): Promise<TokensPage> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (all) params.set('all', 'true');
  if (q?.trim()) params.set('q', q.trim());
  if (user) params.set('user', user);
  const answer = await api.get<unknown>(`${API}?${params}`);
  const keep = (t: ApiTokenView) =>
    (!user || t.userId === user || t.userName.toLowerCase() === user.toLowerCase()) && (!q?.trim() || has(t.name, q) || has(t.userName, q));
  const sorted = (rows: ApiTokenView[]) => rows.filter(keep).sort((a, b) => b.createdAt - a.createdAt);
  return pageOrSlice<ApiTokenView>(
    Array.isArray(answer) ? sorted(answer as ApiTokenView[]) : answer,
    page,
    size,
    a => sorted((a as { items?: ApiTokenView[] }).items ?? []),
  );
}

/** Revokes a token (own tokens, or any with `tokens:revoke`). */
export function revokeApiToken(api: ExtensionApi, id: string): Promise<void> {
  return api.del<void>(`${API}/${encodeURIComponent(id)}`);
}

export interface CreateApiTokenRequest {
  /** 1-64 characters of `[A-Za-z0-9._ -]`, unique per user (409 otherwise). */
  name: string;
  /** 1-365; omitted: the server's default (90). */
  expiresInDays?: number;
  /** Only permissions the caller has (403 otherwise); omitted: all of the caller's. */
  permissions?: string[];
}

export interface CreateApiTokenResponse {
  /** The token itself (`qcli_pat_…`): returned once, never again. */
  token: string;
  apiToken: ApiTokenView;
}

/**
 * Creates a token for the signed-in user. Needs a session: 403 when signed in with an API token, 501 when the
 * server signs users in through the host application (no bearer tokens).
 */
export function createApiToken(api: ExtensionApi, request: CreateApiTokenRequest): Promise<CreateApiTokenResponse> {
  return api.post<CreateApiTokenResponse>(API, request);
}

/**
 * The permissions the signed-in user holds, in the server's order; every catalog entry with `all` (needs
 * `users:read`). Servers before 1.0.0-beta.29 answer 404. Quiet: only descriptions depend on it, so a 401 here is
 * no reason to sign out.
 */
export function getPermissions(api: ExtensionApi, all = false): Promise<CliPermission[]> {
  return api.get<CliPermission[]>(all ? '/api/v1/qcli/permissions?all=true' : '/api/v1/qcli/permissions', { quiet: true });
}
