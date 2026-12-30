import { useContext, useEffect, useState, type ContextType, type ReactNode } from 'react';
import { UNSAFE_NavigationContext } from 'react-router';
import ConfirmDialog from '../components/ConfirmDialog';
import { useI18n } from '../i18n';

type Navigator = ContextType<typeof UNSAFE_NavigationContext>['navigator'];

/** Holds the navigator's `push` and `replace` back into `hold`; the returned function puts them back. */
function guardNavigator(navigator: Navigator, hold: (go: () => void) => void, allowSamePath: boolean): () => void {
  const { push, replace } = navigator;
  // A change of the query or the hash of the page itself (a filter, a dialog in the URL) does not leave it
  const staysHere = (to: Parameters<typeof push>[0]) => {
    if (!allowSamePath) return false;
    const pathname = typeof to === 'string' ? new URL(to, window.location.href).pathname : to.pathname ?? window.location.pathname;
    return pathname === window.location.pathname;
  };
  navigator.push = (...args: Parameters<typeof push>) => (staysHere(args[0]) ? push.apply(navigator, args) : hold(() => push.apply(navigator, args)));
  navigator.replace = (...args: Parameters<typeof replace>) => (staysHere(args[0]) ? replace.apply(navigator, args) : hold(() => replace.apply(navigator, args)));
  return () => {
    navigator.push = push;
    navigator.replace = replace;
  };
}

/**
 * Asks before the user leaves a page with unsaved changes: closing or reloading the tab (the browser's own prompt) and
 * any navigation inside the Console (links, `navigate`) with a dialog. Returns the dialog; render it on the page.
 * The Console's router has no navigation blocker (it is not a data router), so the router's `push` and `replace` are
 * held back while `dirty`; the browser's back button is only covered by the tab prompt.
 */
export function useLeaveGuard(dirty: boolean, options: { allowSamePath?: boolean } = {}): ReactNode {
  const allowSamePath = options.allowSamePath ?? false;
  const { t } = useI18n();
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const release = guardNavigator(navigator, go => setPending(() => go), allowSamePath);
    const beforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      release();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [dirty, navigator, allowSamePath]);

  return (
    <ConfirmDialog
      open={pending !== null}
      title={t('config.leaveTitle')}
      message={t('config.leaveMessage')}
      confirmLabel={t('config.leaveConfirm')}
      cancelLabel={t('config.leaveStay')}
      tone="danger"
      onConfirm={() => {
        const go = pending;
        setPending(null);
        // The held navigation calls the router's own push or replace, not the guard
        go?.();
      }}
      onCancel={() => setPending(null)}
    />
  );
}
