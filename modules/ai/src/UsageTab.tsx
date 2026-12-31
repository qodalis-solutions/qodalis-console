import { useMemo } from 'react';
import { DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, pageSlice, useApi, useAsync, useClampPage, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { getUsage, getUsageAll, withMessage, type Totals, type UsageAll, type UsageDay } from './api';
import { useI18n } from './i18n';

type Row = Totals & { key: string; label: string; model?: string };

/** Token columns every usage table has. */
function useTokenColumns(rows: Array<Totals> = []) {
  const { t, formatNumber } = useI18n();
  const withCost = rows.some(r => typeof r.cost === 'number');
  return [
    { key: 'input', header: t('col.input'), className: 'text-right', render: (r: Totals) => <span className="tabular-nums">{formatNumber(r.input)}</span> },
    { key: 'output', header: t('col.output'), className: 'text-right', render: (r: Totals) => <span className="tabular-nums">{formatNumber(r.output)}</span> },
    { key: 'billable', header: t('col.billable'), className: 'text-right', render: (r: Totals) => <span className="tabular-nums">{formatNumber(r.billable)}</span> },
    ...(withCost ? [{ key: 'cost', header: t('col.cost'), className: 'text-right', render: (r: Totals) => <span className="tabular-nums">{typeof r.cost === 'number' ? formatNumber(r.cost, { maximumFractionDigits: 4 }) : ''}</span> }] : []),
  ];
}

/** A table the server did not page (a handful of rows by day or by model): paged here, with the pager in the URL under `prefix`. */
function LocalTable({ prefix, rows, label, extra }: { prefix: string; rows: Row[]; label: string; extra?: boolean }) {
  const { t } = useI18n();
  const paging = useQueryPaging({ prefix });
  const tokens = useTokenColumns(rows);
  useClampPage(paging, rows.length);
  const columns = [{ key: 'label', header: label, render: (r: Row) => <span className="text-sm">{r.label}</span> }, ...tokens];
  void extra;
  return (
    <div className="space-y-2">
      {rows.length === 0 ? <EmptyState className="rounded-xl border border-border bg-surface" message={t('usage.none')} /> : <DataTable columns={columns} data={pageSlice(rows, paging.page, paging.pageSize)} keyExtractor={r => r.key} />}
      <Pagination page={paging.page} pageSize={paging.pageSize} total={rows.length} onPage={paging.setPage} onPageSize={paging.setPageSize} />
    </div>
  );
}

/** Everyone's usage, for `ai:audit`: by person (paged by the server), by day and, for `ai:admin`, by model. */
function Everyone() {
  const { t } = useI18n();
  const api = useApi();
  const paging = useQueryPaging({ prefix: 'p' });
  const { data, loading, error, refetch } = useAsync<UsageAll>(() => withMessage(getUsageAll(api, { page: paging.page + 1, size: paging.pageSize })), [api, paging.page, paging.pageSize]);
  useClampPage(paging, data?.total);
  const byDay = useMemo(() => (data?.byDay ?? []).map((d): Row => ({ ...d, key: d.day, label: d.day })), [data]);
  const byModel = useMemo(() => (data?.byModel ?? []).map((m): Row => ({ ...m, key: m.model, label: m.model })), [data]);
  const people = (data?.items ?? []).map((p, i) => ({ ...p, key: String(p.userId ?? p.userName ?? i), label: String(p.userName ?? p.userId ?? '') }));
  const tokens = useTokenColumns(people);
  const columns = [{ key: 'person', header: t('col.person'), render: (r: (typeof people)[number]) => <span className="text-sm">{r.label}</span> }, ...tokens];
  return (
    <section aria-labelledby="ai-usage-all" className="space-y-4">
      <h3 id="ai-usage-all" className="text-sm font-semibold text-heading">{t('usage.everyone')}</h3>
      {loading && !data && <SkeletonTable rows={3} columns={4} label={t('usage.loading')} />}
      {error && <ErrorState title={error} onRetry={refetch} />}
      {data && (
        <>
          <div className="space-y-2">
            <h4 className="text-xs font-medium text-muted">{t('usage.byPerson')}</h4>
            {people.length === 0 ? <EmptyState className="rounded-xl border border-border bg-surface" message={t('usage.none')} /> : <DataTable columns={columns} data={people} keyExtractor={r => r.key} />}
            <Pagination page={paging.page} pageSize={paging.pageSize} total={data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </div>
          <div className="space-y-2">
            <h4 className="text-xs font-medium text-muted">{t('usage.byDay')}</h4>
            <LocalTable prefix="d" rows={byDay} label={t('col.day')} />
          </div>
          {data.byModel && (
            <div className="space-y-2">
              <h4 className="text-xs font-medium text-muted">{t('usage.byModel')}</h4>
              <LocalTable prefix="m" rows={byModel} label={t('col.model')} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** The person's own usage by day (paged by the server; a model column only when the server sent model ids, which only `ai:admin` gets) and, with `ai:audit`, everyone's. */
export default function UsageTab() {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  const paging = useQueryPaging({ prefix: 'u' });
  const { data, loading, error, refetch } = useAsync(() => withMessage(getUsage(api, { page: paging.page + 1, size: paging.pageSize })), [api, paging.page, paging.pageSize]);
  useClampPage(paging, data?.total);
  const items = data?.items ?? [];
  const tokens = useTokenColumns(items);
  const withModel = items.some(i => i.model);
  const columns = [
    { key: 'day', header: t('col.day'), render: (r: UsageDay) => <span className="text-sm">{r.day}</span> },
    ...(withModel ? [{ key: 'model', header: t('col.model'), render: (r: UsageDay) => <span className="text-xs text-muted">{r.model}</span> }] : []),
    ...tokens,
  ];
  return (
    <div className="space-y-6 p-4 sm:p-6">
      <section aria-labelledby="ai-usage-mine" className="space-y-2">
        <h3 id="ai-usage-mine" className="text-sm font-semibold text-heading">{t('usage.mine')}</h3>
        <p className="text-xs text-subtle">{t('usage.hint')}</p>
        {loading && !data && <SkeletonTable rows={3} columns={columns.length} label={t('usage.loading')} />}
        {error && <ErrorState title={error} onRetry={refetch} />}
        {data && items.length === 0 && !error && <EmptyState className="rounded-xl border border-border bg-surface" message={t('usage.none')} />}
        {data && items.length > 0 && <DataTable columns={columns} data={items} keyExtractor={r => `${r.day}/${r.model ?? ''}`} />}
        {data && <Pagination page={paging.page} pageSize={paging.pageSize} total={data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />}
      </section>
      {hasPermission('ai:audit') && <Everyone />}
    </div>
  );
}
