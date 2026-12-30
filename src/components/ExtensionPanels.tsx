import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useShortcuts, type ConsoleExtensionInfo, type ConsolePanelMount } from '@qodalis/console-kit';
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
  close(): void;
  setWidth(width: number): void;
}

const NONE: PanelsState = { entries: [], open: null, width: PANEL_DEFAULT_WIDTH, counts: {}, toggle: () => {}, close: () => {}, setWidth: () => {} };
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
  const toggle = useCallback((id: string) => setSaved(prev => {
    const next = { ...prev, open: prev.open === id ? null : id };
    saveState(next);
    return next;
  }), []);
  const close = useCallback(() => update({ open: null }), [update]);
  const setWidth = useCallback((width: number) => update({ width: clampWidth(width) }), [update]);

  useShortcuts(
    entries.flatMap(e => (e.panel.shortcut ? [{ keys: e.panel.shortcut, label: e.label, run: () => toggle(e.id), inFields: true }] : [])),
  );

  const value = useMemo<PanelsState>(
    () => ({ entries, open, width: saved.width, counts, toggle, close, setWidth }),
    [entries, open, saved.width, counts, toggle, close, setWidth],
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
 * The panel, run by its module (its own React, as for a page): the host gives it an element and the extension's
 * context, and the confirm dialog and notices render beside it.
 */
function PanelBody({ entry, onClose }: { entry: PanelEntry; onClose: () => void }) {
  const { context, overlays, ready } = useExtensionHost(entry.extension, '/', extensionPath(entry.extension.id));
  const element = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    let live = true;
    let unmount: (() => void) | undefined;
    // Settings first, as for a page: the panel reads them when it starts
    const start = () => {
      if (live) unmount = entry.panel.mount(target, context, () => close.current());
    };
    ready().then(start, start);
    return () => {
      live = false;
      unmount?.();
    };
  }, [entry.panel, context, ready]);
  return (
    <>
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
