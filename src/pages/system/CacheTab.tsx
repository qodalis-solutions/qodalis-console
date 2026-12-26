import { useEffect, useState } from 'react';
import { usePoll } from '../events/stats/usePoll';
import { useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable, formatBytes } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import ErrorBoundary from '../../components/ErrorBoundary';
import Modal from '../../components/Modal';
import MonoPanel from '../../components/MonoPanel';
import Select from '../../components/Select';
import StatCard from '../../components/StatCard';
import { useConfirm } from '../../components/useConfirm';
import { MAIN_STORE, clearCache, isRealStore, isRegisteredStore, type RegisteredCacheInfo, getCacheEntry, getCacheKeys, getCacheStats, isPrivateEntry, type CacheClear, type CacheKeyInfo, type CacheNamespaceStats, type CacheStats, type CacheStoreInfo } from '../../api/cache';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
/** A server older than the store switch lists the namespaces of its process-local cache with this suffix: stats only, no keys, no entries. */
const LOCAL_SUFFIX = ' (local)';
const isLocalNamespace = (name: string) => name.endsWith(LOCAL_SUFFIX);
/** What `POST /clear` takes: the namespace without the suffix the stats add to its name (the server clears by the bare name). */
const clearName = (name: string) => (isLocalNamespace(name) ? name.slice(0, -LOCAL_SUFFIX.length) : name);
const hitRate = (hits: number, misses: number) => (hits + misses === 0 ? null : hits / (hits + misses));

/** The entry of one key: its size, expiry, tags and value (the JSON text); Delete after a confirmation. */
function EntryDialog({ cacheKey, store, canManage, onClose, onDelete }: { cacheKey: string; store?: string; canManage: boolean; onClose: () => void; onDelete: (key: string) => void }) {
  const { t, formatDate, formatNumber } = useI18n();
  const entry = useApi(() => getCacheEntry(cacheKey, store), [cacheKey, store]);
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
      ) : isPrivateEntry(data) ? (
        <div className="space-y-2 text-sm">
          <p className="text-text">{t('cache.entryPrivate')}</p>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-xs">
            <div><dt className="text-subtle">{t('cache.colSize')}</dt><dd className="text-text">{formatBytes(data.size ?? data.bytes ?? 0, formatNumber)}</dd></div>
            <div><dt className="text-subtle">{t('cache.colExpires')}</dt><dd className="text-text">{data.expiresAt ? formatDate(data.expiresAt) : t('cache.never')}</dd></div>
            {(data.tags ?? []).length > 0 && <div><dt className="text-subtle">{t('cache.colTags')}</dt><dd className="flex flex-wrap gap-1">{(data.tags ?? []).map(tag => <Badge key={tag} variant="neutral">{tag}</Badge>)}</dd></div>}
          </dl>
        </div>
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

/** The keys: a namespace filter, a search, paged (page and size in the URL); says when the store cannot list. */
function KeysList({ stats, store, lists, legacy, canManage, onOpen }: { stats: CacheStats; store?: string; lists: boolean; legacy: boolean; canManage: boolean; onOpen: (key: string) => void }) {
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
  const list = useApi(() => (lists ? getCacheKeys({ store, namespace: namespace || undefined, q, page: paging.page + 1, size: paging.pageSize }) : Promise.resolve(null)), [lists, store, namespace, q, paging.page, paging.pageSize, stats.entries]);
  useClampSearchPage(paging, list.data?.total);
  const namespaces = legacy ? stats.namespaces.filter(n => !isLocalNamespace(n.name)) : stats.namespaces;
  return (
    <section aria-label={t('cache.keys')} className="space-y-3">
      <h3 className="text-sm font-medium text-heading">{t('cache.keys')}</h3>
      {!lists ? (
        <EmptyState message={`${t('cache.cannotList')} ${t('cache.statsOnly')}`} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              label={t('cache.filterNamespace')}
              options={[{ value: '', label: t('cache.allNamespaces') }, ...namespaces.map(n => ({ value: n.name, label: n.name }))]}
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
                    render: (k: CacheKeyInfo) => (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {canManage
                          ? <button type="button" aria-label={t('cache.openEntry', { key: k.key })} onClick={e => { e.stopPropagation(); onOpen(k.key); }} className="font-mono text-xs text-heading hover:underline break-all text-left">{k.key}</button>
                          : <span className="font-mono text-xs text-heading break-all">{k.key}</span>}
                        {k.private && <Badge variant="neutral">{t('cache.private')}</Badge>}
                      </span>
                    ),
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

/** The caches features keep in this process: their own group, this copy's numbers, Clear where the server allows it. */
function RegisteredCaches({ rows, canManage, onClear }: { rows: RegisteredCacheInfo[]; canManage: boolean; onClear: (row: RegisteredCacheInfo) => void }) {
  const { t, formatNumber } = useI18n();
  const dash = <span className="text-xs text-muted">—</span>;
  return (
    <section aria-label={t('cache.registeredTitle')} className="space-y-3">
      <h3 className="text-sm font-medium text-heading">{t('cache.registeredTitle')}</h3>
      <p className="text-xs text-muted">{t('cache.registeredNote')}</p>
      <DataTable
        data={rows}
        keyExtractor={r => r.id}
        columns={[
          { key: 'name', header: t('cache.colName'), render: (r: RegisteredCacheInfo) => <span className="inline-flex flex-wrap items-center gap-2"><span className="text-xs text-heading">{r.title}</span><span className="font-mono text-xs text-subtle">{r.id}</span>{r.unavailable && <Badge variant="neutral">{t('cache.unavailable')}</Badge>}</span> },
          { key: 'plugin', header: t('cache.colPlugin'), className: 'hidden sm:table-cell', render: (r: RegisteredCacheInfo) => <span className="text-xs text-muted">{r.plugin}</span> },
          { key: 'entries', header: t('cache.colEntries'), render: (r: RegisteredCacheInfo) => <span className="text-xs text-text">{formatNumber(r.entries)}</span> },
          { key: 'bytes', header: t('cache.colSize'), className: 'hidden sm:table-cell', render: (r: RegisteredCacheInfo) => (r.bytes === undefined ? dash : <span className="text-xs text-muted">{formatBytes(r.bytes, formatNumber)}</span>) },
          { key: 'rate', header: t('cache.colHitRate'), className: 'hidden sm:table-cell', render: (r: RegisteredCacheInfo) => { const rate = r.hits === undefined || r.misses === undefined ? null : hitRate(r.hits, r.misses); return rate === null ? dash : <span className="text-xs text-muted">{formatNumber(Math.round(rate * 1000) / 10)} %</span>; } },
          { key: 'clear', header: '', className: 'w-px whitespace-nowrap', render: (r: RegisteredCacheInfo) => (canManage && r.canClear ? <button type="button" aria-label={`${t('cache.clear')}: ${r.id}`} className={`${BUTTON} text-error`} onClick={() => onClear(r)}>{t('cache.clear')}</button> : null) },
        ]}
      />
    </section>
  );
}

const STORE_RESET = { ns: '', kq: '', keyspage: '' };

/** The caches the server holds, one button each (kind and, when it is not the default, a name); the chosen one is in the URL. */
function StoreSwitch({ stores, active, onSelect }: { stores: CacheStoreInfo[]; active: string; onSelect: (id: string) => void }) {
  const { t } = useI18n();
  const name = (id: string) => (id === 'main' ? t('cache.storeMain') : id === 'memory' ? t('cache.storeMemory') : id === 'local' ? t('cache.storeLocal') : id);
  return (
    <div role="group" aria-label={t('cache.store')} className="flex flex-wrap gap-2">
      {stores.map(store => (
        <button
          key={store.id}
          type="button"
          aria-pressed={store.id === active}
          onClick={() => onSelect(store.id)}
          className={`px-3 py-1.5 text-xs rounded-lg border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${store.id === active ? 'border-primary bg-primary/10 text-heading' : 'border-border bg-control hover:bg-control-hover text-text'}`}
        >
          {name(store.id)} <span className="font-mono text-subtle">({store.kind})</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Cache tab: the store switch (the caches the server holds, the chosen one in `?store=`), the store's kind and limits, tiles,
 * the namespaces with Clear, the keys; Clear by tag and Clear everything behind confirmations. A server older than the store
 * switch has one store, shown as before.
 */
export default function CacheTab() {
  const { t, formatNumber } = useI18n();
  const { hasPermission } = useExtensions();
  const canManage = hasPermission('cache:manage');
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  const requested = params.get('store') ?? '';
  const store = requested || MAIN_STORE;
  const stats = useApi(() => getCacheStats(store), [store]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState('');
  const [result, setResult] = useState<{ text: string; error?: boolean } | null>(null);
  const refresh = stats.refresh;
  usePoll(() => stats.refresh(), 10);
  const setStoreParam = (id: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const key of Object.keys(STORE_RESET)) next.delete(key);
    if (id && id !== MAIN_STORE) next.set('store', id);
    else next.delete('store');
    return next;
  }, { replace: true });
  // A store in the URL that the server does not have (400 unknown_store): back to the main one
  const unknownStore = requested !== '' && !!stats.error && stats.error.includes('unknown_store');
  useEffect(() => {
    if (unknownStore) setStoreParam('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknownStore]);
  const selectStore = (id: string) => { setOpenKey(null); setResult(null); setStoreParam(id); };

  const data = stats.data;
  const legacy = !!data && !data.stores;
  const sent = legacy ? undefined : store;
  const realStores = data?.stores?.filter(isRealStore);
  const registered = (data?.stores ?? []).filter(isRegisteredStore);
  const info = realStores?.find(s => s.id === store);
  const lists = info?.lists ?? data?.lists ?? false;
  const copyOnly = store === 'memory' || store === 'local';
  /** A confirmation's text; for a memory or local store it says the clear reaches this copy only. */
  const text = (message: string) => (copyOnly ? `${message} ${t('cache.thisCopyOnly')}` : message);

  const doClear = async (what: CacheClear) => {
    try {
      const answer = await clearCache(what, sent);
      setResult({ text: t('cache.cleared', { count: answer?.deleted ?? 0 }) });
    } catch (err) {
      setResult({ text: `${t('cache.clearFailed')}: ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally {
      refresh();
    }
  };
  const clearNamespace = async (name: string) => {
    if (await confirm({ title: t('cache.clearNamespaceTitle', { namespace: name }), message: text(t('cache.clearNamespaceMessage', { namespace: name })), confirmLabel: t('cache.clear'), cancelLabel: t('cache.cancel'), tone: 'danger' })) {
      // Only a server older than the store switch adds the suffix to the stats' names; the stores' names are literal
      await doClear({ namespace: legacy ? clearName(name) : name });
    }
  };
  const clearAll = async () => {
    if (await confirm({ title: t('cache.clearAllTitle'), message: text(t('cache.clearAllMessage')), confirmLabel: t('cache.clearAll'), cancelLabel: t('cache.cancel'), tone: 'danger' })) await doClear({ all: true });
  };
  const clearTag = async () => {
    const name = tag.trim();
    if (!name) return;
    setTagging(false);
    if (await confirm({ title: t('cache.clearTagTitle'), message: text(t('cache.clearTagMessage', { tag: name })), confirmLabel: t('cache.clear'), cancelLabel: t('cache.cancel'), tone: 'danger' })) await doClear({ tag: name });
    setTag('');
  };
  const clearRegistered = async (row: RegisteredCacheInfo) => {
    if (await confirm({ title: t('cache.clearRegisteredTitle', { name: row.title }), message: t('cache.clearRegisteredMessage', { name: row.title }), confirmLabel: t('cache.clear'), cancelLabel: t('cache.cancel'), tone: 'danger' })) {
      try {
        const answer = await clearCache({ registered: row.id });
        setResult({ text: answer?.copy ? t('cache.clearedOn', { copy: answer.copy }) : t('cache.cleared', { count: answer?.deleted ?? 0 }) });
      } catch (err) {
        setResult({ text: `${t('cache.clearFailed')}: ${err instanceof Error ? err.message : String(err)}`, error: true });
      } finally {
        refresh();
      }
    }
  };
  const deleteEntry = async (key: string) => {
    if (await confirm({ title: t('cache.deleteEntryTitle'), message: text(t('cache.deleteEntryMessage', { key })), confirmLabel: t('cache.delete'), cancelLabel: t('cache.cancel'), tone: 'danger' })) {
      setOpenKey(null);
      await doClear({ key });
    }
  };

  const hits = info ? info.hits : data?.namespaces.reduce((n, x) => n + x.hits, 0) ?? 0;
  const misses = info ? info.misses : data?.namespaces.reduce((n, x) => n + x.misses, 0) ?? 0;
  const rate = data ? hitRate(hits, misses) : null;
  const kind = info?.kind ?? data?.backend;
  const shared = info?.shared ?? data?.shared ?? false;
  const entries = info?.entries ?? data?.entries ?? 0;
  const bytes = info?.bytes ?? data?.bytes ?? 0;
  const maxEntries = info?.maxEntries ?? data?.maxEntries;
  const maxBytes = info?.maxBytes ?? data?.maxBytes;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted">{t('cache.subtitle')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={refresh}>{t('cache.refresh')}</button>
          {canManage && <button type="button" className={BUTTON} onClick={() => setTagging(true)}>{t('cache.clearByTag')}</button>}
          {canManage && <button type="button" className={`${BUTTON} text-error`} onClick={() => void clearAll()}>{t('cache.clearAll')}</button>}
        </div>
      </div>
      {result && <div role={result.error ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${result.error ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{result.text}</div>}
      {!!data?.announceFailures && data.announceFailures > 0 && <div role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">{t('cache.announceFailures', { count: data.announceFailures })}</div>}
      {stats.loading && !data ? (
        <SkeletonTable rows={4} columns={5} />
      ) : !data ? (
        <ErrorState title={t('cache.loadFailed')} error={stats.error} onRetry={stats.refetch} />
      ) : (
        <ErrorBoundary label={t('system.tabCache')} resetKeys={[data]}>
          {realStores && realStores.length > 1 && <StoreSwitch stores={realStores} active={store} onSelect={selectStore} />}
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-xs text-subtle">{t('cache.backend')}</span>
            <span className="font-mono text-heading">{kind}</span>
            <Badge variant={shared ? 'success' : 'neutral'}>{shared ? t('cache.shared') : t('cache.notShared')}</Badge>
            {(maxEntries || maxBytes) && (
              <span className="text-xs text-muted">
                {t('cache.limits')}: {[maxEntries ? t('cache.limitEntries', { max: formatNumber(maxEntries) }) : null, maxBytes ? formatBytes(maxBytes, formatNumber) : null].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
          {copyOnly && <p className="text-xs text-muted">{t('cache.copyOnlyNote')}</p>}
          <div className="flex flex-wrap gap-3">
            <StatCard label={t('cache.tileEntries')} value={formatNumber(entries)} sub={maxEntries ? t('cache.tileOf', { max: formatNumber(maxEntries) }) : undefined} />
            <StatCard label={t('cache.tileSize')} value={formatBytes(bytes, formatNumber)} sub={maxBytes ? t('cache.tileOf', { max: formatBytes(maxBytes, formatNumber) }) : undefined} />
            <StatCard label={t('cache.tileHitRate')} value={rate === null ? '—' : `${formatNumber(Math.round(rate * 1000) / 10)} %`} />
          </div>
          <section aria-label={t('cache.namespaces')} className="space-y-3">
            <h3 className="text-sm font-medium text-heading">{t('cache.namespaces')}</h3>
            <DataTable
              data={data.namespaces}
              keyExtractor={n => n.name}
              emptyMessage={<EmptyState message={t('cache.noNamespaces')} />}
              columns={[
                { key: 'name', header: t('cache.colNamespace'), render: (n: CacheNamespaceStats) => <span className="inline-flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-heading">{n.name}</span>{legacy && isLocalNamespace(n.name) && <Badge variant="neutral">{t('cache.local')}</Badge>}</span> },
                { key: 'entries', header: t('cache.colEntries'), render: (n: CacheNamespaceStats) => <span className="text-xs text-text">{formatNumber(n.entries)}</span> },
                { key: 'bytes', header: t('cache.colSize'), className: 'hidden sm:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatBytes(n.bytes, formatNumber)}</span> },
                { key: 'hits', header: t('cache.colHits'), className: 'hidden md:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatNumber(n.hits)}</span> },
                { key: 'misses', header: t('cache.colMisses'), className: 'hidden md:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatNumber(n.misses)}</span> },
                { key: 'rate', header: t('cache.colHitRate'), className: 'hidden sm:table-cell', render: (n: CacheNamespaceStats) => { const r = hitRate(n.hits, n.misses); return <span className="text-xs text-muted">{r === null ? '—' : `${formatNumber(Math.round(r * 1000) / 10)} %`}</span>; } },
                { key: 'evictions', header: t('cache.colEvictions'), className: 'hidden lg:table-cell', render: (n: CacheNamespaceStats) => <span className="text-xs text-muted">{formatNumber(n.evictions)}</span> },
                { key: 'clear', header: '', className: 'w-px whitespace-nowrap', render: (n: CacheNamespaceStats) => (canManage ? <button type="button" aria-label={`${t('cache.clear')}: ${n.name}`} className={`${BUTTON} text-error`} onClick={() => void clearNamespace(n.name)}>{t('cache.clear')}</button> : null) },
              ]}
            />
            {legacy && data.namespaces.some(n => isLocalNamespace(n.name)) && <p className="text-xs text-muted">{t('cache.localNote')}</p>}
          </section>
          {registered.length > 0 && <RegisteredCaches rows={registered} canManage={canManage} onClear={r => void clearRegistered(r)} />}
          <KeysList stats={data} store={sent} lists={lists} legacy={legacy} canManage={canManage} onOpen={setOpenKey} />
        </ErrorBoundary>
      )}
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
      {openKey && <EntryDialog cacheKey={openKey} store={sent} canManage={canManage} onClose={() => setOpenKey(null)} onDelete={key => void deleteEntry(key)} />}
      {dialog}
    </div>
  );
}
