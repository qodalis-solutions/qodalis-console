import { Link } from 'react-router';
import Badge from '../../../components/Badge';
import { subscriberPath, typePath } from '../../../api/events';
import { useI18n } from '../../../i18n';
import type { EventSubscriber } from '../../../api/events';
import { EVERY_ID, type MapModel, type SubscriberNode } from './mapModel';
import SourceName from '../SourceName';
import { shortSource } from '../sourceNames';
import { catalogPath, chipOf, consolePath, titleOf } from './subscriberText';

function Subscriber({ s, showPattern = true }: { s: EventSubscriber; showPattern?: boolean }) {
  const { t } = useI18n();
  const title = titleOf(s);
  const href = consolePath(s.link);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
      {s.system && <Badge variant="info">{t('eventsAdmin.mapSystem')}</Badge>}
      <Badge variant="neutral">{chipOf(s, t)}</Badge>
      {href ? <Link to={href} className="text-accent underline">{title}</Link> : <span className="text-heading">{title}</span>}
      {showPattern && s.pattern !== title && <span className="font-mono text-muted">{s.pattern}</span>}
      <SourceName name={s.source} className="text-subtle" />
      {s.key && <Link to={subscriberPath(s.key, 'map')} className="text-accent underline">{t('eventsStats.details')}</Link>}
    </li>
  );
}

/**
 * The map as lists, the text alternative of the diagram (and what a phone shows): per publisher its types, per type
 * who reacts to it, then what reacts to every event and the subscribers that match no declared type.
 */
export default function MapList({ model }: { model: MapModel }) {
  const { t } = useI18n();
  const byId = new Map<string, SubscriberNode>(model.subscribers.map(s => [s.id, s]));
  const reactingTo = (id: string) => [...(model.neighbors.get(id) ?? [])].filter(n => byId.has(n)).map(n => byId.get(n)!).sort((a, b) => model.subscribers.indexOf(a) - model.subscribers.indexOf(b));
  const every = reactingTo(EVERY_ID);
  const orphans = model.subscribers.filter(s => s.orphan);
  return (
    <div aria-label={t('eventsAdmin.mapListLabel')} role="region" className="space-y-5">
      {model.publishers.map(p => (
        <section key={p.id} aria-label={shortSource(p.source) || '—'} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-subtle"><SourceName name={p.source} /> <span className="font-normal normal-case">· {t('eventsAdmin.mapTypesCount', { count: p.types })}</span></h3>
          <ul className="space-y-2">
            {model.types.filter(x => (x.item.source ?? '') === p.source).map(x => (
              <li key={x.id} className="rounded-lg border border-border bg-surface px-3 py-2 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={typePath(x.item.type, 'map')} className="font-mono text-xs text-heading hover:underline">{x.item.type}</Link>
                  <Link to={catalogPath(x.item.type)} className="text-[11px] text-accent underline">{t('eventsAdmin.mapOpenType')}</Link>
                  {x.orphan && <Badge variant="neutral">{t('eventsAdmin.mapNobody')}</Badge>}
                </div>
                {reactingTo(x.id).length > 0 && <ul className="space-y-1 pl-3 border-l border-border">{reactingTo(x.id).map(s => <Subscriber key={s.id} s={s.subscriber} />)}</ul>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {every.length > 0 && (
        <section aria-label={t('eventsAdmin.mapEvery')} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-subtle">{t('eventsAdmin.mapEvery')} <span className="font-normal normal-case">· {t('eventsAdmin.mapEveryHint')}</span></h3>
          <ul className="rounded-lg border border-border bg-surface px-3 py-2 space-y-1">{every.map(s => <Subscriber key={s.id} s={s.subscriber} showPattern={false} />)}</ul>
        </section>
      )}
      {orphans.length > 0 && (
        <section aria-label={t('eventsAdmin.mapOrphanSubscribers')} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-subtle">{t('eventsAdmin.mapOrphanSubscribers')}</h3>
          <ul className="rounded-lg border border-dashed border-border px-3 py-2 space-y-1">{orphans.map(s => <Subscriber key={s.id} s={s.subscriber} />)}</ul>
        </section>
      )}
    </div>
  );
}
