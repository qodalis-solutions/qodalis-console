import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EXTENSION_ID_ATTRIBUTE, EXTENSION_SCOPE, SkeletonChartCard, SkeletonStatCard, type AttentionItem, type ConsoleExtensionInfo, type ConsoleOverview, type OverviewCard } from '@qodalis/console-kit';
import ErrorBoundary from '../../components/ErrorBoundary';
import { extensionPath, extensionTitle } from '../../components/navItems';
import ClickableCard from './ClickableCard';
import { startPolling } from '../events/stats/usePoll';
import { useI18n } from '../../i18n';
import { useExtensionModulesState } from '../extension/useExtensionModules';
import { useExtensionHost } from '../extension/useExtensionHost';

/** How often the Overview asks the modules for their "Needs attention" items again. */
export const ATTENTION_INTERVAL = 60_000;

/** A module that fills the Overview, once loaded. */
export interface OverviewModule {
  extension: ConsoleExtensionInfo;
  overview: ConsoleOverview;
}

/** An attention item with the module it came from. */
export interface ModuleAttentionItem extends AttentionItem {
  extension: ConsoleExtensionInfo;
}

/** The modules registered with `widgets: ["overview"]`, once loaded. */
export function useOverviewModules(): OverviewModule[] {
  return useOverviewModulesState().modules;
}

/** The Overview's modules, whether they are still loading and how many are on their way. */
export function useOverviewModulesState(): { modules: OverviewModule[]; loading: boolean; pending: number } {
  const { modules: loaded, loading, pending } = useExtensionModulesState('overview');
  const modules = useMemo(() => loaded.map(({ extension, module }) => ({ extension, overview: module.overview ?? {} })), [loaded]);
  return { modules, loading, pending };
}

/** Places of the modules' cards while their code loads: one panel per module (their cards' sizes are not known yet). */
export function PendingModuleCards({ count }: { count: number }) {
  return <>{Array.from({ length: count }, (_, i) => <SkeletonChartCard key={i} height={120} />)}</>;
}

/** The cards of the given size, with their module, in the modules' order. */
/** A card's path below its page: `runs` and `/runs` both give `/runs` (as the host's `navigate` does). */
export function cardSubPath(path?: string): string {
  return path ? (path.startsWith('/') ? path : `/${path}`) : '';
}

export function cardsOf(modules: readonly OverviewModule[], size: OverviewCard['size']) {
  return modules.flatMap(m => (m.overview.cards ?? []).filter(c => c.size === size).map(card => ({ module: m, card })));
}

/** One module card: its own element, mounted with the module's context (navigate opens the module's page). */
export function ExtensionCard({ module, card }: { module: OverviewModule; card: OverviewCard }) {
  const { locale } = useI18n();
  const { context, overlays, ready } = useExtensionHost(module.extension, '/');
  const element = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  // A skeleton holds the card's place until the module has mounted it
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let cancelled = false;
    let cleanup: void | (() => void);
    const target = document.createElement('div');
    // A stat card's StatCard is an item of the row itself (wrapper and target are `contents`), sized as the core's own
    // and the module's styles are scoped to it (its Tailwind `important` selector)
    target.className = `${EXTENSION_SCOPE} ${card.size === 'stat' ? 'contents' : 'h-full'}`;
    target.setAttribute(EXTENSION_ID_ATTRIBUTE, module.extension.id);
    host.appendChild(target);
    (async () => {
      try {
        await ready();
        if (cancelled) return;
        cleanup = await card.mount(target, context);
        if (cancelled) cleanup?.();
        else setMounted(true);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      try {
        cleanup?.();
      } catch {
        // a failing cleanup must not keep the Overview from leaving
      }
      target.remove();
    };
  }, [card, context, ready, module.extension.id]);

  const label = extensionTitle(module.extension, locale);
  const stat = card.size === 'stat';
  return (
    <ErrorBoundary label={label} resetKeys={[card]}>
      {error ? (
        <div role="alert" className={`bg-surface border border-error/30 rounded-xl p-4 text-xs text-error ${card.size === 'full' ? 'lg:col-span-2' : ''}`}>
          {label}: {error}
        </div>
      ) : (
        // The whole card opens the module's page (its own buttons and links keep their clicks); a stat card's
        // StatCard is a direct item of this wrapper (host and target are `contents`)
        <ClickableCard
          to={`${extensionPath(module.extension.id)}${cardSubPath(card.path)}`}
          label={label}
          className={stat ? 'flex' : card.size === 'full' ? 'h-full lg:col-span-2' : 'h-full'}
        >
          {!mounted && (stat
            ? <SkeletonStatCard label={label} />
            : <SkeletonChartCard height={120} label={label} />)}
          <div
            ref={element}
            className={stat ? 'contents' : 'h-full'}
            data-extension-card={`${module.extension.id}:${card.id}`}
            hidden={!mounted && !stat}
          />
        </ClickableCard>
      )}
      {overlays}
    </ErrorBoundary>
  );
}

/** Asks one module for its attention items now and every {@link ATTENTION_INTERVAL}; reports them up. */
function ModuleAttention({ module, onItems }: { module: OverviewModule; onItems: (id: string, items: ModuleAttentionItem[]) => void }) {
  const { context } = useExtensionHost(module.extension, '/');
  const attention = module.overview.attention;

  useEffect(() => {
    if (!attention) return;
    let cancelled = false;
    const ask = () =>
      attention(context).then(
        items => {
          if (!cancelled) onItems(module.extension.id, (Array.isArray(items) ? items : []).map(item => ({ ...item, extension: module.extension })));
          return true;
        },
        () => {
          if (!cancelled) onItems(module.extension.id, []);
          return false;
        },
      );
    const polling = startPolling(ask, ATTENTION_INTERVAL, true);
    return () => {
      cancelled = true;
      polling.stop();
    };
  }, [attention, context, module.extension, onItems]);
  return null;
}

/** The attention items of every module, errors first, then newest first. */
export function useModuleAttention(modules: readonly OverviewModule[]): {
  items: ModuleAttentionItem[];
  collectors: ReactNode;
  /** Some module has not answered yet. */
  pending: boolean;
} {
  const [byModule, setByModule] = useState<Record<string, ModuleAttentionItem[]>>({});
  const onItems = useMemo(() => (id: string, items: ModuleAttentionItem[]) => setByModule(prev => ({ ...prev, [id]: items })), []);
  const items = useMemo(
    () =>
      Object.values(byModule)
        .flat()
        .sort((a, b) => (a.level === b.level ? (b.time ?? '').localeCompare(a.time ?? '') : a.level === 'error' ? -1 : 1)),
    [byModule],
  );
  const collectors = modules
    .filter(m => m.overview.attention)
    .map(m => <ModuleAttention key={m.extension.id} module={m} onItems={onItems} />);
  const pending = modules.some(m => m.overview.attention && !(m.extension.id in byModule));
  return { items, collectors, pending };
}
