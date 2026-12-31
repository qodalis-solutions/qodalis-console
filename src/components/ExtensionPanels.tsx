import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { EXTENSION_ID_ATTRIBUTE, EXTENSION_SCOPE, useShortcuts, type ConsoleExtensionInfo, type ConsolePanelMount } from '@qodalis/console-kit';
import { useExtensions } from '../context/ExtensionsContext';
import { useI18n } from '../i18n';
import { useExtensionHost } from '../pages/extension/useExtensionHost';
import { useExtensionModules, type LoadedExtension } from '../pages/extension/useExtensionModules';
import { extensionPath } from './navItems';
import NavIcon from './NavIcon';
import Quiet from './CliPanelBoundary';
import type { PanelReserve } from './cliPanelPrefs';

/** How the viewer left the side panel (which one is open, how wide), kept in this browser. */
export const PANEL_STATE_KEY = 'qd_admin_panel_state';
export const PANEL_DEFAULT_WIDTH = 420;
export const PANEL_MIN_WIDTH = 320;
export const PANEL_MAX_WIDTH = 720;
/** How often a panel's badge is asked again. */
export const PANEL_BADGE_INTERVAL_MS = 30_000;

const clampWidth = (width: number) => Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, Math.round(width)));

interface SavedState {
  open: string | null;
  width: number;
}

function readState(): SavedState {
  try {
    const raw = JSON.parse(localStorage.getItem(PANEL_STATE_KEY) ?? 'null') as Partial<SavedState> | null;
    return {
      open: typeof raw?.open === 'string' ? raw.open : null,
      width: typeof raw?.width === 'number' && Number.isFinite(raw.width) ? clampWidth(raw.width) : PANEL_DEFAULT_WIDTH,
    };
  } catch {
    return { open: null, width: PANEL_DEFAULT_WIDTH };
  }
}

function saveState(state: SavedState): void {
  try {
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable: the panel just does not come back
  }
}

/** A panel a module registered (`widgets: ["panel"]`), with its label in the reader's language. */
export interface PanelEntry {
  /** The module's id. */
  id: string;
  extension: ConsoleExtensionInfo;
  panel: ConsolePanelMount;
  label: string;
}

interface PanelsState {
  entries: PanelEntry[];
  /** The panel that is open (at most one). */
  open: PanelEntry | null;
  /** Its width in pixels (the desktop layout; a phone shows it full screen). */
  width: number;
  counts: Record<string, number>;
  toggle(id: string): void;
  /** True once, for a panel the person has just opened (button or shortcut), never for one restored on load or mounted again. */
  takeFocus(id: string): boolean;
  close(): void;
  setWidth(width: number): void;
}

const NONE: PanelsState = { entries: [], open: null, width: PANEL_DEFAULT_WIDTH, counts: {}, toggle: () => {}, takeFocus: () => false, close: () => {}, setWidth: () => {} };
const Panels = createContext<PanelsState>(NONE);

/** The side panels: what is registered, which one is open and how wide. */
export const usePanels = (): PanelsState => useContext(Panels);

/** Asks one panel for its badge now and on a timer; reports the count up. */
function BadgeLoader({ entry, report }: { entry: PanelEntry; report: (id: string, count: number) => void }) {
  const { context } = useExtensionHost(entry.extension, '/');
  const { badge } = entry.panel;
  useEffect(() => {
    if (!badge) return;
    let live = true;
    const run = () => {
      Promise.resolve()
        .then(() => badge.call(entry.panel, context))
        .then(
          n => live && report(entry.id, typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0),
          () => live && report(entry.id, 0),
        );
    };
    run();
    const every = setInterval(run, PANEL_BADGE_INTERVAL_MS);
    return () => {
      live = false;
      clearInterval(every);
    };
  }, [badge, context, entry.id, entry.panel, report]);
  return null;
}

/** Loads the modules that declare a `panel` slot and keeps which panel is open (restored from this browser), its width and the badges. */
export function PanelsProvider({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  const { hasPermission, loading } = useExtensions();
  const loaded = useExtensionModules('panel');
  const entries = useMemo(
    () =>
      (loading ? [] : loaded)
        .filter((m: LoadedExtension) => m.module.panel && (!m.extension.permission || hasPermission(m.extension.permission)))
        .map((m): PanelEntry => {
          const panel = m.module.panel as ConsolePanelMount;
          return { id: m.extension.id, extension: m.extension, panel, label: panel.labels?.[locale] ?? panel.label };
        }),
    [loaded, loading, hasPermission, locale],
  );
  const [saved, setSaved] = useState<SavedState>(readState);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const report = useCallback((id: string, n: number) => setCounts(prev => (prev[id] === n ? prev : { ...prev, [id]: n })), []);

  // A saved panel that is no longer registered (a module removed, the permission gone) is simply closed
  const open = entries.find(e => e.id === saved.open) ?? null;
  const update = useCallback((change: Partial<SavedState>) => {
    setSaved(prev => {
      const next = { ...prev, ...change };
      saveState(next);
      return next;
    });
  }, []);
  // Which panel the person has just opened (focus moves into it once, see takeFocus)
  const opened = useRef<string | null>(null);
  const current = useRef(saved.open);
  useEffect(() => {
    current.current = saved.open;
  });
  const toggle = useCallback((id: string) => {
    if (current.current !== id) opened.current = id;
    setSaved(prev => {
      const next = { ...prev, open: prev.open === id ? null : id };
      saveState(next);
      return next;
    });
  }, []);
  const takeFocus = useCallback((id: string) => {
    const mine = opened.current === id;
    if (mine) opened.current = null;
    return mine;
  }, []);
  const close = useCallback(() => update({ open: null }), [update]);
  const setWidth = useCallback((width: number) => update({ width: clampWidth(width) }), [update]);

  useShortcuts(
    entries.flatMap(e => (e.panel.shortcut ? [{ keys: e.panel.shortcut, label: e.label, run: () => toggle(e.id), inFields: true }] : [])),
  );

  const value = useMemo<PanelsState>(
    () => ({ entries, open, width: saved.width, counts, toggle, takeFocus, close, setWidth }),
    [entries, open, saved.width, counts, toggle, takeFocus, close, setWidth],
  );
  return (
    <Panels.Provider value={value}>
      {children}
      {entries.filter(e => e.panel.badge).map(e => (
        <Quiet key={e.id}>
          <BadgeLoader entry={e} report={report} />
        </Quiet>
      ))}
    </Panels.Provider>
  );
}

/** The buttons that open the panels: in the sidebar (with the label) and, `compact`, in the phone's top bar. */
export function PanelButtons({ compact = false }: { compact?: boolean }) {
  const { entries, open, counts, toggle } = usePanels();
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map(e => {
        const count = counts[e.id] ?? 0;
        const active = open?.id === e.id;
        return (
          <button
            key={e.id}
            type="button"
            onClick={() => toggle(e.id)}
            aria-pressed={active}
            aria-label={count > 0 ? `${e.label}, ${count}` : e.label}
            title={e.panel.shortcut ? `${e.label} (${e.panel.shortcut.replace('Mod', navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl')})` : e.label}
            className={
              compact
                ? `relative w-11 h-11 shrink-0 flex items-center justify-center rounded-lg transition-colors ${active ? 'bg-primary/15 text-accent' : 'text-muted hover:text-text hover:bg-control'}`
                : `w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${active ? 'bg-primary/15 text-accent' : 'text-muted hover:text-text hover:bg-control'}`
            }
          >
            <NavIcon icon={e.panel.icon ?? e.extension.icon ?? '✦'} className={compact ? 'text-lg' : 'w-5 text-center'} />
            {!compact && <span className="flex-1 min-w-0 truncate text-left">{e.label}</span>}
            {count > 0 && (
              <span aria-hidden className={`rounded-full bg-primary text-[10px] leading-none font-semibold text-on-primary px-1.5 py-1 ${compact ? 'absolute top-1 right-1' : ''}`}>
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}

/**
 * The panel, run by its module (its own React, as for a page): the host gives it an element in the module's style
 * scope and the extension's context, and the confirm dialog and notices render beside it. A panel that fails to
 * start shows the failure with Retry, as a page does. Focus goes to the panel's first control once it has drawn.
 */
function PanelBody({ entry, onClose }: { entry: PanelEntry; onClose: () => void }) {
  const { t } = useI18n();
  const { takeFocus } = usePanels();
  const { context, overlays, ready } = useExtensionHost(entry.extension, '/', extensionPath(entry.extension.id));
  const element = useRef<HTMLDivElement>(null);
  // The label follows the language: read it when needed, a change of language must not mount the panel again
  const label = useRef(entry.label);
  useEffect(() => {
    label.current = entry.label;
  });
  // Decided once per open: only a panel the person opened takes focus, not one restored on load, mounted again or retried.
  // takeFocus answers yes once, so a repeated run of this effect (React StrictMode) must not overwrite the first answer.
  const wantsFocus = useRef(false);
  useEffect(() => {
    if (takeFocus(entry.id)) wantsFocus.current = true;
  }, [takeFocus, entry.id]);
  const close = useRef(onClose);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let live = true;
    let unmount: void | (() => void);
    let watcher: MutationObserver | undefined;
    let stopWatching: (() => void) | undefined;
    // The styles of the module are scoped to this element: the class and the module's id, as for a page
    const target = document.createElement('div');
    target.className = `${EXTENSION_SCOPE} h-full`;
    target.setAttribute(EXTENSION_ID_ATTRIBUTE, entry.extension.id);
    host.append(target);
    setFailure(null);
    const focusFirst = () => {
      // A text field first (the message box), else the first control
      const control =
        target.querySelector<HTMLElement>('textarea:not([disabled]), input:not([disabled]):not([type=hidden]):not([type=file])') ??
        target.querySelector<HTMLElement>('select, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])');
      if (!control) return false;
      control.focus();
      return true;
    };
    (async () => {
      // Settings first, as for a page: the panel reads them when it starts
      await ready().catch(() => {});
      if (!live) return;
      // Whatever happens next (also a failed start), this open has had its one chance: a Retry does not take the focus
      const focus = wantsFocus.current;
      wantsFocus.current = false;
      try {
        if (typeof entry.panel.mount !== 'function') throw new Error('This module was built for an older Console: its panel cannot be mounted.');
        unmount = entry.panel.mount(target, context, () => close.current());
        if (!live) return;
        if (focus) {
          if (!focusFirst()) {
            // The panel draws later: wait for its first control, unless the person has gone elsewhere meanwhile
            const stop = () => {
              watcher?.disconnect();
              clearTimeout(timer);
              document.removeEventListener('pointerdown', stop, true);
              document.removeEventListener('keydown', stop, true);
              stopWatching = undefined;
            };
            stopWatching = stop;
            watcher = new MutationObserver(() => {
              if (focusFirst()) stop();
            });
            watcher.observe(target, { childList: true, subtree: true });
            document.addEventListener('pointerdown', stop, true);
            document.addEventListener('keydown', stop, true);
            const timer = setTimeout(stop, 3000);
          }
        }
      } catch (err) {
        console.error(`The ${label.current} panel failed`, err);
        if (live) setFailure(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      live = false;
      stopWatching?.();
      try {
        unmount?.();
      } catch {
        // a failing cleanup must not keep the Console from closing the panel
      }
      target.remove();
    };
  }, [entry.panel, entry.extension.id, context, ready, attempt]);
  return (
    <>
      {failure !== null && (
        <div role="alert" className="m-4 rounded-xl border border-error/30 bg-error/10 p-4 text-center">
          <h2 className="font-semibold text-heading">{t('extensions.failed', { title: entry.label })}</h2>
          <p className="mt-2 text-sm text-muted">{t('extensions.failedHint')}</p>
          <pre className="mt-3 whitespace-pre-wrap break-words font-mono text-xs text-error">{failure}</pre>
          <button type="button" onClick={() => setAttempt(n => n + 1)} className="mt-3 px-4 py-2 rounded-lg bg-primary text-on-primary text-sm hover:bg-primary/90">
            {t('common.retry')}
          </button>
        </div>
      )}
      <div ref={element} className="h-full" />
      {overlays}
    </>
  );
}

/**
 * The open panel: a column at the right edge on a wide screen (the layout makes room for `width`, see
 * {@link usePanels}), the whole screen on a phone. Its left edge resizes it (drag, or the arrow keys).
 */
export function PanelHost({ desktop, cliReserve }: { desktop: boolean; cliReserve?: PanelReserve }) {
  const { open, width, close, setWidth } = usePanels();
  const { t } = useI18n();
  const openId = open?.id;
  // The button (or field) that had focus when the panel opened gets it back when the panel closes
  useEffect(() => {
    if (!openId) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [openId]);
  if (!open) return null;
  // The CLI panel is fixed to an edge of the window: the side panel stops where it starts (only the edges it can meet: not the left one)
  const clear = desktop && cliReserve && cliReserve.px > 0 && cliReserve.side !== 'left' ? { [cliReserve.side]: cliReserve.px } : {};

  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const move = (ev: globalThis.PointerEvent) => setWidth(window.innerWidth - ev.clientX);
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };
  const onResizeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') setWidth(width + 24);
    else if (e.key === 'ArrowRight') setWidth(width - 24);
    else return;
    e.preventDefault();
  };

  return (
    <aside
      role="complementary"
      aria-label={open.label}
      data-panel={open.id}
      style={desktop ? { width, ...clear } : undefined}
      className={`fixed z-30 flex flex-col bg-sidebar border-border text-text ${desktop ? 'right-0 top-0 bottom-0 border-l' : 'inset-0 z-50 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'}`}
    >
      {desktop && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('extensions.panelResize')}
          aria-valuenow={width}
          aria-valuemin={PANEL_MIN_WIDTH}
          aria-valuemax={PANEL_MAX_WIDTH}
          tabIndex={0}
          onPointerDown={startDrag}
          onKeyDown={onResizeKey}
          className="absolute left-0 top-0 bottom-0 w-1.5 -ml-0.5 cursor-col-resize hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none"
        />
      )}
      <header className="shrink-0 flex items-center gap-2 h-11 px-3 border-b border-border">
        <span className="flex-1 min-w-0 truncate font-semibold text-heading">{open.label}</span>
        <button
          type="button"
          onClick={close}
          aria-label={t('extensions.panelClose', { title: open.label })}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control"
        >
          <span aria-hidden>✕</span>
        </button>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <Quiet name={open.label}>
          <PanelBody key={open.id} entry={open} onClose={close} />
        </Quiet>
      </div>
    </aside>
  );
}
