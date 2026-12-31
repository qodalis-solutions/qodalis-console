import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { ConsoleExtensionContext, ConsoleExtensionInfo, ConsoleTheme } from '@qodalis/console-kit';
import { useConfirm } from '../../components/useConfirm';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { extensionPath } from '../../components/navItems';
import { useExtensions } from '../../context/ExtensionsContext';
import { useRestart } from '../../context/RestartContext';
import { flattenEvent, useOptionalWebSocket } from '../../context/WebSocketContext';
import { useI18n } from '../../i18n';
import { isConsolePluginsProvider } from '../../api/consoleCompat';
import { extensionTitle } from '../../components/navItems';
import { apiBase, extensionFetch, extensionUpload } from './extensionFetch';
import { createExtensionConfig, isMarketplaceExtension } from './extensionConfig';
import { useDocumentTheme } from './useDocumentTheme';
import { listenForDataChanged, notifyDataChanged } from './dataChangedBus';
import { clearPageContext, consoleHref, consoleRoute, getPageContext, setPageContext } from './pageContextStore';

interface Listeners {
  theme: Set<(theme: ConsoleTheme) => void>;
  language: Set<(language: string) => void>;
  path: Set<(path: string) => void>;
}
type Listener<K extends keyof Listeners> = Listeners[K] extends Set<infer F> ? F : never;

type Notice = { id: number; message: string; kind: 'success' | 'error' | 'info' };

const NOTICE_STYLES: Record<Notice['kind'], string> = {
  success: 'border-success/40 text-success',
  error: 'border-error/40 text-error',
  info: 'border-info/40 text-info',
};

const NO_EVENTS = () => () => {};

/**
 * The context the Console gives an extension (docs/extensions.md), for its page or one of its Overview cards:
 * `path` is the extension's own path (always `/` for a card), `navigate` opens a path below its page. Returns the
 * context, built once per extension (`isPage`: the routed page's, whose `onDataChanged` subscriptions count as heard), what has to be rendered with it (the confirm dialog, the notices), and `ready`:
 * awaited before mounting, it reads a marketplace extension's settings (`ctx.config`; a failed read mounts it with
 * `{}` and a notice), which then follow `config:changed` of its section live (`onConfigChange`). Built-in extensions
 * get `config: undefined` at once.
 */
export function useExtensionHost(extension: ConsoleExtensionInfo, path: string, base: string = extensionPath(extension.id), isPage = false): {
  context: ConsoleExtensionContext;
  overlays: ReactNode;
  ready: () => Promise<void>;
} {
  const { t, locale } = useI18n();
  const { user, permissions, hasPermission } = useExtensions();
  const navigateTo = useNavigate();
  const theme = useDocumentTheme();
  const { confirm, dialog } = useConfirm();
  const { reloadPage } = useRestart();
  const events = useOptionalWebSocket();
  const subscribeEvents = events?.subscribe ?? NO_EVENTS;
  const [notices, setNotices] = useState<Notice[]>([]);
  // An extension with unsaved text (`setUnsavedChanges`): leaving the page asks first; its own changes of the query do not
  const [unsaved, setUnsaved] = useState(false);
  const leaveGuard = useLeaveGuard(unsaved, { allowSamePath: true });

  // What the extension reads live (getters on the context), updated after every render
  const live = useRef({ theme, language: locale as string, path });
  const [listeners] = useState<Listeners>(() => ({ theme: new Set(), language: new Set(), path: new Set() }));
  useEffect(() => listeners.theme.forEach(fn => fn(theme)), [listeners, theme]);
  useEffect(() => listeners.language.forEach(fn => fn(locale)), [listeners, locale]);
  useEffect(() => listeners.path.forEach(fn => fn(path)), [listeners, path]);

  const notify = useCallback((message: string, kind: Notice['kind'] = 'info') => {
    const notice = { id: Date.now() + Math.random(), message: String(message), kind };
    setNotices(list => [...list.slice(-2), notice]);
    setTimeout(() => setNotices(list => list.filter(n => n.id !== notice.id)), 5000);
  }, []);

  // Everything else the context needs; the context object itself is built once per extension
  const configFailed = t('extensions.configFailed', { title: extensionTitle(extension, locale) });
  const deps = useRef({ user, permissions, hasPermission, navigateTo, confirm, notify, subscribeEvents, configFailed, base, reloadPage });
  useLayoutEffect(() => {
    live.current = { theme, language: locale, path };
    deps.current = { user, permissions, hasPermission, navigateTo, confirm, notify, subscribeEvents, configFailed, base, reloadPage };
  });

  // A marketplace extension's settings, read before it mounts and again on each change of its section
  // A failed read is counted and told in an effect (a notice in the reader's language)
  const [configFailures, setConfigFailures] = useState(0);
  const config = useMemo(() => createExtensionConfig(extension, () => setConfigFailures(n => n + 1)), [extension]);
  useEffect(() => {
    if (configFailures > 0) deps.current.notify(deps.current.configFailed, 'error');
  }, [configFailures]);
  useEffect(() => {
    if (!isMarketplaceExtension(extension)) return;
    return subscribeEvents('config:changed', event => {
      if (isConsolePluginsProvider(event.data.provider) && event.data.section === extension.id) void config.reload();
    });
  }, [extension, config, subscribeEvents]);

  // Which context published the page's value (see pageContextStore)
  const [owner] = useState(() => Symbol(extension.id));
  const context = useMemo((): ConsoleExtensionContext => {
    const subscribe = <K extends keyof Listeners>(kind: K) =>
      (listener: Listener<K>) => {
        const set = listeners[kind] as Set<Listener<K>>;
        set.add(listener);
        return () => void set.delete(listener);
      };
    return {
      extension,
      apiBase: apiBase(),
      fetch: extensionFetch,
      upload: extensionUpload,
      setUnsavedChanges: setUnsaved,
      get user() { return deps.current.user; },
      get permissions() { return [...deps.current.permissions]; },
      hasPermission: permission => deps.current.hasPermission(permission),
      get theme() { return live.current.theme; },
      onThemeChange: subscribe('theme'),
      get language() { return live.current.language; },
      onLanguageChange: subscribe('language'),
      get path() { return live.current.path; },
      navigate: (to, options) =>
        deps.current.navigateTo(`${deps.current.base}${to.startsWith('/') ? to : `/${to}`}`, { replace: options?.replace }),
      onPathChange: subscribe('path'),
      get config() { return config.values; },
      onConfigChange: listener => config.subscribe(listener),
      // The kit's public signature stays flat (`{ ...data, type, timestamp }`, plus `data` and the envelope's fields)
      onServerEvent: (pattern, listener) => {
        return deps.current.subscribeEvents(String(pattern), event => listener(flattenEvent(event)));
      },
      onDataChanged: handler => listenForDataChanged(owner, isPage, handler),
      notifyDataChanged: () => notifyDataChanged(owner),
      notify: (message, kind) => deps.current.notify(message, kind),
      confirm: options =>
        deps.current.confirm({
          title: options.title,
          message: options.message ?? '',
          confirmLabel: options.confirmText,
          tone: options.danger ? 'danger' : 'default',
        }),
      consoleVersion: __CONSOLE_VERSION__,
      apiVersion: 1,
      page: () => {
        const page = getPageContext();
        return { route: consoleRoute(), ...(page ? { page } : {}) };
      },
      hrefFor: route => consoleHref(route),
      reloadPage: () => deps.current.reloadPage(),
      openRoute: route => deps.current.navigateTo(route.startsWith('/') ? route : `/${route}`),
      setPage: value => (value ? setPageContext(owner, value) : clearPageContext(owner)),
    };
  }, [extension, listeners, config, owner, isPage]);

  const overlays = (
    <>
      {dialog}
      {leaveGuard}
      <div aria-live="polite" aria-label={t('extensions.notifications')} className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {notices.map(notice => (
          <div key={notice.id} className={`rounded-lg border bg-popover px-4 py-2 text-sm shadow-lg ${NOTICE_STYLES[notice.kind]}`}>
            {notice.message}
          </div>
        ))}
      </div>
    </>
  );
  return { context, overlays, ready: config.ready };
}
