import { useState } from 'react';
import { Link } from 'react-router';
import { SkeletonText } from '@qodalis/console-kit';
import Modal from '../../components/Modal';
import MonoPanel from '../../components/MonoPanel';
import { getEventHistory, type EventAudience, type HistoryEvent } from '../../api/events';
import { useApi } from '../../hooks/useApi';
import { useI18n, type MessageKey } from '../../i18n';

/** The audience of an event type in words ("Signed-in users", "People with jobs:read", …). A server from before audiences says nothing. */
export function audienceText(audience: EventAudience | undefined, t: (key: MessageKey, params?: Record<string, string>) => string): string | null {
  if (audience === undefined) return null;
  if (audience === 'internal') return t('eventsAdmin.audienceInternal');
  if (audience === 'authenticated') return t('eventsAdmin.audienceAuthenticated');
  if (audience.permission && audience.user) return t('eventsAdmin.audiencePermissionUser', { permission: audience.permission });
  if (audience.permission) return t('eventsAdmin.audiencePermission', { permission: audience.permission });
  if (audience.user) return t('eventsAdmin.audienceUser');
  return t('eventsAdmin.audienceInternal');
}

/** An event as the detail view shows it: the envelope of protocol v2. */
export interface DetailEvent {
  id: string;
  type: string;
  time: string;
  source: string;
  correlationId?: string;
  causationId?: string;
  data?: Record<string, unknown>;
}

export const fromHistory = (e: HistoryEvent): DetailEvent => ({ id: e.id, type: e.type, time: e.timestamp, source: e.source, correlationId: e.correlationId, causationId: e.causationId, data: e.data });

/** The events of a chain in time order, each with its depth by causation (an event whose cause is not in the list is a root). */
export function chainOf(events: readonly HistoryEvent[]): { event: HistoryEvent; depth: number }[] {
  const byId = new Map(events.map(e => [e.id, e]));
  const depthOf = (e: HistoryEvent, seen = new Set<string>()): number => {
    const cause = e.causationId ? byId.get(e.causationId) : undefined;
    if (!cause || seen.has(e.id)) return 0;
    seen.add(e.id);
    return 1 + depthOf(cause, seen);
  };
  return [...events].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).map(event => ({ event, depth: depthOf(event) }));
}

/** The flow run or job the related events belong to, as a path in the Console, when they name one. */
export function ownerLink(events: readonly HistoryEvent[]): { kind: 'run' | 'job'; path: string } | null {
  for (const e of events) {
    const d = e.data ?? {};
    if (e.type.startsWith('flow:run-') && typeof d.runId === 'string') return { kind: 'run', path: `/x/flows/runs?run=${encodeURIComponent(d.runId)}` };
  }
  for (const e of events) {
    const d = e.data ?? {};
    if (e.type.startsWith('job:') && typeof d.jobId === 'string') return { kind: 'job', path: `/x/jobs/${encodeURIComponent(d.jobId)}` };
  }
  return null;
}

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
              <span className="text-subtle">{formatDate(e.timestamp, { timeStyle: 'medium' })}</span> <span className="font-mono">{e.type}</span> <span className="text-muted">{e.source}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** One event: its envelope and data, Copy as JSON and the related events by correlation id. */
export function EventDetail({ event, onClose }: { event: DetailEvent; onClose: () => void }) {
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
          <div><dt className="text-subtle">{t('eventsAdmin.colSource')}</dt><dd className="font-mono text-text">{event.source}</dd></div>
          {event.correlationId && <div><dt className="text-subtle">{t('eventsAdmin.correlation')}</dt><dd className="font-mono text-text break-all">{event.correlationId}</dd></div>}
          {event.causationId && <div><dt className="text-subtle">{t('eventsAdmin.causation')}</dt><dd className="font-mono text-text break-all">{event.causationId}</dd></div>}
        </dl>
        <MonoPanel title={t('eventsAdmin.envelope')} lines={text.split('\n')} className="max-h-72" />
        <Related event={event} />
      </div>
    </Modal>
  );
}
