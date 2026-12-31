import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { EXTENSION_ID_ATTRIBUTE, EXTENSION_SCOPE, type ConsoleExtensionInfo } from '@qodalis/console-kit';
import ErrorBoundary from '../../components/ErrorBoundary';
import PageSkeleton from '../../components/PageSkeleton';
import { extensionPath, extensionTitle } from '../../components/navItems';
import { useExtensions } from '../../context/ExtensionsContext';
import { useI18n } from '../../i18n';
import { injectStyles, loadExtension } from './loadExtension';
import { useExtensionHost } from './useExtensionHost';
import type { PluginsPageState } from '../plugins/pluginPath';

/** A page a plugin adds (`/x/<id>/*`, docs/extensions.md): loads its module and mounts it. */
export default function ExtensionPage() {
  const { id = '' } = useParams();
  const { extensions, loading } = useExtensions();
  const { t, locale } = useI18n();
  const extension = extensions.find(e => e.id === id);
  const navigate = useNavigate();

  // The page was removed while open (a marketplace plugin uninstalled): back to Plugins, which says so
  const shown = useRef<ConsoleExtensionInfo | null>(null);
  useEffect(() => {
    if (extension) {
      shown.current = extension;
      return;
    }
    const removed = shown.current;
    shown.current = null;
    if (!loading && removed?.id === id) {
      navigate('/plugins', { replace: true, state: { removedPage: extensionTitle(removed, locale) } satisfies PluginsPageState });
    }
  }, [extension, loading, id, locale, navigate]);

  // One page skeleton while the list of extensions loads, then while the module loads (ExtensionHost)
  if (loading) return <PageSkeleton />;
  if (!extension) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-lg font-semibold text-heading">{t('extensions.notFound')}</h1>
        <p className="mt-2 text-sm text-muted">{t('extensions.notFoundHint')}</p>
      </div>
    );
  }
  return (
    <ErrorBoundary variant="page" label={extensionTitle(extension, locale)} resetKeys={[extension.id]}>
      <ExtensionHost key={extension.id} extension={extension} />
    </ErrorBoundary>
  );
}

/** The extension's own path below its page (`/x/<id>`, or the tab that embeds it), with its query and hash: `/`, `/plugins/abc?tab=log`. */
function innerPath(pathname: string, search: string, hash: string, base: string): string {
  const rest = pathname.slice(base.length);
  return `${rest.startsWith('/') ? rest : `/${rest}`}${search}${hash}`;
}

/**
 * Loads an extension's module and mounts it. `base` is the path its page is at: `/x/<id>` for a page of its own, or the
 * tab of another page that embeds it (`/system/tokens`); its own routing is what follows `base`.
 */
export function ExtensionHost({ extension, base = extensionPath(extension.id) }: { extension: ConsoleExtensionInfo; base?: string }) {
  const { t, locale } = useI18n();
  const location = useLocation();
  const title = extensionTitle(extension, locale);
  const path = innerPath(location.pathname, location.search, location.hash, base);
  const { context, overlays, ready } = useExtensionHost(extension, path, base, true);

  const element = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ status: 'loading' | 'ready' } | { status: 'error'; error: string }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let cancelled = false;
    let cleanup: void | (() => void);
    const target = document.createElement('div');
    // The extension's styles are scoped to this element: the class and its id (its Tailwind `important` selector)
    target.className = EXTENSION_SCOPE;
    target.setAttribute(EXTENSION_ID_ATTRIBUTE, extension.id);
    host.appendChild(target);
    setState({ status: 'loading' });
    (async () => {
      try {
        injectStyles(extension.styles);
        // The module and, for a marketplace plugin, its settings (ctx.config) before it mounts
        const [module] = await Promise.all([loadExtension(extension.entry, attempt), ready()]);
        if (cancelled) return;
        cleanup = await module.mount(target, context);
        if (cancelled) {
          cleanup?.();
          return;
        }
        setState({ status: 'ready' });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      cancelled = true;
      try {
        cleanup?.();
      } catch {
        // a failing cleanup must not keep the Console from leaving the page
      }
      target.remove();
    };
  }, [extension, context, ready, attempt]);

  return (
    <>
      {/* The skeleton and the module share one grid cell: the page does not jump up when the skeleton goes, and a click on the module below it is not lost */}
      <div className="grid">
      {state.status === 'loading' && (
        <div data-testid="extension-skeleton" className="col-start-1 row-start-1 z-10 bg-background pointer-events-none">
          <PageSkeleton label={t('extensions.loading', { title })} />
        </div>
      )}
      {state.status === 'error' && (
        <div role="alert" className="mx-auto max-w-xl my-12 rounded-xl border border-error/30 bg-error/10 p-6 text-center">
          <h1 className="text-lg font-semibold text-heading">{t('extensions.failed', { title })}</h1>
          <p className="mt-2 text-sm text-muted">{t('extensions.failedHint')}</p>
          <pre className="mt-3 whitespace-pre-wrap break-words font-mono text-xs text-error">{state.error}</pre>
          {extension.version && (
            <p className="mt-2 text-xs text-subtle">{t('extensions.version', { version: extension.version })}</p>
          )}
          <button
            type="button"
            onClick={() => setAttempt(n => n + 1)}
            className="mt-4 px-4 py-2 rounded-lg bg-primary text-on-primary text-sm hover:bg-primary/90"
          >
            {t('common.retry')}
          </button>
        </div>
      )}
      <div ref={element} hidden={state.status === 'error'} data-extension={extension.id} className="col-start-1 row-start-1 min-w-0" />
      </div>
      {overlays}
    </>
  );
}
