import { useMemo, useState } from 'react';
import { Badge, ChoiceSelect, SearchBox, DataTable, EmptyState, ErrorState, Pagination, Select, SkeletonTable, useApi, useAsync, useClampPage, useLiveReload, useQueryPaging } from '@qodalis/console-kit';
import { CHANNELS, MESSAGE_STATUSES, STATUS_EVENT, getMessages, type MessageSummary } from './api';
import { STATUS_VARIANT, fromDate } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import StatsTiles from './StatsTiles';
import { BUTTON, INPUT, LIVE_DELAY, MobileMeta, Toolbar, Trunc } from './ui';

export type Go = (patch: Record<string, string | undefined>) => void;
const FILTERS = ['status', 'channel', 'to', 'template', 'tag', 'since', 'until'] as const;
const NONE = '—';

/** The delivery log: filters in the URL, paged by the server, live while messages change status; the tiles on top. */
export default function LogTab({ params, go }: { params: URLSearchParams; go: Go }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const filters = useMemo(() => Object.fromEntries(FILTERS.map(k => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>, [params]);
  const key = JSON.stringify(filters);
  const paging = useQueryPaging();
  const [open, setOpen] = useState(false);
  const list = useAsync(
    () => getMessages(api, { ...filters, since: fromDate(filters.since), until: fromDate(filters.until, true), page: paging.page + 1, size: paging.pageSize }),
    [api, key, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  useLiveReload(STATUS_EVENT, list.refresh, { delay: LIVE_DELAY });
  const set = (k: (typeof FILTERS)[number], v: string) => go({ [k]: v || undefined });
  const filtered = FILTERS.some(k => filters[k]);
  const active = FILTERS.filter(k => filters[k]).length;
  const toggle = (
    <button type="button" className={`${BUTTON} sm:hidden`} aria-expanded={open} onClick={() => setOpen(o => !o)}>
      {t('messaging.filter.toggle')}{active > 0 ? ` (${active})` : ''}
    </button>
  );
  const rows = list.data?.items ?? [];

  return (
    <div className="space-y-4">
      <StatsTiles />
      <div className="space-y-3">
        <Toolbar>
          {toggle}
          <div className={`${open ? 'flex' : 'hidden'} sm:flex flex-wrap items-center gap-2 w-full sm:w-auto`}>
            <Select<string> label={t('messaging.filter.status')} placeholder={t('messaging.filter.status')} value={filters.status || null} onChange={v => set('status', v)} onClear={() => set('status', '')}
              options={MESSAGE_STATUSES.map(s => ({ value: s, label: t(`messaging.status.${s}` as MessageKey) }))} />
            <Select<string> label={t('messaging.filter.channel')} placeholder={t('messaging.filter.channel')} value={filters.channel || null} onChange={v => set('channel', v)} onClear={() => set('channel', '')}
              options={CHANNELS.map(c => ({ value: c, label: t(`messaging.channel.${c}` as MessageKey) }))} />
            <SearchBox value={filters.to} onApply={v => set('to', v.trim())} label={t('messaging.filter.to')} className="sm:!w-44" />
            {/* The templates the server has (server search); without the provider the search box stays */}
            <ChoiceSelect provider="messaging.templates" size="sm" width="responsive" allowCustom fallbackToText label={t('messaging.filter.template')} placeholder={t('messaging.filter.template')} value={filters.template} onChange={v => set('template', v.trim())}
              textInput={<SearchBox value={filters.template} onApply={v => set('template', v.trim())} label={t('messaging.filter.template')} className="sm:!w-44" />} />
            <SearchBox value={filters.tag} onApply={v => set('tag', v.trim())} label={t('messaging.filter.tag')} className="sm:!w-28" />
            <input type="date" aria-label={t('messaging.filter.since')} value={filters.since} onChange={e => set('since', e.target.value)} className={`${INPUT} sm:w-40`} />
            <input type="date" aria-label={t('messaging.filter.until')} value={filters.until} onChange={e => set('until', e.target.value)} className={`${INPUT} sm:w-40`} />
            {filtered && <button type="button" className={BUTTON} onClick={() => go(Object.fromEntries(FILTERS.map(k => [k, undefined])))}>{t('messaging.filter.clear')}</button>}
          </div>
        </Toolbar>

        {list.loading && !list.data ? (
          <SkeletonTable rows={5} columns={5} label={t('messaging.loading')} />
        ) : !list.data ? (
          <ErrorState title={t('messaging.log.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : (
          <>
            <DataTable
              data={rows}
              keyExtractor={m => m.id}
              onRowClick={(m: MessageSummary) => go({ message: m.id })}
              emptyMessage={<EmptyState message={filtered ? t('messaging.log.noMatch') : t('messaging.log.empty')} />}
              columns={[
                {
                  key: 'to',
                  header: t('messaging.col.to'),
                  render: m => (
                    <div className="min-w-0">
                      <Trunc text={m.to[0] ?? NONE} className="font-medium text-heading" max="max-w-[14rem] sm:max-w-[16rem]" />
                      <Trunc text={m.subject || m.template || NONE} className="text-xs text-subtle" max="max-w-[14rem] sm:max-w-[16rem]" />
                      <MobileMeta>
                        <Badge variant={STATUS_VARIANT[m.status] ?? 'neutral'}>{t(`messaging.status.${m.status}` as MessageKey)}</Badge>
                        <span>{m.createdAt ? formatDate(m.createdAt) : NONE}</span>
                      </MobileMeta>
                    </div>
                  ),
                },
                { key: 'status', header: t('messaging.col.status'), className: 'hidden sm:table-cell', render: m => <Badge variant={STATUS_VARIANT[m.status] ?? 'neutral'}>{t(`messaging.status.${m.status}` as MessageKey)}</Badge> },
                { key: 'channel', header: t('messaging.col.channel'), className: 'hidden md:table-cell', render: m => <span className="text-xs text-muted">{t(`messaging.channel.${m.channel}` as MessageKey)}</span> },
                { key: 'template', header: t('messaging.col.template'), className: 'hidden lg:table-cell', render: m => <Trunc text={m.template || NONE} className="text-xs text-muted font-mono" max="max-w-[12rem]" /> },
                { key: 'provider', header: t('messaging.col.provider'), className: 'hidden lg:table-cell', render: m => <span className="text-xs text-muted">{m.provider || NONE}</span> },
                { key: 'attempts', header: t('messaging.col.attempts'), className: 'hidden xl:table-cell', render: m => <span className="text-xs text-muted">{m.attempts}</span> },
                { key: 'created', header: t('messaging.col.created'), className: 'hidden sm:table-cell', render: m => <span className="text-xs text-muted whitespace-nowrap">{m.createdAt ? formatDate(m.createdAt) : NONE}</span> },
              ]}
            />
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
    </div>
  );
}
