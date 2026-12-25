import { useState } from 'react';
import { Link } from 'react-router';
import { SkeletonText } from '@qodalis/console-kit';
import Modal from '../../components/Modal';
import MonoPanel from '../../components/MonoPanel';
import { getEventHistory, typePath } from '../../api/events';
import { chainOf, ownerLink, type DetailEvent } from './eventModel';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import SourceName from './SourceName';

/** The events with the same correlation id, drawn as the chain by causation; nothing on a server without history. */
function Related({ event }: { event: DetailEvent }) {
  const { t, formatDate } = useI18n();
  const related = useApi(() => (event.correlationId ? getEventHistory({ page: 1, size: 100, correlationId: event.correlationId }).catch(() => null) : Promise.resolve(null)), [event.correlationId]);
  if (!event.correlationId) return null;
  const items = related.data?.items ?? [];
  const chain = chainOf(items);
  const owner = ownerLink(items);
  return (
    <section aria-label={t('eventsAdmin.related')} className="space-y-1">
      <div className="flex items-center gap-3">
        <h4 className="text-xs font-semibold text-heading">{t('eventsAdmin.related')}</h4>
        {owner && <Link to={owner.path} className="text-xs text-accent underline">{t(owner.kind === 'run' ? 'eventsAdmin.openRun' : 'eventsAdmin.openJob')}</Link>}
      </div>
      {related.loading && !related.data ? <SkeletonText lines={2} /> : chain.length <= 1 ? <p className="text-xs text-muted">{t('eventsAdmin.relatedNone')}</p> : (
        <ol className="space-y-0.5 text-xs">
          {chain.map(({ event: e, depth }) => (
            <li key={e.id} style={{ paddingLeft: `${depth * 16}px` }} className={e.id === event.id ? 'font-medium text-heading' : 'text-text'}>
              <span className="text-subtle">{formatDate(e.timestamp, { timeStyle: 'medium' })}</span> <span className="font-mono">{e.type}</span> <SourceName name={e.source} className="text-muted" />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** One event: its envelope and data, Copy as JSON and the related events by correlation id. */
export function EventDetail({ event, onClose, from }: { event: DetailEvent; onClose: () => void; from?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const envelope = { id: event.id, type: event.type, time: event.time, source: event.source, ...(event.correlationId ? { correlationId: event.correlationId } : {}), ...(event.causationId ? { causationId: event.causationId } : {}), data: event.data ?? {} };
  const text = JSON.stringify(envelope, null, 2);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={<span className="font-mono text-sm break-all">{event.type}</span>}
      size="lg"
      actions={
        <>
          <button type="button" onClick={() => void copy()} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg">{copied ? t('eventsAdmin.copied') : t('eventsAdmin.copyJson')}</button>
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg">{t('eventsAdmin.close')}</button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          <div><dt className="text-subtle">{t('eventsAdmin.colType')}</dt><dd><Link to={typePath(event.type, from)} className="font-mono text-accent underline break-all" aria-label={t('eventsStats.openTypeOf', { type: event.type })}>{event.type}</Link></dd></div>
          <div><dt className="text-subtle">{t('eventsAdmin.colSource')}</dt><dd className="font-mono text-text"><SourceName name={event.source} /></dd></div>
          {event.correlationId && <div><dt className="text-subtle">{t('eventsAdmin.correlation')}</dt><dd className="font-mono text-text break-all">{event.correlationId}</dd></div>}
          {event.causationId && <div><dt className="text-subtle">{t('eventsAdmin.causation')}</dt><dd className="font-mono text-text break-all">{event.causationId}</dd></div>}
        </dl>
        <MonoPanel title={t('eventsAdmin.envelope')} lines={text.split('\n')} className="max-h-72" />
        <Related event={event} />
      </div>
    </Modal>
  );
}
