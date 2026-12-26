import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { subscriberPath, typePath } from '../../../api/events';
import { useI18n } from '../../../i18n';
import { EVERY_ID, type MapModel } from './mapModel';
import { layoutMap, NODE_HEIGHT, type Rect } from './mapLayout';
import { shortSource } from '../sourceNames';
import { catalogPath, chipOf, consolePath, titleOf } from './subscriberText';

/** The width used where the page cannot be measured (tests). */
const FALLBACK_WIDTH = 960;

interface Display { id: string; full?: string; system?: boolean; column: 0 | 1 | 2; title: string; sub: string; chip?: string; mono?: boolean; muted?: boolean; opens?: { to: string; label: string }[] }

/**
 * The diagram: three columns of nodes (real buttons, in reading order) over curved lines drawn as SVG by `layoutMap`.
 * The lines are decorative (`aria-hidden`): the list carries the same content. Pointing at or focusing a node lights
 * its lines and the nodes at their other end and dims the rest; a click keeps that until it is clicked again.
 */
/** `current`: the type whose page this is (its node does not link to itself). */
export default function MapDiagram({ model, width, current }: { model: MapModel; width: number; current?: string }) {
  const { t } = useI18n();
  const layout = useMemo(() => layoutMap(model, width || FALLBACK_WIDTH), [model, width]);
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && layout.rects.has(picked) ? picked : null;
  const active = (hover && layout.rects.has(hover) ? hover : null) ?? selected;
  const near = active ? model.neighbors.get(active) : undefined;

  const nodes: Display[] = useMemo(() => [
    ...model.publishers.map<Display>(p => ({ id: p.id, column: 0, title: shortSource(p.source) || '—', full: p.source, sub: t('eventsAdmin.mapTypesCount', { count: p.types }) })),
    ...model.types.map<Display>(x => ({ id: x.id, column: 1, title: x.item.type, mono: true, muted: x.orphan, sub: x.orphan ? t('eventsAdmin.mapNobody') : t('eventsAdmin.mapSubsCount', { count: x.reactions }), opens: [...(x.item.type === current ? [] : [{ to: typePath(x.item.type, 'map'), label: t('eventsStats.openTypePage') }]), { to: catalogPath(x.item.type), label: t('eventsAdmin.mapOpenType') }] })),
    ...(model.every ? [{ id: EVERY_ID, column: 1 as const, title: t('eventsAdmin.mapEvery'), sub: t('eventsAdmin.mapEveryHint') }] : []),
    ...model.subscribers.map<Display>(s => ({
      id: s.id, system: s.subscriber.system, column: 2, title: titleOf(s.subscriber), chip: chipOf(s.subscriber, t), muted: s.orphan, mono: !s.subscriber.title && !s.subscriber.id,
      sub: s.orphan ? t('eventsAdmin.mapNoType') : [s.subscriber.title || s.subscriber.id ? s.subscriber.pattern : '', shortSource(s.subscriber.source)].filter(Boolean).join(' · '),
      opens: [...(s.subscriber.key ? [{ to: subscriberPath(s.subscriber.key, 'map'), label: t('eventsStats.openSubscriberPage') }] : []), ...(consolePath(s.subscriber.link) ? [{ to: consolePath(s.subscriber.link) as string, label: t('eventsAdmin.mapOpenSubscriber') }] : [])],
    })),
  ], [model, t, current]);
  const pickedNode = nodes.find(n => n.id === selected);

  const titles = [t('eventsAdmin.mapColPublishers'), t('eventsAdmin.mapColTypes'), t('eventsAdmin.mapColSubscribers')];
  // Lines of the active node on top; the rest below, dimmed while something is active
  const edges = [...model.edges].sort((a, b) => Number(!!active && (a.from === active || a.to === active)) - Number(!!active && (b.from === active || b.to === active)));
  return (
    <div className="space-y-2">
      <div aria-live="polite" className="min-h-[2rem]">
        {pickedNode && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs">
            <span className="text-subtle">{t('eventsAdmin.mapSelected', { name: pickedNode.title })}</span>
            {pickedNode.opens?.map(o => <Link key={o.to} to={o.to} className="text-accent underline">{o.label}</Link>)}
            <button type="button" onClick={() => setPicked(null)} className="ml-auto text-muted hover:text-text underline">{t('eventsAdmin.mapClearSelection')}</button>
          </div>
        )}
      </div>
      <div className="relative" style={{ height: layout.height, width: layout.width }} role="group" aria-label={t('eventsAdmin.mapDiagramLabel')}>
        <svg className="absolute inset-0 pointer-events-none" width={layout.width} height={layout.height} aria-hidden="true" data-testid="map-lines">
          {edges.map(e => {
            const on = !!active && (e.from === active || e.to === active);
            return <path key={e.id} d={layout.paths.get(e.id)} data-edge={e.id} data-active={on || undefined} fill="none" strokeLinecap="round" strokeWidth={on ? 2 : 1.25} className={on ? 'stroke-primary' : active ? 'stroke-subtle opacity-20' : 'stroke-subtle opacity-70'} />;
          })}
        </svg>
        {[0, 1, 2].map(col => (
          <div key={col} role="group" aria-label={titles[col]} className="absolute top-0 bottom-0" style={{ left: layout.columns[col].x, width: layout.columns[col].width }}>
            <div aria-hidden="true" className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{titles[col]}</div>
            {nodes.filter(n => n.column === col).map(n => {
              const rect = layout.rects.get(n.id) as Rect;
              const lit = !!active && (n.id === active || near?.has(n.id));
              const dim = !!active && !lit;
              const style = n.id === selected ? 'border-primary ring-1 ring-primary' : lit ? 'border-primary' : n.muted ? 'border-dashed border-border' : 'border-border hover:border-primary';
              return (
                <button
                  key={n.id}
                  type="button"
                  data-node={n.id}
                  aria-pressed={n.id === selected}
                  aria-label={[n.system ? t('eventsAdmin.mapSystem') : '', n.chip, n.title, n.sub].filter(Boolean).join(' — ')}
                  title={[n.full && n.full !== n.title ? n.full : n.title, n.sub].join(' — ')}
                  onMouseEnter={() => setHover(n.id)}
                  onMouseLeave={() => setHover(h => (h === n.id ? null : h))}
                  onFocus={() => setHover(n.id)}
                  onBlur={() => setHover(h => (h === n.id ? null : h))}
                  onClick={() => setPicked(p => (p === n.id ? null : n.id))}
                  className={`absolute left-0 right-0 flex flex-col justify-center gap-0.5 rounded-lg border bg-surface-solid px-2.5 text-left transition-[border-color,opacity] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${style} ${dim ? 'opacity-50' : ''} ${n.muted ? 'text-muted' : 'text-text'}`}
                  style={{ top: rect.y, height: NODE_HEIGHT }}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {n.system && <span className="shrink-0 rounded-full border border-info/30 bg-info/15 px-1.5 text-[10px] leading-4 text-info whitespace-nowrap">{t('eventsAdmin.mapSystem')}</span>}
                    {n.chip && <span className="shrink-0 rounded-full border border-border bg-control px-1.5 text-[10px] leading-4 text-muted whitespace-nowrap max-w-[55%] truncate">{n.chip}</span>}
                    <span className={`truncate text-xs ${n.mono ? 'font-mono' : 'font-medium'} ${n.muted ? '' : 'text-heading'}`}>{n.title}</span>
                  </span>
                  <span className="truncate text-[11px] text-subtle">{n.sub}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
