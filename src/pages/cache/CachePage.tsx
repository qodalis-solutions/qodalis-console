import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable, formatBytes } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import ErrorBoundary from '../../components/ErrorBoundary';
import Modal from '../../components/Modal';
import MonoPanel from '../../components/MonoPanel';
import PageHeader from '../../components/PageHeader';
import Select from '../../components/Select';
import StatCard from '../../components/StatCard';
import { useConfirm } from '../../components/useConfirm';
import { clearCache, getCacheEntry, getCacheKeys, getCacheStats, type CacheClear, type CacheKeyInfo, type CacheNamespaceStats, type CacheStats } from '../../api/cache';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
/** The server lists the namespaces of its process-local cache with this suffix: stats only, no keys, no entries. */
const LOCAL_SUFFIX = ' (local)';
const isLocalNamespace = (name: string) => name.endsWith(LOCAL_SUFFIX);
/** What `POST /clear` takes: the namespace without the suffix the stats add to its name (the server clears by the bare name). */
const clearName = (name: string) => (isLocalNamespace(name) ? name.slice(0, -LOCAL_SUFFIX.length) : name);
const hitRate = (hits: number, misses: number) => (hits + misses === 0 ? null : hits / (hits + misses));

/** The entry of one key: its size, expiry, tags and value (the JSON text); Delete after a confirmation. */
function EntryDialog({ cacheKey, canManage, onClose, onDelete }: { cacheKey: string; canManage: boolean; onClose: () => void; onDelete: (key: string) => void }) {
  const { t, formatDate, formatNumber } = useI18n();
  const entry = useApi(() => getCacheEntry(cacheKey), [cacheKey]);
  const data = entry.data;
  return (
    <Modal
      open
      onClose={onClose}
      title={<span className="font-mono text-sm break-all">{cacheKey}</span>}
      size="lg"
      actions={
        <>
          {canManage && data && <button type="button" className={`${BUTTON} text-error`} onClick={() => onDelete(cacheKey)}>{t('cache.delete')}</button>}
          <button type="button" className={BUTTON} onClick={onClose}>{t('cache.close')}</button>
        </>
      }
    >
      {entry.loading && !data ? (
        <SkeletonTable rows={3} columns={2} />
      ) : !data ? (
        <ErrorState title={t('cache.entryFailed')} error={entry.error} onRetry={entry.refetch} />
      ) : (
        <div className="space-y-3 text-sm">
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-xs">
            <div><dt className="text-subtle">{t('cache.colSize')}</dt><dd className="text-text">{formatBytes(data.bytes, formatNumber)}</dd></div>
            <div><dt className="text-subtle">{t('cache.colExpires')}</dt><dd className="text-text">{data.expiresAt ? formatDate(data.expiresAt) : t('cache.never')}</dd></div>
            {data.tags.length > 0 && <div><dt className="text-subtle">{t('cache.colTags')}</dt><dd className="flex flex-wrap gap-1">{data.tags.map(tag => <Badge key={tag} variant="neutral">{tag}</Badge>)}</dd></div>}
          </dl>
          <MonoPanel title={t('cache.entryValue')} lines={data.value.split('\n')} className="max-h-80" />
          {data.truncated && <p className="text-xs text-warning">{t('cache.entryTruncated')}</p>}
        </div>
      )}
    </Modal>
  );
}

/** The keys: a namespace filter, a search, paged (page and size in the URL); says when the backend cannot list. */
function KeysList({ stats, canManage, onOpen }: { stats: CacheStats; canManage: boolean; onOpen: (key: string) => void }) {
  const { t, formatDate } = useI18n();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging({ prefix: 'keys' });
  const namespace = params.get('ns') ?? '';
  const q = params.get('kq') ?? '';
  const set = (patch: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete('keyspage');
    return next;
  }, { replace: true });
  const list = useApi(() => (stats.lists ? getCacheKeys({ namespace: namespace || undefined, q, page: paging.page + 1, size: paging.pageSize }) : Promise.resolve(null)), [stats.lists, namespace, q, paging.page, paging.pageSize, stats.entries]);
  useClampSearchPage(paging, list.data?.total);
  return (
    <section aria-label={t('cache.keys')} className="space-y-3">
      <h3 className="text-sm font-medium text-heading">{t('cache.keys')}</h3>
      {!stats.lists ? (
        <EmptyState message={t('cache.cannotList')} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              label={t('cache.filterNamespace')}
              options={[{ value: '', label: t('cache.allNamespaces') }, ...stats.namespaces.filter(n => !isLocalNamespace(n.name)).map(n => ({ value: n.name, label: n.name }))]}
              value={namespace}
              onChange={v => set({ ns: v })}
              onClear={namespace ? () => set({ ns: '' }) : undefined}
            />
            <SearchBox value={q} onApply={v => set({ kq: v })} label={t('cache.searchKeys')} />
          </div>
          {list.loading && !list.data ? (
            <SkeletonTable rows={5} columns={3} />
          ) : !list.data ? (
            <ErrorState title={t('cache.keysFailed')} error={list.error} onRetry={list.refetch} />
          ) : (
            <>
              <DataTable
                data={list.data.items}
                keyExtractor={k => k.key}
                onRowClick={canManage ? k => onOpen(k.key) : undefined}
                emptyMessage={<EmptyState message={q || namespace ? t('cache.noKeysMatch') : t('cache.noKeys')} />}
                columns={[
                  {
                    key: 'key',
                    header: t('cache.colKey'),
                    render: (k: CacheKeyInfo) => (canManage
                      ? <button type="button" aria-label={t('cache.openEntry', { key: k.key })} onClick={e => { e.stopPropagation(); onOpen(k.key); }} className="font-mono text-xs text-heading hover:underline break-all text-left">{k.key}</button>
                      : <span className="font-mono text-xs text-heading break-all">{k.key}</span>),
                  },
                  { key: 'bytes', header: t('cache.colSize'), className: 'hidden sm:table-cell whitespace-nowrap', render: (k: CacheKeyInfo) => <span className="text-xs text-muted">{k.bytes === undefined ? '—' : formatBytes(k.bytes)}</span> },
                  { key: 'expires', header: t('cache.colExpires'), className: 'hidden md:table-cell whitespace-nowrap', render: (k: CacheKeyInfo) => <span className="text-xs text-muted">{k.expiresAt ? formatDate(k.expiresAt) : t('cache.never')}</span> },
                  { key: 'tags', header: t('cache.colTags'), className: 'hidden lg:table-cell', render: (k: CacheKeyInfo) => <span className="flex flex-wrap gap-1">{(k.tags ?? []).map(tag => <Badge key={tag} variant="neutral">{tag}</Badge>)}</span> },
                ]}
              />
              <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Cache: the backend, tiles, the namespaces with Clear, the keys; Clear by tag and Clear everything behind confirmations. */
export default function CachePage() {
  const { t, formatNumber } = useI18n();
  const { hasPermission } = useExtensions();
  const canManage = hasPermission('cache:manage');
  const { confirm, dialog } = useConfirm();
  const stats = useApi(getCacheStats, []);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState('');
  const [result, setResult] = useState<{ text: string; error?: boolean } | null>(null);
  const refresh = stats.refresh;
  useEffect(() => {
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const doClear = async (what: CacheClear) => {
    try {
      const answer = await clearCache(what);
      setResult({ text: t('cache.cleared', { count: answer?.deleted ?? 0 }) });
    } catch (err) {
      setResult({ text: `${t('cache.clearFailed')}: ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally {
      refresh();
    }
  };
  const clearNamespace = async (name: string) => {
    if (await confirm({ title: t('cache.clearNamespaceTitle', { namespace: name }), message: t('cache.clearNamespaceMessage', { namespace: name }), confirmLabel: t('cache.clear'), cancelLabel: t('cache.cancel'), tone: 'danger' })) await doClear({ namespace: clearName(name) });
  };
  const clearAll = async () => {
    if (await confirm({ title: t('cache.clearAllTitle'), message: t('cache.clearAllMessage'), confirmLabel: t('cache.clearAll'), cancelLabel: t('cache.cancel'), tone: 'danger' })) await doClear({ all: true });
  };
  const clearTag = async () => {
    const name = tag.trim();
    if (!name) return;
    setTagging(false);
    if (await confirm({ title: t('cache.clearTagTitle'), message: t('cache.clearTagMessage', { tag: name }), confirmLabel: t('cache.clear'), cancelLabel: t('cache.cancel'), tone: 'danger' })) await doClear({ tag: name });
    setTag('');
  };
  const deleteEntry = async (key: string) => {
    if (await confirm({ title: t('cache.deleteEntryTitle'), message: t('cache.deleteEntryMessage', { key }), confirmLabel: t('cache.delete'), cancelLabel: t('cache.cancel'), tone: 'danger' })) {
      setOpenKey(null);
      await doClear({ key });
    }
  };

  const data = stats.data;
  const rate = data ? hitRate(data.namespaces.reduce((n, x) => n + x.hits, 0), data.namespaces.reduce((n, x) => n + x.misses, 0)) : null;
  return (
    <div>
      <PageHeader
        title={t('nav.cache')}
        subtitle={t('cache.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} onClick={refresh}>{t('cache.refresh')}</button>
            {canManage && <button type="button" className={BUTTON} onClick={() => setTagging(true)}>{t('cache.clearByTag')}</button>}
            {canManage && <button type="button" className={`${BUTTON} text-error`} onClick={() => void clearAll()}>{t('cache.clearAll')}</button>}
          </div>
        }
      />
      <div className="p-4 sm:p-6 space-y-6">
        {result && <div role={result.error ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${result.error ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{result.text}</div>}
        {stats.loading && !data ? (
          <SkeletonTable rows={4} columns={5} />
        ) : !data ? (
          <ErrorState title={t('cache.loadFailed')} error={stats.error} onRetry={stats.refetch} />
        ) : (
          <ErrorBoundary label={t('nav.cache')} resetKeys={[data]}>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-xs text-subtle">{t('cache.backend')}</span>
              <span className="font-mono text-heading">{data.backend}</span>
              <Badge variant={data.shared ? 'success' : 'neutral'}>{data.shared ? t('cache.shared') : t('cache.notShared')}</Badge>
            </div>
            <div className="flex flex-wrap gap-3">
              <StatCard label={t('cache.tileEntries')} value={formatNumber(data.entries)} sub={data.maxEntries ? t('cache.tileOf', { max: formatNumber(data.maxEntries) }) : undefined} />
              <StatCard label={t('cache.tileSize')} value={formatBytes(data.bytes, formatNumber)} sub={data.maxBytes ? t('cache.tileOf', { max: formatBytes(data.maxBytes, formatNumber) }) : undefined} />
              <StatCard label={t('cache.tileHitRate')} value={rate === null ? '—' : `${formatNumber(Math.round(rate * 1000) / 10)} %`} />
            </div>
            <section aria-label={t('cache.namespaces')} className="space-y-3">
              <h3 className="text-sm font-medium text-heading">{t('cache.namespaces')}</h3>
              <DataTable
                data={data.namespaces}
                keyExtractor={n => n.name}
                emptyMessage={<EmptyState message={t('cache.noNamespaces')} />}
                columns={[
                  { key: 'name', header: t('cache.colNamespace'), render: (n: CacheNamespaceStats) => <span className="inline-flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-heading">{n.name}</span>{isLocalNamespace(n.name) && <Badge variant="neutral">{t('cache.local')}</Badge>}</span> },
                  { key: 'entries', header: t('cache.colEntries'), render: (n: CacheNamespaceStats) => <span className="text-xs text-text">{formatNumber(n.entries)}</span> },
                  { key: 'bytes', header: t('cache.colSize'), className: 'hidden sm:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatBytes(n.bytes, formatNumber)}</span> },
                  { key: 'hits', header: t('cache.colHits'), className: 'hidden md:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatNumber(n.hits)}</span> },
                  { key: 'misses', header: t('cache.colMisses'), className: 'hidden md:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatNumber(n.misses)}</span> },
                  { key: 'rate', header: t('cache.colHitRate'), className: 'hidden sm:table-cell', render: (n: CacheNamespaceStats) => { const r = hitRate(n.hits, n.misses); return <span className="text-xs text-muted">{r === null ? '—' : `${formatNumber(Math.round(r * 1000) / 10)} %`}</span>; } },
                  { key: 'evictions', header: t('cache.colEvictions'), className: 'hidden lg:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatNumber(n.evictions)}</span> },
                  { key: 'clear', header: '', className: 'w-px whitespace-nowrap', render: (n: CacheNamespaceStats) => (canManage ? <button type="button" aria-label={`${t('cache.clear')}: ${n.name}`} className={`${BUTTON} text-error`} onClick={() => void clearNamespace(n.name)}>{t('cache.clear')}</button> : null) },
                ]}
              />
              {data.namespaces.some(n => isLocalNamespace(n.name)) && <p className="text-xs text-muted">{t('cache.localNote')}</p>}
            </section>
            <KeysList stats={data} canManage={canManage} onOpen={setOpenKey} />
          </ErrorBoundary>
        )}
      </div>
      {tagging && (
        <Modal
          open
          onClose={() => setTagging(false)}
          title={t('cache.clearByTag')}
          size="sm"
          actions={<><button type="button" className={BUTTON} onClick={() => setTagging(false)}>{t('cache.cancel')}</button><button type="button" className={`${BUTTON} text-error`} disabled={!tag.trim()} onClick={() => void clearTag()}>{t('cache.clear')}</button></>}
        >
          <label className="block text-xs text-muted space-y-1">
            {t('cache.tagLabel')}
            <input type="text" autoFocus value={tag} onChange={e => setTag(e.target.value)} onKeyDown={e => e.key === 'Enter' && void clearTag()} className="w-full text-sm bg-field border border-field-border text-text rounded px-2 py-1.5 font-mono focus:outline-none focus:border-primary" />
          </label>
        </Modal>
      )}
      {openKey && <EntryDialog cacheKey={openKey} canManage={canManage} onClose={() => setOpenKey(null)} onDelete={key => void deleteEntry(key)} />}
      {dialog}
    </div>
  );
}
