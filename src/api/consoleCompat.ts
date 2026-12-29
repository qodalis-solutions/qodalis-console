import { apiFetch, type ApiFetchOptions } from './client';

/**
 * The names the servers use for the Console's routes, permission, events, config provider, plugin kind and official
 * packages. (The old `dashboard` names were dropped with the rename to `qd`: a server only answers at these.)
 */

/** The admin plugin's Console endpoints (`/extensions`, `/marketplace/...`). */
export const CONSOLE_API = '/api/v1/qd/console';

/** `apiFetch` of a Console endpoint (`path` below the base, e.g. `/marketplace/installed`). */
export function consoleFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  return apiFetch<T>(`${CONSOLE_API}${path}`, options);
}

/** The permission installing, updating and removing Console plugins needs. */
export const CONSOLE_INSTALL_PERMISSION = 'console:install';

/** Whether `has` (a wildcard-aware check) grants installing Console plugins. */
export function canInstallConsolePlugins(has: (permission: string) => boolean): boolean {
  return has(CONSOLE_INSTALL_PERMISSION);
}

/** The server event sent when a Console plugin is installed, updated or removed. */
export const EXTENSIONS_CHANGED_EVENT = 'console:extensions-changed';

/** A server event as the events socket delivers it. */
type ServerEvent = Record<string, unknown> & { type?: unknown };
type Subscribe = (type: string, listener: (event: ServerEvent) => void) => () => void;

/** Calls `listener` on `console:extensions-changed`. Returns the unsubscribe. */
export function subscribeExtensionsChanged(subscribe: Subscribe, listener: (event: ServerEvent) => void): () => void {
  return subscribe(EXTENSIONS_CHANGED_EVENT, listener);
}

/** The config provider holding one section per installed Console plugin (section id = the plugin's page id). */
export const CONSOLE_PLUGINS_PROVIDER = 'console-plugins';

/** Whether a config provider id is the Console plugins' provider. */
export const isConsolePluginsProvider = (id: unknown): boolean => id === CONSOLE_PLUGINS_PROVIDER;

/** Whether a plugin kind (marketplace, updates) is a Console plugin: `console`, or `dashboard`, the Plugin store's wire value. */
export const isConsoleKind = (kind: unknown): boolean => kind === 'console' || kind === 'dashboard';

/** The official Console module packages (`@qodalis/console-module-jobs`). */
const OFFICIAL_MODULE = /^@qodalis\/console-module-([a-z0-9][a-z0-9-]*)$/;

/** The module id of an official Console module package (`jobs`); null for any other package. */
export function officialModuleId(name: string): string | null {
  return OFFICIAL_MODULE.exec(name.trim().toLowerCase())?.[1] ?? null;
}
