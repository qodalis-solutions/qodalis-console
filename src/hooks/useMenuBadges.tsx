import { Component, createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useExtensions } from '../context/ExtensionsContext';
import { useExtensionHost } from '../pages/extension/useExtensionHost';
import { useExtensionModules, type LoadedExtension } from '../pages/extension/useExtensionModules';
import { extensionPath } from '../components/navItems';

/** How often a badge is asked again without any event (a safety net for a missed event), and the shortest gap after an event. */
export const BADGE_INTERVAL_MS = 30_000;
export const BADGE_EVENT_GAP_MS = 2_000;

const Counts = createContext<Record<string, number>>({});

/** The count a module shows next to its menu entry (by path: `/x/<id>`); 0 when it has none. */
export const useMenuBadge = (path: string): number => useContext(Counts)[path] ?? 0;

/** A module whose badge fails to render or to load never takes the menu with it. */
class Quiet extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** Asks one module for its badge now, on its events (not more often than every few seconds) and on a timer; reports the count up. */
function BadgeLoader({ loaded, report }: { loaded: LoadedExtension; report: (path: string, count: number) => void }) {
  const { context } = useExtensionHost(loaded.extension, '/');
  const { menuBadge, menuBadgeEvents } = loaded.module;
  const path = extensionPath(loaded.extension.id);
  useEffect(() => {
    if (!menuBadge) return;
    let live = true;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      last = Date.now();
      // A badge that throws at once is a failure like one that rejects
      Promise.resolve().then(() => menuBadge.call(loaded.module, context)).then(
        n => live && report(path, typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0),
        () => live && report(path, 0),
      );
    };
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; run(); }, Math.max(0, last + BADGE_EVENT_GAP_MS - Date.now()));
    };
    run();
    const off = (menuBadgeEvents ?? []).map(pattern => context.onServerEvent(pattern, soon));
    const every = setInterval(run, BADGE_INTERVAL_MS);
    return () => {
      live = false;
      clearInterval(every);
      if (timer) clearTimeout(timer);
      off.forEach(fn => fn());
    };
  }, [menuBadge, menuBadgeEvents, context, path, report, loaded.module]);
  return null;
}

/** Loads the modules that declare a `menu` slot and keeps their counts for the sidebar and the phone menu (`useMenuBadge`). */
export function MenuBadgesProvider({ children }: { children: ReactNode }) {
  const modules = useExtensionModules('menu');
  const { hasPermission, loading } = useExtensions();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const report = useCallback((path: string, n: number) => setCounts(prev => (prev[path] === n ? prev : { ...prev, [path]: n })), []);
  return (
    <Counts.Provider value={counts}>
      {children}
      {(loading ? [] : modules)
        .filter(m => typeof m.module.menuBadge === 'function' && (!m.extension.permission || hasPermission(m.extension.permission)))
        .map(m => (
          <Quiet key={m.extension.id} onFail={() => report(extensionPath(m.extension.id), 0)}>
            <BadgeLoader loaded={m} report={report} />
          </Quiet>
        ))}
    </Counts.Provider>
  );
}
