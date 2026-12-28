import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChoiceSelect, EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import { consoleKitApi } from '../../api/kitApi';
import { getEventHistory, type HistoryEvent } from '../../api/events';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';
import SourceName from './SourceName';
import { eventVariant } from './eventSummary';
import { EventDetail } from './eventParts';
import { fromHistory, type DetailEvent } from './eventModel';

/** The server's recent events (the last 1,000 of this copy), filtered by type pattern, text and correlation id, paged; a row opens the event. */
export default function HistoryTab() {
  const { t, formatDate } = useI18n();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging({ prefix: 'history' });
  const type = params.get('htype') ?? '';
  const q = params.get('hq') ?? '';
  const correlation = params.get('hcorr') ?? '';
  const [open, setOpen] = useState<DetailEvent | null>(null);
  const set = (patch: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete('historypage');
    return next;
  }, { replace: true });
  const list = useApi(() => getEventHistory({ page: paging.page + 1, size: paging.pageSize, type, q, correlationId: correlation }), [paging.page, paging.pageSize, type, q, correlation]);
  useClampSearchPage(paging, list.data?.total);
  const filtered = !!(type || q || correlation);
  return (
    <div className="space-y-3">
      <p className="text-xs text-subtle">{t('eventsAdmin.historyNote')}</p>
      <div className="flex flex-wrap items-center gap-2">
        {/* The event types the caller may see, searched on the server; a pattern can be typed; a server without the route keeps the search box */}
        <ChoiceSelect
          api={consoleKitApi} provider="event-types" allowCustom fallbackToText size="sm" width="responsive"
          label={t('eventsAdmin.historyType')} placeholder={t('eventsAdmin.historyType')}
          value={type} onChange={v => set({ htype: v })}
          textInput={<SearchBox value={type} onApply={v => set({ htype: v })} label={t('eventsAdmin.historyType')} />}
        />
        <SearchBox value={q} onApply={v => set({ hq: v })} label={t('eventsAdmin.historyText')} />
        <SearchBox value={correlation} onApply={v => set({ hcorr: v })} label={t('eventsAdmin.correlation')} />
      </div>
      {list.loading && !list.data ? (
        <SkeletonTable rows={6} columns={4} />
      ) : !list.data ? (
        <ErrorState title={t('eventsAdmin.historyFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={e => e.id}
            onRowClick={e => setOpen(fromHistory(e))}
            emptyMessage={<EmptyState message={filtered ? t('eventsAdmin.historyNoMatch') : t('eventsAdmin.historyEmpty')} />}
            columns={[
              { key: 'time', header: t('eventsAdmin.colTime'), className: 'whitespace-nowrap', render: (e: HistoryEvent) => <span className="text-xs text-muted">{formatDate(e.timestamp, { timeStyle: 'medium', dateStyle: 'short' })}</span> },
              { key: 'type', header: t('eventsAdmin.colType'), render: (e: HistoryEvent) => <button type="button" onClick={ev => { ev.stopPropagation(); setOpen(fromHistory(e)); }} className="text-left"><Badge variant={eventVariant(e.type)}>{e.type}</Badge></button> },
              { key: 'source', header: t('eventsAdmin.colSource'), className: 'hidden sm:table-cell', render: (e: HistoryEvent) => <SourceName name={e.source} className="font-mono text-xs text-muted" /> },
              { key: 'corr', header: t('eventsAdmin.correlation'), className: 'hidden lg:table-cell', render: (e: HistoryEvent) => <span className="font-mono text-[11px] text-subtle">{e.correlationId ?? ''}</span> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {open && <EventDetail event={open} onClose={() => setOpen(null)} from="history" />}
    </div>
  );
}
