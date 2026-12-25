import { useState } from 'react';
import { EmptyState, ErrorState, Pagination, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../../components/Badge';
import DataTable from '../../../components/DataTable';
import { getEventHistory, isMissing, type HistoryEvent } from '../../../api/events';
import { useApi } from '../../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import { EventDetail } from '../eventParts';
import { fromHistory, type DetailEvent } from '../eventModel';
import { eventText, eventVariant } from '../eventSummary';
import { flattenEvent } from '../../../context/WebSocketContext';
import SourceName from '../SourceName';
import { Panel } from './ui';

/**
 * The latest events of a type (or of a pattern), newest first, paged in the URL (`evpage`, `evsize`); a row opens the event.
 * A server without history, or a person who may not read it, gets a line saying so. `children`: a note under the title.
 */
export default function RecentEvents({ type, subscriber, title, showType = false, note, refreshKey }: { type?: string; subscriber?: string; title: string; showType?: boolean; note?: string; refreshKey?: number }) {
  const { t, formatDate } = useI18n();
  const paging = useSearchPaging({ prefix: 'ev' });
  const [open, setOpen] = useState<DetailEvent | null>(null);
  const list = useApi(async () => {
    try {
      return await getEventHistory({ page: paging.page + 1, size: paging.pageSize, type, subscriber });
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }, [type, subscriber, paging.page, paging.pageSize, refreshKey]);
  useClampSearchPage(paging, list.data?.total);
  return (
    <Panel title={title}>
      {note && <p className="text-xs text-muted">{note}</p>}
      {list.loading && !list.data && list.data !== null ? (
        <SkeletonTable rows={4} columns={4} plain />
      ) : list.error && list.data === null && !list.loading ? (
        <ErrorState compact title={t('eventsStats.recentFailed')} error={list.error} onRetry={list.refetch} />
      ) : list.data === null ? (
        <EmptyState message={t('eventsStats.recentUnavailable')} />
      ) : (
        <>
          <DataTable<HistoryEvent>
            plain
            data={list.data.items}
            keyExtractor={e => e.id}
            onRowClick={e => setOpen(fromHistory(e))}
            emptyMessage={<EmptyState message={t('eventsStats.recentEmpty')} />}
            columns={[
              { key: 'time', header: t('eventsAdmin.colTime'), className: 'whitespace-nowrap', render: e => <span className="text-xs text-muted">{formatDate(e.timestamp, { timeStyle: 'medium', dateStyle: 'short' })}</span> },
              ...(showType ? [{ key: 'type', header: t('eventsAdmin.colType'), render: (e: HistoryEvent) => <Badge variant={eventVariant(e.type)}>{e.type}</Badge> }] : []),
              { key: 'source', header: t('eventsAdmin.colSource'), className: 'hidden sm:table-cell', render: e => <SourceName name={e.source} className="font-mono text-xs text-muted" /> },
              { key: 'data', header: t('eventsAdmin.colData'), render: e => <span className="text-xs text-text break-all line-clamp-2 font-mono">{eventText(flattenEvent({ id: e.id, type: e.type, time: e.timestamp, source: e.source, data: e.data ?? {} }), t) || JSON.stringify(e.data ?? {})}</span> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {open && <EventDetail event={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
