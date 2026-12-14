import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { EmptyState, ErrorState, Skeleton, SkeletonGroup } from '@qodalis/console-kit';
import { getPluginDependencyGraph } from '../../api/pluginDependencies';
import PagedList from './PagedList';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import type { InstalledPluginDto, PluginGraphEdge, PluginGraphNode } from '../../types';
import { DependencyStatusBadge } from './DependencyParts';
import { DEPENDENCY_KIND, dependencyPath, isProblem, useDependencyNotifications, marketplaceSearchPath, nodeTone, useNodeStatusText, useRangeText } from './dependencyText';
import { layoutGraph, NODE_HEIGHT, NODE_WIDTH } from './dependencyGraphLayout';
import { pluginPath } from './pluginPath';
import { useServerPluginsChanged } from './serverPluginText';

/** Node colours by tone, from the theme's tokens (light and dark). */
const TONE: Record<ReturnType<typeof nodeTone>, { box: string; dot: string }> = {
  ok: { box: 'fill-success/10 stroke-success/60', dot: 'fill-success' },
  waiting: { box: 'fill-warning/10 stroke-warning/70', dot: 'fill-warning' },
  broken: { box: 'fill-error/10 stroke-error/70', dot: 'fill-error' },
  absent: { box: 'fill-surface stroke-subtle [stroke-dasharray:4_3]', dot: 'fill-subtle' },
  other: { box: 'fill-surface stroke-border', dot: 'fill-subtle' },
};

const EDGE_DASH: Record<PluginGraphEdge['kind'], string | undefined> = { requires: undefined, optional: '6 4', capability: '2 3' };

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Where a node leads: the installed plugin's details page, else the marketplace searching it. */
function nodePath(node: PluginGraphNode, packages: readonly InstalledPluginDto[] | null | undefined): string {
  if (node.status === 'missing') return marketplaceSearchPath(node.id);
  if (node.package && packages?.some(p => p.id === node.package)) return pluginPath(node.package);
  const found = dependencyPath(packages, node.id);
  return found.installed ? found.path : node.package ? pluginPath(node.package) : found.path;
}

function Legend() {
  const { t } = useI18n();
  const tones: Array<[ReturnType<typeof nodeTone>, string]> = [
    ['ok', t('dependencies.legendLoaded')],
    ['waiting', t('dependencies.legendWaiting')],
    ['broken', t('dependencies.legendBroken')],
    ['absent', t('dependencies.legendAbsent')],
    ['other', t('dependencies.legendOther')],
  ];
  const lines: Array<[PluginGraphEdge['kind'], string]> = [
    ['requires', t('dependencies.kindRequires')],
    ['optional', t('dependencies.kindOptional')],
    ['capability', t('dependencies.kindCapability')],
  ];
  return (
    <ul aria-label={t('dependencies.legend')} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted">
      {tones.map(([tone, label]) => (
        <li key={tone} className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="14" height="10"><rect x="0.5" y="0.5" width="13" height="9" rx="2" className={TONE[tone].box} /></svg>
          {label}
        </li>
      ))}
      {lines.map(([kind, label]) => (
        <li key={kind} className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" strokeWidth="1.5" strokeDasharray={EDGE_DASH[kind]} className="stroke-muted" /></svg>
          {label}
        </li>
      ))}
    </ul>
  );
}

/** The layered drawing: every plugin a focusable link (Enter or Space opens it). */
function Graph({ nodes, edges, packages }: {
  nodes: PluginGraphNode[];
  edges: PluginGraphEdge[];
  packages: readonly InstalledPluginDto[] | null | undefined;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const statusText = useNodeStatusText();
  const layout = useMemo(() => layoutGraph({ nodes, edges }), [nodes, edges]);
  // A missing plugin only optional dependencies point at is not a problem: drawn "Not installed", neutral
  const absent = useMemo(() => new Set(nodes.filter(n => n.status === 'missing'
    && edges.some(e => e.to === n.id) && edges.filter(e => e.to === n.id).every(e => e.kind === 'optional')).map(n => n.id)), [nodes, edges]);
  const { setElement: setScroller, update: onScroll, overflowing, moreLeft, moreRight } = useScrollHint();

  function open(node: PluginGraphNode) {
    navigate(nodePath(node, packages));
  }
  function onKey(e: KeyboardEvent, node: PluginGraphNode) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    open(node);
  }

  return (
    // The drawing keeps its size and scrolls sideways inside its card on narrow screens (the page never does): a hint
    // and a fade on the edge with more to see say so
    <div className="relative">
    {overflowing && (
      <p data-testid="graph-scroll-hint" className="mb-1.5 text-[11px] text-subtle">↔ {t('dependencies.scrollHint')}</p>
    )}
    <div ref={setScroller} onScroll={onScroll} data-testid="graph-scroller" className="overflow-x-auto overscroll-x-contain">
      <div className="w-max pr-4">
      <svg
        role="group"
        aria-label={t('dependencies.graphLabel')}
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block"
      >
        <defs>
          <marker id="dep-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 8 4 L 0 8 z" className="fill-muted" />
          </marker>
          <marker id="dep-arrow-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 8 4 L 0 8 z" className="fill-error" />
          </marker>
        </defs>
        <g aria-hidden>
          {layout.edges.map(({ edge, path }) => {
            const bad = isProblem(edge.kind, edge.status);
            return (
              <path
                key={`${edge.from}>${edge.to}:${edge.kind}:${edge.capability ?? ''}`}
                data-testid="graph-edge"
                data-status={edge.status}
                d={path}
                fill="none"
                strokeWidth={bad ? 1.75 : 1.25}
                strokeDasharray={EDGE_DASH[edge.kind]}
                markerEnd={`url(#${bad ? 'dep-arrow-bad' : 'dep-arrow'})`}
                className={bad ? 'stroke-error/80' : 'stroke-muted/70'}
              />
            );
          })}
        </g>
        {layout.nodes.map(({ node, x, y }) => {
          const shown = absent.has(node.id) ? 'absent' : node.status;
          const tone = TONE[nodeTone(shown)];
          const status = statusText(shown);
          const label = shown === 'absent'
            ? t('dependencies.nodeAbsent', { id: node.id })
            : node.status === 'missing'
            ? t('dependencies.nodeMissing', { id: node.id })
            : t('dependencies.nodeLabel', { id: node.id, status, version: node.version ? ` ${node.version}` : '' });
          return (
            <g
              key={node.id}
              role="link"
              tabIndex={0}
              aria-label={label}
              data-testid="graph-node"
              data-node={node.id}
              data-status={shown}
              onClick={() => open(node)}
              onKeyDown={e => onKey(e, node)}
              transform={`translate(${x} ${y})`}
              className="group cursor-pointer focus:outline-none"
            >
              <title>{label}</title>
              <rect width={NODE_WIDTH} height={NODE_HEIGHT} rx="8" strokeWidth="1.25" className={`${tone.box} transition-colors group-hover:stroke-primary`} />
              <rect x="-3" y="-3" width={NODE_WIDTH + 6} height={NODE_HEIGHT + 6} rx="10" fill="none" strokeWidth="2"
                className="stroke-primary opacity-0 group-focus-visible:opacity-100" />
              <circle cx="13" cy="16" r="3.5" className={tone.dot} />
              <text x="23" y="20" className="fill-heading text-[12px] font-semibold font-mono">{shorten(node.id, 19)}</text>
              <text x="12" y="36" className="fill-subtle text-[10px]">
                {shorten([node.version ? `v${node.version}` : '', status].filter(Boolean).join(' · '), 28)}
              </text>
            </g>
          );
        })}
      </svg>
      </div>
    </div>
    {moreRight && (
      <div aria-hidden data-testid="graph-fade-right" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-surface to-transparent" />
    )}
    {moreLeft && (
      <div aria-hidden data-testid="graph-fade-left" className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-surface to-transparent" />
    )}
    </div>
  );
}

/** Whether a scroll box is wider than its view, and which sides have more to see (on scroll and resize). */
function useScrollHint() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [state, setState] = useState({ overflowing: false, moreLeft: false, moreRight: false });
  const update = useCallback(() => {
    if (!element) return;
    const overflowing = element.scrollWidth > element.clientWidth + 1;
    const next = {
      overflowing,
      moreLeft: overflowing && element.scrollLeft > 1,
      moreRight: overflowing && element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
    };
    setState(prev => (prev.overflowing === next.overflowing && prev.moreLeft === next.moreLeft && prev.moreRight === next.moreRight ? prev : next));
  }, [element]);
  useEffect(() => {
    // Measured once laid out, then on every resize
    const frame = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
    };
  }, [update]);
  return { setElement, update, ...state };
}

/** Every dependency as a line, for reading on any screen and with a screen reader. */
function EdgeList({ edges, packages }: { edges: PluginGraphEdge[]; packages: readonly InstalledPluginDto[] | null | undefined }) {
  const { t } = useI18n();
  const rangeText = useRangeText();
  const sorted = [...edges].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const link = (id: string) => {
    const { path } = dependencyPath(packages, id);
    return <Link to={path} className="font-mono text-accent hover:underline break-all rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">{id}</Link>;
  };
  return (
    <section>
      <h3 className="text-sm font-semibold text-heading mb-2">{t('dependencies.listTitle')}</h3>
      <PagedList rows={sorted} prefix="dep">
        {rows => (
      <ul className="bg-surface border border-border rounded-xl divide-y divide-border text-xs" data-testid="edge-list">
        {rows.map(edge => (
          <li key={`${edge.from}>${edge.to}:${edge.kind}:${edge.capability ?? ''}`} data-status={edge.status} className="px-3 sm:px-4 py-2 flex items-start gap-3">
            <div className="flex-1 min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {link(edge.from)}
            <span className="text-subtle">{t(DEPENDENCY_KIND[edge.kind]).toLowerCase()}</span>
            {edge.kind === 'capability' && edge.capability && <span className="font-mono text-text">{edge.capability}</span>}
            {edge.kind === 'capability' && edge.capability && <span className="text-subtle">{t('dependencies.providedByLabel')}</span>}
            {link(edge.to)}
            {edge.kind !== 'capability' && <span className="font-mono text-muted">{rangeText(edge.range)}</span>}
            {edge.order === 'before' && <span className="text-subtle">{t('dependencies.loadsBefore')}</span>}
            {edge.version && <span className="text-subtle">{t('dependencies.found', { version: edge.version })}</span>}
            </div>
            {edge.message && <p className="text-[11px] text-muted">{edge.message}</p>}
            </div>
            {/* Its own column: on the first line whatever wraps beside it */}
            <span data-testid="edge-status" className="shrink-0"><DependencyStatusBadge status={edge.status} kind={edge.kind} /></span>
          </li>
        ))}
      </ul>
        )}
      </PagedList>
    </section>
  );
}

/**
 * Plugins → Dependencies: which plugin needs which, as a layered graph (dependencies left, dependents right, coloured
 * by load status, a plugin opens on click or Enter) and as a list. Servers without dependencies say to update; a server
 * whose plugins declare none says so.
 */
export default function DependencyGraphTab({ round, packages }: { round: number; packages: readonly InstalledPluginDto[] | null | undefined }) {
  const { t } = useI18n();
  const graph = useApi(getPluginDependencyGraph, [round]);
  useServerPluginsChanged(graph.refresh);
  useDependencyNotifications(graph.refresh);

  if (graph.loading && !graph.data) {
    return (
      // The graph's place: columns of plugin boxes, then the list's rows
      <SkeletonGroup label={t('dependencies.loading')} className="space-y-4">
        <Skeleton className="h-3.5 w-48" />
        <div className="bg-surface border border-border rounded-xl p-3 flex gap-10 overflow-hidden">
          {[3, 2, 1].map((rows, column) => (
            <div key={column} className="flex flex-col justify-center gap-3 shrink-0">
              {Array.from({ length: rows }, (_, row) => <Skeleton key={row} className="h-11 w-40 rounded-lg" />)}
            </div>
          ))}
        </div>
        <div className="bg-surface border border-border rounded-xl divide-y divide-border">
          {[0, 1, 2].map(row => <div key={row} className="px-4 py-3"><Skeleton className="h-3 w-2/3" /></div>)}
        </div>
      </SkeletonGroup>
    );
  }
  if (graph.error) return <ErrorState title={t('dependencies.loadFailed')} error={graph.error} onRetry={graph.refetch} />;
  if (!graph.data) {
    return <EmptyState className="bg-surface border border-border rounded-xl" message={t('dependencies.unsupported')} detail={t('dependencies.unsupportedHint')} />;
  }
  const { nodes, edges } = graph.data;
  if (edges.length === 0) {
    return <EmptyState className="bg-surface border border-border rounded-xl" message={t('dependencies.empty')} detail={t('dependencies.emptyHint')} />;
  }
  const dependents = new Set(edges.map(e => e.from)).size;
  const problems = edges.filter(e => e.status !== 'ok' && e.kind !== 'optional').length;
  const unrelated = nodes.length - new Set(edges.flatMap(e => [e.from, e.to])).size;

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-heading">{t('dependencies.graphTitle')}</h3>
          <p className="text-xs text-subtle">{t('dependencies.graphHint')}</p>
        </div>
        <p data-testid="graph-summary" className="text-xs text-muted">
          {t('dependencies.summaryPlugins', { count: dependents })}
          {' · '}
          <span className={problems > 0 ? 'text-error font-medium' : ''}>{t('dependencies.summaryProblems', { count: problems })}</span>
          {unrelated > 0 && <>{' · '}{t('dependencies.summaryUnrelated', { count: unrelated })}</>}
        </p>
        <Legend />
        <div className="bg-surface border border-border rounded-xl p-2 sm:p-3">
          <Graph nodes={nodes} edges={edges} packages={packages} />
        </div>
      </section>
      <EdgeList edges={edges} packages={packages} />
    </div>
  );
}
