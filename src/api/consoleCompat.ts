import { apiFetch, ApiError, type ApiFetchOptions } from './client';

/**
 * Compatibility with servers from before the rename to Qodalis Console (and with newer ones): the names the servers
 * used for the dashboard's routes, permission, events, config provider, plugin kind and official packages, and the
 * Console's names for them. The Console uses the new names and accepts both.
 */

/** The admin plugin's Console endpoints (`/extensions`, `/marketplace/...`). */
export const CONSOLE_API = '/api/v1/qcli/console';
/** The same endpoints on servers from before the rename (still served by newer ones). */
export const LEGACY_CONSOLE_API = '/api/v1/qcli/dashboard';

/**
 * Whether this server serves the Console's endpoints only at their old paths: null until a request tells, then
 * remembered for the session (a page load).
 */
let legacyRoutes: boolean | null = null;

/** Forgets what the server answered (tests; another server). */
export function resetConsoleRoutes(): void {
  legacyRoutes = null;
}

/** Whether the server answered at the old paths only (null: not known yet). */
export function usesLegacyConsoleRoutes(): boolean | null {
  return legacyRoutes;
}

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * `apiFetch` of a Console endpoint (`path` below the base, e.g. `/marketplace/installed`): the new path, and on a 404
 * the old one, once; the path that answered is used for the rest of the session. A 404 from both is a 404 (a plugin
 * that does not exist, or a server without the endpoint).
 */
export async function consoleFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  if (legacyRoutes === true) return apiFetch<T>(`${LEGACY_CONSOLE_API}${path}`, options);
  try {
    const result = await apiFetch<T>(`${CONSOLE_API}${path}`, options);
    legacyRoutes = false;
    return result;
  } catch (err) {
    // Only an answer tells which paths the server has (a 401 or 403 may come before its routing); once the new paths
    // answered, a 404 is the answer
    if (legacyRoutes === false || !isNotFound(err)) throw err;
  }
  const result = await apiFetch<T>(`${LEGACY_CONSOLE_API}${path}`, options);
  legacyRoutes = true;
  return result;
}

/** The permission installing, updating and removing Console plugins needs. */
export const CONSOLE_INSTALL_PERMISSION = 'console:install';
/** Its name on servers from before the rename; holding either is enough. */
export const LEGACY_CONSOLE_INSTALL_PERMISSION = 'dashboard:install';

/** Whether `has` (a wildcard-aware check) grants installing Console plugins under either name. */
export function canInstallConsolePlugins(has: (permission: string) => boolean): boolean {
  return has(CONSOLE_INSTALL_PERMISSION) || has(LEGACY_CONSOLE_INSTALL_PERMISSION);
}

/** The server event sent when a Console plugin is installed, updated or removed. */
export const EXTENSIONS_CHANGED_EVENT = 'console:extensions-changed';
/** Its name on servers from before the rename; newer servers send both (handled once). */
export const LEGACY_EXTENSIONS_CHANGED_EVENT = 'dashboard:extensions-changed';

/** A server event as the events socket delivers it. */
type ServerEvent = Record<string, unknown> & { type?: unknown };
type Subscribe = (type: string, listener: (event: ServerEvent) => void) => () => void;

/** How long after one name of the event the other is taken as its pair (newer servers send both at once). */
export const EXTENSIONS_CHANGED_PAIR_MS = 1000;

/**
 * Calls `listener` on `console:extensions-changed` and `dashboard:extensions-changed`; a server sending both for one
 * change calls it once (the second name within {@link EXTENSIONS_CHANGED_PAIR_MS} of the first is its pair, while
 * the same name again is another change). Returns the unsubscribe.
 */
export function subscribeExtensionsChanged(subscribe: Subscribe, listener: (event: ServerEvent) => void): () => void {
  let last: { type: string; at: number } | null = null;
  const handle = (type: string) => (event: ServerEvent) => {
    const now = Date.now();
    if (last && last.type !== type && now - last.at < EXTENSIONS_CHANGED_PAIR_MS) {
      last = null;
      return;
    }
    last = { type, at: now };
    listener(event);
  };
  const offs = [
    subscribe(EXTENSIONS_CHANGED_EVENT, handle(EXTENSIONS_CHANGED_EVENT)),
    subscribe(LEGACY_EXTENSIONS_CHANGED_EVENT, handle(LEGACY_EXTENSIONS_CHANGED_EVENT)),
  ];
  return () => offs.forEach(off => off());
}

/** The config provider holding one section per installed Console plugin (section id = the plugin's page id). */
export const CONSOLE_PLUGINS_PROVIDER = 'console-plugins';
/** Its id on servers from before the rename. */
export const LEGACY_CONSOLE_PLUGINS_PROVIDER = 'dashboard-plugins';

/** Whether a config provider id is the Console plugins' provider, under either id. */
export const isConsolePluginsProvider = (id: unknown): boolean =>
  id === CONSOLE_PLUGINS_PROVIDER || id === LEGACY_CONSOLE_PLUGINS_PROVIDER;

/** Whether a plugin kind (marketplace, updates) is a Console plugin: `console`, or `dashboard` as servers send it. */
export const isConsoleKind = (kind: unknown): boolean => kind === 'console' || kind === 'dashboard';

/** The official Console module packages, new and old names (`@qodalis/console-module-jobs`, `@qodalis/cli-dashboard-module-jobs`). */
const OFFICIAL_MODULE = /^@qodalis\/(?:console-module|cli-dashboard-module)-([a-z0-9][a-z0-9-]*)$/;

/** The module id of an official Console module package under either name (`jobs`); null for any other package. */
export function officialModuleId(name: string): string | null {
  return OFFICIAL_MODULE.exec(name.trim().toLowerCase())?.[1] ?? null;
}
