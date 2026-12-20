import { useRef, useState } from 'react';
import { DataTable, EmptyState, ErrorState, ExtensionLink, Pagination, SearchBox, Select, SkeletonTable, errorText, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { getCategories, getReports, importReport, setFavorite, type DefinitionSource, type ReportSummary } from './api';
import { useI18n } from './i18n';
import type { Abilities } from './reportsView';
import { OriginBadge } from './SourcesPanel';
import { BUTTON, MobileMeta, PRIMARY_BUTTON, Toolbar, Trunc } from './ui';

export type Go = (patch: Record<string, string | undefined>) => void;

const FILTER_KEYS = ['q', 'category', 'favorite', 'origin'] as const;
const NONE = '—';

/** The reports list: search, category, favorites and origin in the URL, paged by the server; New and Import JSON. */
export default function ListPage({ params, go, can, open, onChanged, sources = null }: { params: URLSearchParams; go: Go; can: Abilities; open: (to: string) => void; onChanged?: () => void; sources?: DefinitionSource[] | null }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const filters = Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>;
  const filterKey = JSON.stringify(filters);
  const paging = useQueryPaging();
  const categories = useAsync(() => getCategories(api), [api]);
  const list = useAsync(
    () => getReports(api, { q: filters.q, category: filters.category, origin: filters.origin, favorite: filters.favorite === 'true', page: paging.page + 1, size: paging.pageSize }),
    [api, filterKey, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  const file = useRef<HTMLInputElement>(null);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});

  const originOptions = [
    ...(sources ?? []).map(src => ({ value: src.id, label: t('reports.origin.from', { source: src.title }) })),
    { value: 'code', label: t('reports.origin.code') },
    { value: 'ui', label: sources ? t('reports.origin.console') : t('reports.origin.ui') },
  ];
  const set = (key: (typeof FILTER_KEYS)[number], value: string) => go({ [key]: value || undefined });
  const filtered = FILTER_KEYS.some(k => filters[k]);
  const isFavorite = (r: ReportSummary) => favorites[r.id] ?? !!r.favorite;

  const toggleFavorite = async (r: ReportSummary) => {
    const next = !isFavorite(r);
    setFavorites(prev => ({ ...prev, [r.id]: next }));
    try {
      await setFavorite(api, r.id, next);
      if (filters.favorite === 'true') list.refresh();
    } catch (err) {
      setFavorites(prev => ({ ...prev, [r.id]: !next }));
      notify(errorText(err), 'error');
    }
  };

  const importFile = async (picked: File | undefined) => {
    if (!picked) return;
    let definition: unknown;
    try {
      definition = JSON.parse(await picked.text());
    } catch {
      notify(t('reports.import.invalidJson'), 'error');
      return;
    }
    const send = async (overwrite: boolean) => {
      const imported = await importReport(api, definition, overwrite);
      notify(t('reports.import.done', { title: imported.title }), 'success');
      list.refresh();
      onChanged?.();
    };
    try {
      await send(false);
    } catch (err) {
      const code = (err as { body?: { code?: string } }).body?.code;
      if (code === 'id_taken' || (err as { status?: number }).status === 409) {
        void confirm({
          title: t('reports.import.overwriteTitle'),
          message: t('reports.import.overwriteMessage'),
          confirmLabel: t('reports.import.overwrite'),
          onConfirm: async () => {
            try {
              await send(true);
            } catch (e) {
              notify(errorText(e), 'error');
              throw e;
            }
          },
        });
      } else notify(errorText(err), 'error');
    }
  };

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.write && <button type="button" className={PRIMARY_BUTTON} onClick={() => open('/new')}>{t('reports.new')}</button>}
        {can.write && (
          <>
            <button type="button" className={BUTTON} onClick={() => file.current?.click()}>{t('reports.import')}</button>
            <input ref={file} type="file" accept="application/json,.json" aria-label={t('reports.import')} className="hidden" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
          </>
        )}
        <SearchBox value={filters.q} onApply={v => set('q', v)} label={t('reports.filter.search')} />
        {(categories.data?.length ?? 0) > 0 && (
          <Select<string> label={t('reports.filter.category')} placeholder={t('reports.filter.category')} value={filters.category || null} onChange={v => set('category', v)} onClear={() => set('category', '')} options={(categories.data ?? []).map(c => ({ value: c, label: c }))} />
        )}
        <Select<string> label={t('reports.filter.origin')} placeholder={t('reports.filter.origin')} value={filters.origin || null} onChange={v => set('origin', v)} onClear={() => set('origin', '')} options={originOptions} />
        <button type="button" className={BUTTON} aria-pressed={filters.favorite === 'true'} onClick={() => set('favorite', filters.favorite === 'true' ? '' : 'true')}>{t('reports.filter.favorites')}</button>
        {filtered && <button type="button" className={BUTTON} onClick={() => go(Object.fromEntries(FILTER_KEYS.map(k => [k, undefined])))}>{t('reports.filter.clear')}</button>}
      </Toolbar>

      {list.loading && !list.data ? (
        <SkeletonTable rows={5} columns={4} label={t('reports.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('reports.list.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={r => r.id}
            onRowClick={r => open(`/${encodeURIComponent(r.id)}`)}
            emptyMessage={<EmptyState message={filtered ? t('reports.list.noMatch') : t('reports.list.empty')} />}
            columns={[
              {
                key: 'title',
                header: t('reports.col.title'),
                render: r => (
                  <div className="min-w-0">
                    <ExtensionLink to={`/${encodeURIComponent(r.id)}`} onClick={e => e.stopPropagation()} className="font-medium text-heading hover:underline">
                      {r.icon ? `${r.icon} ` : ''}{r.title}
                    </ExtensionLink>
                    {r.description && <Trunc text={r.description} className="text-xs text-subtle" max="max-w-[16rem] sm:max-w-[26rem] xl:max-w-[40rem]" />}
                    <MobileMeta>
                      {r.category && <span>{r.category}</span>}
                      {r.origin === 'code' && <OriginBadge report={r} sources={sources} />}
                    </MobileMeta>
                  </div>
                ),
              },
              { key: 'category', header: t('reports.col.category'), className: 'hidden sm:table-cell', render: r => <span className="text-xs text-muted">{r.category ?? NONE}</span> },
              { key: 'origin', header: t('reports.col.origin'), className: 'hidden md:table-cell', render: r => <OriginBadge report={r} sources={sources} /> },
              { key: 'updated', header: t('reports.col.updated'), className: 'hidden lg:table-cell', render: r => <span className="text-xs text-muted whitespace-nowrap">{r.updatedAt ? formatDate(r.updatedAt) : NONE}</span> },
              {
                key: 'favorite',
                header: t('reports.col.favorite'),
                className: 'w-px',
                render: r => (
                  <button
                    type="button"
                    aria-pressed={isFavorite(r)}
                    aria-label={`${isFavorite(r) ? t('reports.favorite.remove') : t('reports.favorite.add')}: ${r.title}`}
                    onClick={e => { e.stopPropagation(); void toggleFavorite(r); }}
                    className={`text-base leading-none px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${isFavorite(r) ? 'text-warning' : 'text-subtle hover:text-text'}`}
                  >
                    {isFavorite(r) ? '★' : '☆'}
                  </button>
                ),
              },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {dialog}
    </div>
  );
}
