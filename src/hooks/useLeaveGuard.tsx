import { useContext, useEffect, useState, type ContextType, type ReactNode } from 'react';
import { UNSAFE_NavigationContext } from 'react-router';
import ConfirmDialog from '../components/ConfirmDialog';
import { useI18n } from '../i18n';

type Navigator = ContextType<typeof UNSAFE_NavigationContext>['navigator'];

/** Holds the navigator's `push` and `replace` back into `hold`; the returned function puts them back. */
function guardNavigator(navigator: Navigator, hold: (go: () => void) => void): () => void {
  const { push, replace } = navigator;
  navigator.push = (...args: Parameters<typeof push>) => hold(() => push.apply(navigator, args));
  navigator.replace = (...args: Parameters<typeof replace>) => hold(() => replace.apply(navigator, args));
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
export function useLeaveGuard(dirty: boolean): ReactNode {
  const { t } = useI18n();
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const release = guardNavigator(navigator, go => setPending(() => go));
    const beforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      release();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [dirty, navigator]);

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
