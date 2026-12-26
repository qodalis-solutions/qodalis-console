import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { EmptyState, ErrorState, Pagination, SkeletonTable } from '@qodalis/console-kit';
import DataTable from '../../../components/DataTable';
import MonoPanel from '../../../components/MonoPanel';
import { useConfirm } from '../../../components/useConfirm';
import { cancelScheduled, errorParts, getScheduledOrNull, typePath, type ScheduledEvent } from '../../../api/events';
import { useExtensions } from '../../../context/ExtensionsContext';
import { useApi } from '../../../hooks/useApi';
import { useLiveReload } from '../../../hooks/useLiveReload';
import { useClampSearchPage, useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import SourceName from '../SourceName';
import { refusalText } from './model';

const BUTTON = 'px-2.5 py-1 text-xs rounded-lg bg-control hover:bg-control-hover text-error transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** A clock that ticks every `ms`, so "in 4 minutes" stays right. */
function useTick(ms = 15000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick(n => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/**
 * The events that wait for their time (`GET /scheduled`, `events:admin`): type (opens its page), due (relative and exact), requested at, source and,
 * when the server sends it, the data; Cancel (`events:operate`) after a confirmation. With `type` it lists that type's only (on its page) and, where the
 * server has no delayed events (404, 409 `not_supported`), shows nothing; without it a page of its own says so.
 */
export default function ScheduledList({ type, refreshKey }: { type?: string; /** Changes when the page around has news (a poll, a publish): the list is read again. */ refreshKey?: number }) {
  const { t, formatDate, formatRelative } = useI18n();
  const { hasPermission } = useExtensions();
  const canOperate = hasPermission('events:operate');
  const canAdmin = hasPermission('events:admin');
  const { confirm, dialog } = useConfirm();
  const paging = useSearchPaging({ prefix: 'sched', sizes: [10, 25, 50, 100] });
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useTick();
  const list = useApi(() => (canAdmin ? getScheduledOrNull({ page: paging.page + 1, size: paging.pageSize, type }) : Promise.resolve(null)).then(answer => ({ answer })), [paging.page, paging.pageSize, type, canAdmin]);
  useClampSearchPage(paging, list.data?.answer?.total);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    list.refresh();
    // `list.refresh` changes on every render: the key decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  // A released event is no longer waiting
  useLiveReload('events:*', list.refresh);

  // Listing them needs `events:admin` (an administrator sees every scheduled event)
  if (!canAdmin) return type ? null : <p className="text-xs text-muted">{t('eventsQueues.scheduledNeedsAdmin')}</p>;
  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={5} />;
  if (!list.data) return <ErrorState title={t('eventsQueues.scheduledFailed')} error={list.error} onRetry={list.refetch} />;
  if (list.data.answer === null) return type ? null : <p className="text-xs text-muted">{t('eventsQueues.scheduledFailed')}</p>;
  const page = list.data.answer;
  if (type && page.total === 0) return null;

  const cancel = async (e: ScheduledEvent) => {
    const when = formatDate(e.notBefore, { dateStyle: 'medium', timeStyle: 'medium' });
    const ok = await confirm({ title: t('eventsQueues.cancelTitle'), message: t('eventsQueues.cancelBody', { type: e.type, when }), confirmLabel: t('eventsQueues.cancelEvent'), cancelLabel: t('eventsQueues.cancelKeep'), tone: 'danger' });
    if (!ok) return;
    setBusy(e.id);
    try {
      await cancelScheduled(e.id);
      setNote({ text: t('eventsQueues.cancelledDone') });
    } catch (err) {
      setNote(errorParts(err).code === 'unknown_scheduled' ? { text: t('eventsQueues.cancelGone') } : { text: refusalText(err, t as never), error: true });
    } finally {
      setBusy(null);
      list.refresh();
    }
  };

  return (
    <section aria-label={t(type ? 'eventsQueues.scheduledOfType' : 'eventsQueues.scheduledTitle')} className="space-y-3">
      {type && <h3 className="text-sm font-semibold text-heading">{t('eventsQueues.scheduledOfType')}</h3>}
      {note && <div role={note.error ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${note.error ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{note.text}</div>}
      <DataTable<ScheduledEvent>
        data={page.items}
        keyExtractor={e => e.id}
        emptyMessage={<EmptyState message={t('eventsQueues.scheduledEmpty')} />}
        columns={[
          ...(type ? [] : [{ key: 'type', header: t('eventsQueues.colType'), render: (e: ScheduledEvent) => <Link to={typePath(e.type, 'queues')} className="font-mono text-xs text-accent hover:underline break-all">{e.type}</Link> }]),
          { key: 'due', header: t('eventsQueues.colDue'), className: 'whitespace-nowrap', render: (e: ScheduledEvent) => (
            <div><div className="text-xs text-heading">{Date.parse(e.notBefore) <= Date.now() ? t('eventsQueues.dueNow') : formatRelative(e.notBefore)}</div><div className="text-[11px] text-subtle">{formatDate(e.notBefore, { dateStyle: 'medium', timeStyle: 'medium' })}</div></div>
          ) },
          { key: 'requested', header: t('eventsQueues.colRequested'), className: 'hidden sm:table-cell whitespace-nowrap', render: (e: ScheduledEvent) => <span className="text-xs text-muted">{formatDate(e.requestedAt, { dateStyle: 'medium', timeStyle: 'medium' })}</span> },
          { key: 'source', header: t('eventsQueues.colSource'), className: 'hidden md:table-cell', render: (e: ScheduledEvent) => <SourceName name={e.source} className="text-xs text-muted" /> },
          ...(page.items.some(e => e.data !== undefined) ? [{ key: 'data', header: t('eventsQueues.colData'), className: 'hidden lg:table-cell', render: (e: ScheduledEvent) => (e.data === undefined ? <span className="text-xs text-subtle">—</span> : <MonoPanel lines={(JSON.stringify(e.data, null, 2) ?? '').split('\n')} className="max-h-24 min-w-[12rem]" />) }] : []),
          ...(canOperate ? [{ key: 'cancel', header: '', className: 'w-px whitespace-nowrap', render: (e: ScheduledEvent) => <button type="button" className={BUTTON} disabled={busy === e.id} aria-label={t('eventsQueues.cancelEventOf', { type: e.type })} onClick={() => void cancel(e)}>{t('eventsQueues.cancelEvent')}</button> }] : []),
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={page.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {dialog}
    </section>
  );
}
