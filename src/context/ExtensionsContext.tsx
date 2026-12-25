import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cliHasPermission } from '@qodalis/cli-core';
import type { ConsoleExtensionInfo } from '@qodalis/console-kit';
import { getCurrentSession, getConsoleExtensions, type ExtensionUser } from '../api/extensions';
import { useAuth } from './AuthContext';
import { flatSubscribe, useOptionalWebSocket } from './WebSocketContext';
import { subscribeExtensionsChanged } from '../api/consoleCompat';

interface ExtensionsState {
  /** The extensions the signed-in user may open (their `permission`, when set, is held). */
  extensions: ConsoleExtensionInfo[];
  loading: boolean;
  /** The signed-in user; on servers without sessions, the Console account's name. */
  user: ExtensionUser;
  /**
   * The signed-in user's permissions; `['*']` on servers without sessions (one admin account), none when the session
   * could not be read (fail closed: no plugin pages rather than pages whose requests all fail).
   */
  permissions: string[];
  /** Wildcard-aware (`users:*`, `*`), as the server matches them. */
  hasPermission: (permission: string) => boolean;
  /** Loads the extensions again without the loading state (a plugin was installed, updated or removed). */
  reload: () => void;
}

const EMPTY: ExtensionsState = {
  extensions: [],
  loading: false,
  user: { id: '', name: '' },
  permissions: [],
  hasPermission: () => false,
  reload: () => {},
};

const ExtensionsContext = createContext<ExtensionsState | null>(null);

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * The reloaded list with the previous object kept for every entry whose content is unchanged, so only changed entries
 * get a new identity (an open plugin page or Overview card whose extension did not change does not remount). The
 * previous array itself when nothing changed.
 */
export function mergeExtensions(prev: ConsoleExtensionInfo[], next: ConsoleExtensionInfo[]): ConsoleExtensionInfo[] {
  const byId = new Map(prev.map(e => [e.id, e]));
  const merged = next.map(e => { const old = byId.get(e.id); return old && sameValue(old, e) ? old : e; });
  return merged.length === prev.length && merged.every((e, i) => e === prev[i]) ? prev : merged;
}

/** The extensions a user may open, in the server's order. */
export function visibleExtensions(extensions: readonly ConsoleExtensionInfo[], permissions: readonly string[]): ConsoleExtensionInfo[] {
  return extensions.filter(e => !e.permission || cliHasPermission(permissions, e.permission));
}

/**
 * Loads the server's Console extensions and the user's session once per sign-in, and the extensions again on
 * `dashboard:extensions-changed` (a marketplace plugin installed, updated or removed): its page appears in or leaves
 * the navigation without a page reload. Failing extensions leave none; a server without sessions is the admin
 * account of a server without the users plugin, which holds every permission; a session that could not be read
 * holds none. The server checks permissions again on every request: this only hides pages.
 */
export function ExtensionsProvider({ children }: { children: ReactNode }) {
  const username = useAuth().user?.username ?? '';
  const [all, setAll] = useState<ConsoleExtensionInfo[]>([]);
  // undefined: the session could not be read; null: the server has no sessions
  const [session, setSession] = useState<{ user: ExtensionUser; permissions: string[] } | null | undefined>(null);
  const [loading, setLoading] = useState(true);
  // Only the latest reload may replace the list
  const reloads = useRef(0);

  const reload = useCallback(() => {
    const request = ++reloads.current;
    getConsoleExtensions().then(
      list => { if (request === reloads.current) setAll(prev => mergeExtensions(prev, list)); },
      () => { /* the pages stay as they are until the next change */ },
    );
  }, []);

  const subscribe = useOptionalWebSocket()?.subscribe;
  useEffect(() => (subscribe ? subscribeExtensionsChanged(flatSubscribe(subscribe), reload) : undefined), [subscribe, reload]);
  // Hiding a page from the menu (config provider `console`) changes the list: the menu follows without a reload
  useEffect(
    () => subscribe?.('config:changed', event => { if (event.data.provider === 'console') reload(); }),
    [subscribe, reload],
  );

  useEffect(() => {
    let cancelled = false;
    const request = ++reloads.current;
    Promise.allSettled([getConsoleExtensions(), getCurrentSession()]).then(([extensions, current]) => {
      if (cancelled) return;
      // A live reload that started meanwhile has the newer list
      if (request === reloads.current) setAll(extensions.status === 'fulfilled' ? extensions.value : []);
      setSession(current.status === 'fulfilled' ? current.value : undefined);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const permissions = useMemo(() => (session === undefined ? [] : (session?.permissions ?? ['*'])), [session]);
  const user = useMemo(() => session?.user ?? { id: username, name: username }, [session, username]);
  const hasPermission = useCallback((permission: string) => cliHasPermission(permissions, permission), [permissions]);
  const value = useMemo(
    () => ({ extensions: visibleExtensions(all, permissions), loading, user, permissions, hasPermission, reload }),
    [all, permissions, loading, user, hasPermission, reload],
  );
  return <ExtensionsContext.Provider value={value}>{children}</ExtensionsContext.Provider>;
}

/** The extensions state; outside an ExtensionsProvider (tests of single components): none. */
export function useExtensions(): ExtensionsState {
  return useContext(ExtensionsContext) ?? EMPTY;
}
