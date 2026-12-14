import { useEffect, useMemo, useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Pagination, Select, SkeletonTable, errorText, useAsync, useApi, useConfirm, useConsole, useClampPage, useQueryPaging } from '@qodalis/console-kit';
import { ARTICLE_KINDS, ARTICLE_STATUSES, bulkArticles, getAllCategories, getAllSources, getArticles, getStats, type ArticleSummary, type BulkArticleAction } from './api';
import { bulkArticleActions, categoryTree, statusTone, type Abilities } from './contentView';
import { useI18n, type MessageKey } from './i18n';
import { ACTIONS_COL, BUTTON, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, SelectCheckbox, Toolbar, Trunc, useWide } from './ui';

export type Go = (patch: Record<string, string | undefined>) => void;

const SORTS = ['-updatedAt', 'updatedAt', '-publishedAt', 'publishedAt', 'title'] as const;
const FILTER_KEYS = ['status', 'kind', 'language', 'category', 'tag', 'source', 'q', 'sort'] as const;
const NONE = '—';

/** A search box that applies its text to the page's query 300 ms after typing stops. */
function SearchInput({ value, onApply, label, placeholder, className = 'sm:w-56' }: { value: string; onApply: (value: string) => void; label: string; placeholder: string; className?: string }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onApply(text), 300);
    return () => clearTimeout(timer);
  }, [text, value, onApply]);
  return <input type="search" aria-label={label} placeholder={placeholder} value={text} onChange={e => setText(e.target.value)} className={`${INPUT} ${className}`} autoComplete="off" />;
}

/**
 * The Articles tab: the list with its filters in the URL (`?status=`, `?kind=`, `?language=`, `?category=`, `?tag=`,
 * `?source=`, `?q=`, `?sort=`), paged by the server, with bulk actions on the ticked rows.
 */
export default function ArticlesTab({ params, go, can, onChanged }: { params: URLSearchParams; go: Go; can: Abilities; onChanged?: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>, [params]);
  const filterKey = JSON.stringify(filters);
  const paging = useQueryPaging();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const wide = useWide();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const stats = useAsync(() => getStats(api), [api]);
  const categories = useAsync(() => getAllCategories(api), [api]);
  const sources = useAsync(async () => (can.sources ? await getAllSources(api) : []), [api, can.sources]);
  const list = useAsync(
    () => getArticles(api, { ...filters, sort: filters.sort || '-updatedAt', page: paging.page + 1, size: paging.pageSize }),
    [api, filterKey, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  const [pickedFor, setPickedFor] = useState(filterKey);
  if (pickedFor !== filterKey) {
    setPickedFor(filterKey);
    setPicked(new Set());
  }

  const set = (key: (typeof FILTER_KEYS)[number], value: string) => go({ [key]: value || undefined });
  const rows = list.data?.items ?? [];
  const tree = useMemo(() => categoryTree(categories.data ?? []), [categories.data]);
  const categoryName = (id: string) => categories.data?.find(c => c.id === id)?.name ?? id;
  const sourceName = (id: string | null) => (id ? sources.data?.find(s => s.id === id)?.name ?? id : '');
  const actions = bulkArticleActions(can);
  const filtered = FILTER_KEYS.some(k => k !== 'sort' && filters[k]);
  /** Filters other than the search, which stays visible: the count on a phone's Filters button. */
  const activeFilters = FILTER_KEYS.filter(k => k !== 'q' && filters[k]).length;
  const toggle = (id: string, on: boolean) => setPicked(prev => {
    const next = new Set(prev);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  const allOnPage = rows.length > 0 && rows.every(r => picked.has(r.id));

  const run = (action: BulkArticleAction) => {
    const ids = [...picked];
    const go = async () => {
      setBusy(true);
      try {
        const { updated } = await bulkArticles(api, ids, action);
        notify(t('content.bulk.done', { count: updated }), 'success');
        setPicked(new Set());
        list.refresh();
        stats.refresh();
        onChanged?.();
      } catch (err) {
        notify(errorText(err), 'error');
        throw err;
      } finally {
        setBusy(false);
      }
    };
    if (action !== 'delete' && action !== 'hide') return void go();
    void confirm({
      title: t('content.bulk.confirmTitle', { action: t(`content.bulk.${action}` as MessageKey), count: ids.length }),
      message: t(action === 'delete' ? 'content.bulk.deleteMessage' : 'content.bulk.hideMessage'),
      confirmLabel: t(`content.bulk.${action}` as MessageKey),
      tone: action === 'delete' ? 'danger' : 'default',
      onConfirm: go,
    });
  };

  const counts = stats.data?.articles ?? {};
  const edit = (a: ArticleSummary) => go({ article: a.id });

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.write && <button type="button" className={PRIMARY_BUTTON} onClick={() => go({ article: 'new' })}>{t('content.articles.new')}</button>}
        <SearchInput value={filters.q} onApply={v => set('q', v)} label={t('content.filter.search')} placeholder={t('content.filter.search')} />
        {!wide && (
          <button type="button" className={BUTTON} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(o => !o)}>
            {t('content.filter.toggle')}{activeFilters > 0 ? ` (${activeFilters})` : ''}
          </button>
        )}
        {(wide || filtersOpen) && (
          <>
          <Select<string> label={t('content.filter.status')} placeholder={t('content.filter.status')} value={filters.status || null} onChange={v => set('status', v)} onClear={() => set('status', '')}
            options={ARTICLE_STATUSES.map(s => ({ value: s, label: `${t(`content.status.${s}` as MessageKey)}${counts[s] !== undefined ? ` (${counts[s]})` : ''}` }))} />
          <Select<string> label={t('content.filter.kind')} placeholder={t('content.filter.kind')} value={filters.kind || null} onChange={v => set('kind', v)} onClear={() => set('kind', '')}
            options={ARTICLE_KINDS.map(k => ({ value: k, label: t(`content.kind.${k}` as MessageKey) }))} />
          {tree.length > 0 && (
            <Select<string> label={t('content.filter.category')} placeholder={t('content.filter.category')} value={filters.category || null} onChange={v => set('category', v)} onClear={() => set('category', '')}
              options={tree.map(({ category, depth }) => ({ value: category.id, label: `${'– '.repeat(depth)}${category.name}` }))} />
          )}
          {(sources.data?.length ?? 0) > 0 && (
            <Select<string> label={t('content.filter.source')} placeholder={t('content.filter.source')} value={filters.source || null} onChange={v => set('source', v)} onClear={() => set('source', '')}
              options={(sources.data ?? []).map(s => ({ value: s.id, label: s.name }))} />
          )}
          <SearchInput value={filters.language} onApply={v => set('language', v.trim())} label={t('content.filter.language')} placeholder={t('content.filter.language')} className="sm:w-24" />
          <SearchInput value={filters.tag} onApply={v => set('tag', v.trim())} label={t('content.filter.tag')} placeholder={t('content.filter.tag')} className="sm:w-28" />
          <Select<string> label={t('content.filter.sort')} value={filters.sort || '-updatedAt'} onChange={v => set('sort', v === '-updatedAt' ? '' : v)}
            options={SORTS.map(s => ({ value: s, label: t(`content.sort.${s}` as MessageKey) }))} />
          {filtered && <button type="button" className={BUTTON} onClick={() => go(Object.fromEntries(FILTER_KEYS.map(k => [k, undefined])))}>{t('content.filter.clear')}</button>}
          </>
        )}
      </Toolbar>

      {picked.size > 0 && (
        <div role="toolbar" aria-label={t('content.bulk.label')} className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-control border border-border">
          <span className="text-xs text-heading font-medium">{t('content.bulk.selected', { count: picked.size })}</span>
          {actions.map(action => (
            <button key={action} type="button" className={BUTTON} disabled={busy} onClick={() => run(action)}>{t(`content.bulk.${action}` as MessageKey)}</button>
          ))}
          <button type="button" className={`${BUTTON} ml-auto`} onClick={() => setPicked(new Set())}>{t('content.bulk.clear')}</button>
        </div>
      )}

      {list.loading && !list.data ? (
        <SkeletonTable rows={5} columns={5} label={t('content.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('content.articles.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={rows}
            keyExtractor={a => a.id}
            onRowClick={edit}
            emptyMessage={<EmptyState message={filtered ? t('content.articles.noMatch') : t('content.articles.empty')} />}
            columns={[
              {
                key: 'select',
                header: t('content.bulk.selectAll'),
                headerContent: actions.length > 0 ? (
                  <SelectCheckbox label={t('content.bulk.selectAll')} checked={allOnPage} indeterminate={picked.size > 0} onChange={on => setPicked(on ? new Set(rows.map(r => r.id)) : new Set())} />
                ) : undefined,
                className: 'w-px',
                render: a => (actions.length > 0 ? <SelectCheckbox label={t('content.bulk.select', { title: a.title })} checked={picked.has(a.id)} onChange={on => toggle(a.id, on)} /> : null),
              },
              {
                key: 'title',
                header: t('content.col.title'),
                render: a => (
                  <div className="min-w-0">
                    <Trunc text={a.title} className="font-medium text-heading" max="max-w-[16rem] sm:max-w-[22rem] xl:max-w-[32rem]" />
                    <div className="text-xs text-subtle font-mono truncate max-w-[16rem] sm:max-w-[22rem]">{a.slug}</div>
                    <MobileMeta>
                      <Badge variant={statusTone(a)}>{t(`content.status.${a.status}` as MessageKey)}</Badge>
                      {a.kind === 'link' && <Badge variant="info">{t('content.kind.link')}</Badge>}
                      <span>{a.updatedAt ? formatDate(a.updatedAt) : NONE}</span>
                    </MobileMeta>
                  </div>
                ),
              },
              {
                key: 'status',
                header: t('content.col.status'),
                className: 'hidden sm:table-cell',
                render: a => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={statusTone(a)}>{t(`content.status.${a.status}` as MessageKey)}</Badge>
                    {a.kind === 'link' && <Badge variant="info">{t('content.kind.link')}</Badge>}
                    {a.status === 'scheduled' && a.publishAt && <span className="text-xs text-muted whitespace-nowrap">{formatDate(a.publishAt)}</span>}
                  </div>
                ),
              },
              { key: 'language', header: t('content.col.language'), className: 'hidden md:table-cell', render: a => <span className="text-xs text-muted">{a.language || NONE}</span> },
              {
                key: 'source',
                header: t('content.col.source'),
                className: 'hidden lg:table-cell',
                render: a => <Trunc text={a.sourceId ? sourceName(a.sourceId) : a.categories.map(categoryName).join(', ') || NONE} className="text-xs text-muted" max="max-w-[10rem]" />,
              },
              { key: 'comments', header: t('content.col.comments'), className: 'hidden md:table-cell', render: a => <span className="text-xs text-muted">{a.commentCount}</span> },
              { key: 'updated', header: t('content.col.updated'), className: 'hidden lg:table-cell', render: a => <span className="text-xs text-muted whitespace-nowrap">{a.updatedAt ? formatDate(a.updatedAt) : NONE}</span> },
              {
                key: 'actions',
                header: '',
                className: ACTIONS_COL,
                render: a => (
                  <RowActions
                    label={t('content.actionsFor', { title: a.title })}
                    items={[{ key: 'edit', label: can.write ? t('content.edit') : t('content.open'), ariaLabel: `${can.write ? t('content.edit') : t('content.open')} ${a.title}`, onClick: () => edit(a) }]}
                  />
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
