import { ApiError, fetchAllPages, pageOrSlice, type ExtensionApi, errorText } from '@qodalis/console-kit';

/** A user as the users plugin returns it (`/api/v1/qcli/users`). */
export interface User {
  id: string;
  name: string;
  email: string;
  /** Group names. */
  groups: string[];
  disabled: boolean;
  /** The next sign-in must set a new password (an administrator set this one). */
  mustChangePassword: boolean;
  /** Unix time in milliseconds. */
  lastLoginAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Group {
  id: string;
  /** How many users are in the group (`GET /groups` answers it; older servers do not). */
  memberCount?: number;
  name: string;
  description?: string;
  permissions: string[];
  /** `admin`, `users`: cannot be deleted. */
  builtIn: boolean;
  createdAt: number;
  updatedAt: number;
}

/** A signed-in session (`GET /api/v1/qcli/sessions`, `sessions:read`): never its token. */
export interface Session {
  id: string;
  userId: string;
  userName: string;
  createdAt: number;
  lastActivity: number;
  expiresAt: number;
  metadata: { remoteAddress?: string; userAgent?: string };
  /** The session of this Console. */
  current?: boolean;
}

/** The signed-in user's session (`GET /api/v1/qcli/sessions/current`). */
export interface CurrentSession {
  user: User;
  permissions: string[];
  /** The host application manages users: writes answer 501. */
  usersReadOnly: boolean;
  /** The host application manages groups: writes answer 501. */
  groupsReadOnly: boolean;
}

/** A permission the server, its plugins or the host declare (`GET /api/v1/qcli/permissions`). */
export interface CliPermission {
  name: string;
  description: string;
  group: string;
  surface: 'cli' | 'host';
}

const USERS = '/api/v1/qcli/users';
const GROUPS = '/api/v1/qcli/groups';
const SESSIONS = '/api/v1/qcli/sessions';
const user = (idOrName: string) => `${USERS}/${encodeURIComponent(idOrName)}`;
const group = (name: string) => `${GROUPS}/${encodeURIComponent(name)}`;

/** What a paged list answers: the rows of the page and how many rows match in all. */
export interface Paged<T> {
  items: T[];
  total: number;
}

const has = (text: string | undefined, q: string) => (text ?? '').toLowerCase().includes(q.trim().toLowerCase());

/**
 * One page of a list, whatever the server version: `{ items, total }` as it is; the old plain list (a server that does
 * not page yet ignores the filters too) is filtered with `keep` and cut to the page here.
 */
function pageOf<T>(answer: unknown, page: number, size: number, keep: (row: T) => boolean): Paged<T> {
  return pageOrSlice<T>(
    Array.isArray(answer) ? (answer as T[]).filter(keep) : answer,
    page,
    size,
    a => ((a as { items?: T[] }).items ?? []).filter(keep),
  );
}

const query = (params: Record<string, string | number | boolean | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');

/** Whether a user matches the search: name, email or a group, ignoring case (what an older server's answer is filtered with). */
export function matchesUser(user: User, q: string): boolean {
  return !q.trim() || has(user.name, q) || has(user.email, q) || user.groups.some(g => has(g, q));
}

export interface UsersQuery {
  /** 1-based. */
  page: number;
  size: number;
  q?: string;
  group?: string;
  disabled?: boolean;
}

/** A page of users (`q` over name and email, `group`, `disabled`). */
export async function getUsersPage(api: ExtensionApi, { page, size, q, group, disabled }: UsersQuery): Promise<Paged<User>> {
  const answer = await api.get<unknown>(`${USERS}?${query({ page, size, q: q?.trim(), group, disabled })}`);
  return pageOf<User>(answer, page, size, u =>
    matchesUser(u, q ?? '')
    && (!group || u.groups.some(g => g.toLowerCase() === group.toLowerCase()))
    && (disabled === undefined || !!u.disabled === disabled));
}

/** Every user (the statistics and the groups' member counts need them all): pages of 100. */
export const getAllUsers = (api: ExtensionApi) => fetchAllPages(({ page, size }) => getUsersPage(api, { page, size }));

export interface UserInput {
  name?: string;
  email?: string;
  groups?: string[];
  disabled?: boolean;
  /** On create only; omitted: the user has no password until one is set. */
  password?: string;
}

export const createUser = (api: ExtensionApi, input: UserInput) => api.post<User>(USERS, input);
export const updateUser = (api: ExtensionApi, id: string, input: UserInput) => api.put<User>(user(id), input);
export const deleteUser = (api: ExtensionApi, id: string) => api.del<void>(user(id));

/**
 * Sets a user's password (`users:update`); `temporary` (the server's default for someone else) makes them choose
 * their own at the next sign-in. Their sessions end.
 */
export const setPassword = (api: ExtensionApi, id: string, password: string, temporary: boolean) =>
  api.put<void>(`${user(id)}/password`, { password, temporary });

/** Changes the signed-in user's own password; the other sessions end, this one stays. */
export const changeOwnPassword = (api: ExtensionApi, id: string, currentPassword: string, password: string) =>
  api.put<void>(`${user(id)}/password`, { currentPassword, password });

/** The permissions a user holds through their groups. */
export const getUserPermissions = (api: ExtensionApi, id: string) =>
  api.get<{ userId: string; groups: string[]; permissions: string[] }>(`${user(id)}/permissions`);

/** A page of groups (`q` over name and description). */
export async function getGroupsPage(api: ExtensionApi, { page, size, q }: { page: number; size: number; q?: string }): Promise<Paged<Group>> {
  const answer = await api.get<unknown>(`${GROUPS}?${query({ page, size, q: q?.trim() })}`);
  return pageOf<Group>(answer, page, size, g => !q?.trim() || has(g.name, q) || has(g.description, q));
}

/** Every group (the user dialog's checklist, the group filter, the statistics): pages of 100. */
export const getAllGroups = (api: ExtensionApi) => fetchAllPages(({ page, size }) => getGroupsPage(api, { page, size }));

export interface GroupInput {
  name?: string;
  description?: string;
  permissions?: string[];
}

export const createGroup = (api: ExtensionApi, input: GroupInput) => api.post<Group>(GROUPS, input);
export const updateGroup = (api: ExtensionApi, name: string, input: GroupInput) => api.put<Group>(group(name), input);
export const deleteGroup = (api: ExtensionApi, name: string) => api.del<void>(group(name));

export interface SessionsQuery {
  page: number;
  size: number;
  /** A user, by id or name. */
  user?: string;
  /** Over the user's name, the address and the client. */
  q?: string;
}

/** A page of signed-in sessions, newest first. */
export async function getSessionsPage(api: ExtensionApi, { page, size, user, q }: SessionsQuery): Promise<Paged<Session>> {
  const answer = await api.get<unknown>(`${SESSIONS}?${query({ page, size, user, q: q?.trim() })}`);
  return pageOf<Session>(answer, page, size, s =>
    (!user || s.userId === user || s.userName.toLowerCase() === user.toLowerCase())
    && (!q?.trim() || has(s.userName, q) || has(s.metadata?.remoteAddress, q) || has(s.metadata?.userAgent, q)));
}

/** Every session (the statistics count the unexpired ones): pages of 100. */
export const getAllSessions = (api: ExtensionApi) => fetchAllPages(({ page, size }) => getSessionsPage(api, { page, size }));
export const revokeSession = (api: ExtensionApi, id: string) => api.del<void>(`${SESSIONS}/${encodeURIComponent(id)}`);

/** Quiet: a page that cannot read it shows less, the user stays signed in. */
export const getCurrentSession = (api: ExtensionApi) => api.get<CurrentSession>(`${SESSIONS}/current`, { quiet: true });

/** The server's permissions; every catalog entry with `all` (`users:read`). Servers before 1.0.0-beta.29: 404. */
export const getPermissionCatalog = (api: ExtensionApi, all = false) =>
  api.get<CliPermission[]>(all ? '/api/v1/qcli/permissions?all=true' : '/api/v1/qcli/permissions', { quiet: true });

/** `password`: the Console's own sign-in; `external`: the host application signs users in (no passwords here). */
export const getAuthMode = (api: ExtensionApi) =>
  api.get<{ mode: 'password' | 'external' }>('/api/v1/qcli/auth/mode', { quiet: true });

/** The server's reason (`{ "error": "…" }`), else the message as it came. */
export function errorMessage(err: unknown): string {
  // The JSON `{ error }`, an HTML error page reduced to its text, else the message as it came
  return errorText(err);
}

/** 501: the host application manages it (read-only users or groups, external sign-in). */
export const isManagedByHost = (err: unknown) => err instanceof ApiError && err.status === 501;

/** The counts of the users page, from `GET /users/stats`. */
export interface ServerUserStats {
  users: number;
  disabled: number;
  activeLast7Days: number;
  neverSignedIn: number;
  newLast30Days: number;
  mustChangePassword: number;
  groups: number;
  customGroups: number;
  /** Live sessions; absent without `sessions:read`. */
  sessions?: number;
  usersWithSessions?: number;
}

/** The users page's figures in one request; null when the server has no `/users/stats` (older servers: count the rows instead). */
export async function getUsersStats(api: ExtensionApi): Promise<ServerUserStats | null> {
  try {
    const s = await api.get<ServerUserStats>(`${USERS}/stats`);
    return s && typeof s.users === 'number' ? s : null;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}
