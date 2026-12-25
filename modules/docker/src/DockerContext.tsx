import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { errorText, useApi, useConsole } from '@qodalis/console-kit';
import type { Host } from './api';
import { useI18n } from './i18n';

/** What the tabs know about where they are and what the viewer may do. */
export interface DockerState {
  /** The selected host's name; undefined: the default host (no `?host=`). */
  host: string | undefined;
  hostInfo: Host | undefined;
  readOnly: boolean;
  /** Permission held and the plugin not read-only: the actions the viewer sees. */
  can: { manage: boolean; exec: boolean; admin: boolean };
}

const DockerContext = createContext<DockerState | null>(null);

export function DockerProvider({ value, children }: { value: DockerState; children: ReactNode }) {
  return <DockerContext.Provider value={value}>{children}</DockerContext.Provider>;
}

export function useDocker(): DockerState {
  const state = useContext(DockerContext);
  if (!state) throw new Error('useDocker() is only available inside the Docker page');
  return state;
}

/** The viewer's abilities: a permission, and no read-only mode (the server refuses changes in it). */
export function abilities(hasPermission: (permission: string) => boolean, readOnly: boolean): DockerState['can'] {
  return {
    manage: !readOnly && hasPermission('docker:manage'),
    exec: !readOnly && hasPermission('docker:exec'),
    admin: !readOnly && hasPermission('docker:admin'),
  };
}

/** Calls `fn` every `ms` while `enabled` and the browser tab is visible, and once more when it becomes visible again. */
export function usePolling(fn: () => void, ms: number, enabled = true): void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!enabled) return;
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const timer = setInterval(() => {
      if (visible()) ref.current();
    }, ms);
    const onVisible = () => {
      if (visible()) ref.current();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ms, enabled]);
}

/**
 * Runs a change: one at a time per `key` (`busy` says which), a notice with the server's error when it fails, an
 * optional success notice. Resolves true on success.
 */
export function useAction() {
  const { notify } = useConsole();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async (key: string, action: () => Promise<unknown>, success?: string, onError?: (error: unknown) => boolean): Promise<boolean> => {
      setBusy(key);
      try {
        await action();
        if (success) notify(success, 'success');
        return true;
      } catch (error) {
        // A form passes its own handler: a refusal naming one of its fields is shown under the field, not as a notice
        if (!onError?.(error)) notify(errorText(error), 'error');
        return false;
      } finally {
        setBusy(null);
      }
    },
    [notify],
  );
  return { busy, run };
}

export { useApi, useI18n };

/** Changes the page's query (`?tab=`, `?container=`, ...): a value of undefined removes the key. */
export type Go = (patch: Record<string, string | undefined>) => void;
