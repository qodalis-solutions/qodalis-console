import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Select from '../../components/Select';
import { useSearchParams } from 'react-router';
import PageHeader from '../../components/PageHeader';
import LogVolume from './LogVolume';
import { ErrorState, Skeleton, SkeletonGroup, Spinner } from '@qodalis/console-kit';
import { useWebSocket } from '../../context/WebSocketContext';
import { getLogs } from '../../api/logs';
import { useI18n, type MessageKey } from '../../i18n';
import type { LogEntry, LogsResponse } from '../../types';
import {
  ALL_LEVELS, RANGES, acceptsLiveEntry, canLoadOlder, filtersFromParams, filtersOnServer, filtersToParams, levelParam,
  entryLine, exceptionPreview, matchesFilters, olderPageBounds, rangeBounds, toLocalInput, type Level, type LogFilters, type Range,
} from './logFilters';

const LEVEL_COLORS: Record<string, string> = {
  DEBUG: 'text-muted',
  INFO: 'text-info',
  WARN: 'text-warning',
  ERROR: 'text-error',
};

const LEVEL_BG: Record<string, string> = {
  DEBUG: 'bg-subtle/20',
  INFO: 'bg-info/20',
  WARN: 'bg-warning/20',
  ERROR: 'bg-error/20',
};

const RANGE_LABELS: Record<Range, MessageKey> = {
  live: 'logs.rangeLive',
  '15m': 'logs.range15m',
  '1h': 'logs.range1h',
  '24h': 'logs.range24h',
  '7d': 'logs.range7d',
  custom: 'logs.rangeCustom',
};

/** Server error text when there is one, otherwise a translated fallback; `more` when older entries failed to load. */
type LoadError = ({ message: string } | { key: MessageKey }) & { more?: boolean };

/** What the server said about its history, without the entries. */
type HistoryInfo = Omit<LogsResponse, 'entries'>;

const TIMESTAMP_FORMAT: Intl.DateTimeFormatOptions = {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
};

const PAGE_SIZE = 100;
/**
 * Entries the live tail keeps: the oldest go once more arrive (older pages loaded by the reader are kept, and can be
 * loaded again after they went).
 */
const MAX_TAIL_ENTRIES = 1000;

/** Stable keys of the shown entries (an entry is the same object from its arrival on). */
const entryKeys = new WeakMap<LogEntry, number>();
let nextEntryKey = 0;
function entryKey(entry: LogEntry): number {
  let key = entryKeys.get(entry);
  if (key === undefined) {
    key = ++nextEntryKey;
    entryKeys.set(entry, key);
  }
  return key;
}
/** `filterKey` of the default filters (every level, no text or service, live). */
const DEFAULT_FILTER_KEY = ['', '', '', 'live', '', ''].join('\u0000');
const SEARCH_DELAY_MS = 300;
/** Scrolling this close to the top of the viewer loads older entries. */
const LOAD_OLDER_THRESHOLD_PX = 48;

const CONTROL = 'px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';

function highlight(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span className="bg-warning/30 text-heading">{text.slice(idx, idx + query.length)}</span>
      {text.slice(idx + query.length)}
    </>
  );
}

/** `seq` -> `Seq`. */
function storeName(store: string): string {
  return store.charAt(0).toUpperCase() + store.slice(1);
}

export default function LogsPage() {
  const { t, formatDate } = useI18n();
  const { subscribe } = useWebSocket();
  /** Oldest first: older pages go on top, live entries at the bottom. */
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [info, setInfo] = useState<HistoryInfo | null>(null);
  /** Entries of the history loaded so far (live entries not counted): the offset of the next older page. */
  const [loaded, setLoaded] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);

  // Filters start from the URL (a shared or reloaded view, a search from the command palette) and are kept there
  const [params, setParams] = useSearchParams();
  const [initial] = useState(() => filtersFromParams(params));
  /** The entry the page was opened on (`at`, from the Overview's errors): scrolled to and picked out once loaded. */
  const [focusAt] = useState(() => params.get('at'));
  const [enabledLevels, setEnabledLevels] = useState<Set<Level>>(new Set(initial.levels));
  const [search, setSearch] = useState(initial.search);
  const [serverSearch, setServerSearch] = useState(initial.search);
  const [service, setService] = useState(initial.service);
  const [range, setRange] = useState<Range>(initial.range);
  const [customFrom, setCustomFrom] = useState(initial.customFrom);
  const [customTo, setCustomTo] = useState(initial.customTo);

  const containerRef = useRef<HTMLDivElement>(null);
  // Opened on an entry: stay there instead of following the tail
  const [autoScroll, setAutoScroll] = useState(() => !focusAt);
  /** Live entries wait here while the tail is paused. */
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const heldRef = useRef<LogEntry[]>([]);
  const [held, setHeld] = useState(0);
  /** Entries whose exception is shown in full. */
  const [expanded, setExpanded] = useState<Set<LogEntry>>(() => new Set());
  const [copied, setCopied] = useState<LogEntry | null>(null);

  const serverSide = info !== null && filtersOnServer(info);
  const filters: LogFilters = { levels: enabledLevels, search, service, range, customFrom, customTo };
  // The latest filters for requests and the live tail, set before the effects that read them run.
  const filtersRef = useRef(filters);
  const serverSideRef = useRef(serverSide);
  useLayoutEffect(() => {
    filtersRef.current = filters;
    serverSideRef.current = serverSide;
  });
  /** Only the latest request's answer is shown. */
  const requestRef = useRef(0);
  /** Time bounds of the older pages, fixed by the first page (see `olderPageBounds`). */
  const olderBoundsRef = useRef<{ from?: string; to?: string }>({});
  const loadingMoreRef = useRef(false);
  /** Distance from the bottom of the viewer to keep while older entries are put above. */
  const keepFromBottomRef = useRef<number | null>(null);
  /** Entries kept while live ones arrive: the tail's size, or more after the reader loaded older pages. */
  const keepRef = useRef(MAX_TAIL_ENTRIES);

  /** The server-side query for the current filters (a server that does not filter ignores them). */
  const query = useCallback((offset: number, bounds?: { from?: string; to?: string }) => {
    const current = filtersRef.current;
    return getLogs({
      level: serverSideRef.current ? levelParam(current.levels) : undefined,
      search: serverSideRef.current ? current.search : undefined,
      service: serverSideRef.current ? current.service || undefined : undefined,
      ...(serverSideRef.current ? bounds ?? rangeBounds(current) : {}),
      limit: PAGE_SIZE,
      offset,
    });
  }, []);

  // A server that filters is asked again when a filter changes; otherwise the page filters what it has.
  const levelKey = levelParam(enabledLevels) ?? '';
  const filterKey = [levelKey, serverSearch, service, range, customFrom, customTo].join('\u0000');
  const filterKeyRef = useRef(filterKey);
  useLayoutEffect(() => { filterKeyRef.current = filterKey; });
  /** The filters of the lines on the page; while the server is asked for other ones, a skeleton stands in for them. */
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const reloading = serverSide && loadedKey !== null && loadedKey !== filterKey && !error;

  const reload = useCallback(() => {
    const request = ++requestRef.current;
    // The filters this page will hold: none until the server is known to filter
    const key = serverSideRef.current ? filterKeyRef.current : DEFAULT_FILTER_KEY;
    const bounds = serverSideRef.current ? rangeBounds(filtersRef.current) : {};
    query(0, bounds)
      .then(res => {
        if (request !== requestRef.current) return;
        const { entries, ...rest } = res;
        olderBoundsRef.current = olderPageBounds(bounds, entries[0]);
        // Entries held while paused are older than this history or in it
        heldRef.current = [];
        setHeld(0);
        setLogs([...entries].reverse());
        keepRef.current = Math.max(MAX_TAIL_ENTRIES, entries.length);
        setInfo(rest);
        setLoaded(entries.length);
        setLoadedKey(key);
        setError(null);
      })
      .catch(err => {
        if (request !== requestRef.current) return;
        setError(err instanceof Error ? { message: err.message } : { key: 'logs.loadFailed' });
      })
      .finally(() => {
        if (request === requestRef.current) setInitialLoading(false);
      });
  }, [query]);

  useEffect(() => {
    reload();
  }, [reload]);

  // The text filter asks the server once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setServerSearch(search), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  /** The filters of the shown history; null until the server is known to filter. */
  const shownKey = useRef<string | null>(null);
  useEffect(() => {
    if (!serverSide) return;
    // The first page was asked before the server was known to filter, so without filters: ask again unless the
    // filters are the defaults (a link with filters, such as an error opened from the Overview)
    if (shownKey.current === null) shownKey.current = DEFAULT_FILTER_KEY;
    if (shownKey.current === filterKey) return;
    shownKey.current = filterKey;
    reload();
  }, [filterKey, serverSide, reload]);

  async function loadMore() {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const request = requestRef.current;
    try {
      // A server that does not filter takes no bounds: its offsets count from its newest entry
      const res = await query(loaded, serverSideRef.current ? olderBoundsRef.current : undefined);
      if (request !== requestRef.current) return;
      const viewer = containerRef.current;
      if (viewer) keepFromBottomRef.current = viewer.scrollHeight - viewer.scrollTop;
      setLogs(prev => {
        const next = [...[...res.entries].reverse(), ...prev];
        keepRef.current = Math.max(MAX_TAIL_ENTRIES, next.length);
        return next;
      });
      setLoaded(prev => prev + res.entries.length);
      setInfo(prev => (prev ? { ...prev, total: res.total, hasMore: res.hasMore } : prev));
      setError(null);
    } catch (err) {
      setError({ ...(err instanceof Error ? { message: err.message } : { key: 'logs.loadMoreFailed' as const }), more: true });
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  // Stream live log events
  useEffect(() => {
    const unsub = subscribe('log:entry', (event) => {
      const entry = event.data as unknown as LogEntry;
      if (!entry.timestamp || !entry.level || !entry.message) return;
      // A filtered history only takes what matches; otherwise every entry is kept and the page filters.
      if (serverSideRef.current && !acceptsLiveEntry(entry, filtersRef.current)) return;
      if (pausedRef.current) {
        heldRef.current.push(entry);
        if (heldRef.current.length > MAX_TAIL_ENTRIES) heldRef.current.splice(0, heldRef.current.length - MAX_TAIL_ENTRIES);
        setHeld(heldRef.current.length);
      } else {
        setLogs(prev => [...prev, entry]);
      }
      // A server that does not filter pages from its newest entry, so a live entry shifts its offsets
      if (!serverSideRef.current) {
        setInfo(prev => (prev && prev.total != null ? { ...prev, total: prev.total + 1 } : prev));
        setLoaded(prev => prev + 1);
      }
    });
    return unsub;
  }, [subscribe]);

  // The live tail keeps its latest entries: the oldest go (they can be loaded again as older entries)
  useEffect(() => {
    const extra = logs.length - keepRef.current;
    if (extra <= 0) return;
    setLogs(prev => prev.slice(prev.length - keepRef.current));
    setLoaded(prev => Math.max(0, prev - extra));
    setInfo(prev => (prev ? { ...prev, hasMore: true } : prev));
  }, [logs]);

  // Older entries went on top: keep the entries in view where they were. Otherwise follow the tail when auto-scrolling
  useLayoutEffect(() => {
    const viewer = containerRef.current;
    if (!viewer) return;
    if (keepFromBottomRef.current !== null) {
      viewer.scrollTop = viewer.scrollHeight - keepFromBottomRef.current;
      keepFromBottomRef.current = null;
    } else if (autoScroll) {
      viewer.scrollTop = viewer.scrollHeight;
    }
  }, [logs, autoScroll]);

  // The entry the page was opened on: its exception shown whole, brought into view once it is loaded
  const focused = useMemo(() => (focusAt ? logs.find(e => e.timestamp === focusAt) ?? null : null), [logs, focusAt]);
  // Brought into view once, as soon as its row is on the page (after the first load's skeleton)
  const scrolledToFocusRef = useRef(false);
  useEffect(() => {
    if (!focused || scrolledToFocusRef.current) return;
    const row = containerRef.current?.querySelector('[data-focused="true"]');
    if (!row) return;
    scrolledToFocusRef.current = true;
    row.scrollIntoView?.({ block: 'center' });
  });

  function togglePaused() {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    if (!next && heldRef.current.length > 0) {
      const waiting = heldRef.current;
      heldRef.current = [];
      setHeld(0);
      setLogs(prev => [...prev, ...waiting]);
    }
  }

  function toggleException(entry: LogEntry) {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(entry)) next.delete(entry);
      else next.add(entry);
      return next;
    });
  }

  async function copyEntry(entry: LogEntry) {
    try {
      await navigator.clipboard.writeText(entryLine(entry));
      setCopied(entry);
      setTimeout(() => setCopied(current => (current === entry ? null : current)), 1500);
    } catch {
      // Clipboard refused (insecure context or permission): nothing to show
    }
  }

  function toggleLevel(level: Level) {
    setEnabledLevels(prev => {
      const next = new Set(prev);
      if (next.has(level)) {
        if (next.size > 1) next.delete(level);
      } else {
        next.add(level);
      }
      return next;
    });
  }

  const filteredLogs = logs.filter(entry => matchesFilters(entry, filters));

  // Keep the URL in step with the filters
  const urlParams = filtersToParams(filters).toString();
  useEffect(() => {
    setParams(new URLSearchParams(urlParams), { replace: true });
  }, [urlParams, setParams]);

  /** A column of the volume chart was picked: show its span. */
  function pickSpan(from: number, to: number) {
    setRange('custom');
    setCustomFrom(toLocalInput(from));
    setCustomTo(toLocalInput(to));
  }

  const services = info?.services ?? [];
  const showServiceFilter = serverSide && (services.length > 1 || info?.persistent === true);
  // Every filtering server takes a time range; the in-memory history only reaches back as far as it holds
  const showRange = serverSide;
  const showService = services.length > 1 || new Set(logs.map(e => e.service).filter(Boolean)).size > 1;

  function handleExport() {
    const content = filteredLogs.map(entryLine).join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `server-logs-${new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const canLoadMore = info !== null && canLoadOlder(info, loaded);
  const storeText = info?.store
    ? info.persistent ? t('logs.storePersistent', { store: storeName(info.store) }) : t('logs.storeMemory')
    : null;

  return (
    <div>
      <PageHeader
        title={t('nav.logs')}
        subtitle={storeText
          ? `${t('logs.shown', { count: filteredLogs.length })} · ${storeText}`
          : t('logs.shown', { count: filteredLogs.length })}
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={handleExport}
              disabled={filteredLogs.length === 0}
              title={t('logs.exportTitle')}
              className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40"
            >
              {t('logs.export')}
            </button>
          </div>
        }
      />

      <div className="p-4 sm:p-6 space-y-4">
        {serverSide && (
          <LogVolume
            filters={{ levels: enabledLevels, search: serverSearch, service, range, customFrom, customTo }}
            search={serverSearch}
            onPick={pickSpan}
          />
        )}

        {/* Filters */}
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2" role="group" aria-label={t('logs.levels')}>
            {ALL_LEVELS.map(level => (
              <button
                key={level}
                onClick={() => toggleLevel(level)}
                aria-pressed={enabledLevels.has(level)}
                title={t(enabledLevels.has(level) ? 'logs.hideLevel' : 'logs.showLevel', { level })}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                  enabledLevels.has(level)
                    ? `${LEVEL_BG[level]} ${LEVEL_COLORS[level]} border-current/30`
                    : 'bg-surface/75 text-subtle border-border'
                }`}
              >
                {level}
              </button>
            ))}
          </div>

          <input
            type="text"
            placeholder={t('logs.search')}
            aria-label={t('logs.search')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className={`flex-1 max-w-sm placeholder-subtle ${CONTROL}`}
          />

          {showServiceFilter && (
            <Select
              label={t('logs.service')}
              options={[{ value: '', label: t('logs.allServices') }, ...services.map(name => ({ value: name, label: name }))]}
              value={service}
              onChange={setService}
              onClear={service ? () => setService('') : undefined}
              searchable={services.length > 8}
            />
          )}

          {showRange && (
            <Select<Range>
              label={t('logs.range')}
              options={RANGES.map(r => ({ value: r, label: t(RANGE_LABELS[r]) }))}
              value={range}
              onChange={setRange}
            />
          )}

          {showRange && range === 'custom' && (
            <div className="flex items-center gap-2 text-xs text-muted">
              <label className="flex items-center gap-1">
                {t('logs.from')}
                <input type="datetime-local" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className={CONTROL} />
              </label>
              <label className="flex items-center gap-1">
                {t('logs.to')}
                <input type="datetime-local" value={customTo} onChange={e => setCustomTo(e.target.value)} className={CONTROL} />
              </label>
            </div>
          )}
        </div>

        {(initialLoading || reloading) && <LogLinesSkeleton label={t('logs.loading')} />}
        {error && (
          <ErrorState
            error={'message' in error ? error.message : t(error.key)}
            onRetry={error.more ? () => void loadMore() : reload}
          />
        )}

        {/* Log Viewer */}
        {!initialLoading && !reloading && (
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <span className="text-sm font-medium text-heading">{t('logs.output')}</span>
              <div className="flex items-center gap-2">
              <button
                onClick={togglePaused}
                aria-pressed={paused}
                title={t('logs.pauseTitle')}
                className={`text-[10px] px-2 py-0.5 rounded ${paused ? 'bg-warning/20 text-warning' : 'bg-control text-muted'}`}
              >
                {paused ? (held > 0 ? t('logs.resumeHeld', { count: held }) : t('logs.resume')) : t('logs.pause')}
              </button>
              <button
                onClick={() => setAutoScroll(!autoScroll)}
                aria-pressed={autoScroll}
                title={t('logs.autoScrollTitle')}
                className={`text-[10px] px-2 py-0.5 rounded ${autoScroll ? 'bg-primary/20 text-accent' : 'bg-control text-muted'}`}
              >
                {autoScroll ? t('logs.autoScrollOn') : t('logs.autoScrollOff')}
              </button>
              </div>
            </div>
            <div className="relative">
            <div
              ref={containerRef}
              onScroll={() => {
                if (!containerRef.current) return;
                const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
                setAutoScroll(scrollHeight - scrollTop - clientHeight < 60);
                if (scrollTop < LOAD_OLDER_THRESHOLD_PX && canLoadMore && scrollHeight > clientHeight) void loadMore();
              }}
              className="overflow-y-auto max-h-[60vh] p-3 font-mono text-xs leading-5"
            >
              {/* Older entries: loaded when scrolling to the top, or with this button */}
              {canLoadMore && (
                <div className="flex justify-center pb-2">
                  <button
                    onClick={() => void loadMore()}
                    disabled={loadingMore}
                    className="px-3 py-1 rounded-lg bg-control hover:bg-control-hover text-[11px] font-sans text-accent transition-colors disabled:opacity-50"
                  >
                    {loadingMore
                      ? <span className="inline-flex items-center gap-1.5"><Spinner size={11} />{t('common.loading')}</span>
                      : info?.total != null
                        ? t('logs.loadOlder', { remaining: Math.max(info.total - loaded, 0) })
                        : t('logs.loadOlderMore')}
                  </button>
                </div>
              )}
              {filteredLogs.length === 0 ? (
                <div className="text-subtle py-4 text-center">{t('logs.noMatches')}</div>
              ) : (
                filteredLogs.map(entry => (
                  <div
                    key={entryKey(entry)}
                    data-focused={entry === focused || undefined}
                    className={`group flex flex-wrap sm:flex-nowrap items-start gap-2 py-0.5 rounded px-1 ${
                      entry === focused ? 'bg-error/10 ring-1 ring-error/50' : 'hover:bg-control'
                    }`}
                  >
                    <time dateTime={entry.timestamp} className="text-subtle shrink-0 text-[10px]">
                      {formatDate(entry.timestamp, TIMESTAMP_FORMAT)}
                    </time>
                    <span className={`shrink-0 font-bold w-12 text-[10px] ${LEVEL_COLORS[entry.level] ?? 'text-muted'}`}>
                      {entry.level}
                    </span>
                    {showService && entry.service && (
                      <span className="shrink-0 text-[10px] px-1 rounded bg-control text-muted max-w-[80px] sm:max-w-[120px] truncate" title={entry.service}>
                        {entry.service}
                      </span>
                    )}
                    {entry.copy && (
                      <span className="shrink-0 text-[10px] px-1 rounded bg-info/20 text-info max-w-[120px] sm:max-w-[220px] truncate" title={t('logs.fromCopy', { copy: entry.instanceId ? `${entry.copy} (${entry.instanceId})` : entry.copy })} data-testid="log-copy">
                        {/* Two copies can share a host: the start of the id tells them apart */}
                        {entry.instanceId ? `${entry.copy} · ${entry.instanceId.slice(0, 8)}` : entry.copy}
                      </span>
                    )}
                    {entry.source && (
                      <span className="text-subtle shrink-0 text-[10px] max-w-[80px] sm:max-w-[120px] truncate" title={entry.source}>
                        [{entry.source}]
                      </span>
                    )}
                    {/* On a phone the message takes its own line below the time, level and source */}
                    <div className={`flex-1 min-w-0 max-sm:min-w-[12rem] ${LEVEL_COLORS[entry.level] ?? 'text-text'}`}>
                      <span className="whitespace-pre-wrap break-all">{highlight(entry.message, search)}</span>
                      {entry.exception && (() => {
                        const { preview, hidden } = exceptionPreview(entry.exception);
                        // The entry the page was opened on starts open; its toggle closes it
                        const open = hidden === 0 || expanded.has(entry) !== (entry === focused);
                        return (
                          <>
                            <pre className="mt-0.5 text-[10px] text-muted whitespace-pre-wrap break-all">
                              {open ? entry.exception : preview}
                            </pre>
                            {hidden > 0 && (
                              <button onClick={() => toggleException(entry)} className="text-[10px] font-sans text-accent hover:underline">
                                {open ? t('logs.hideException') : t('logs.showException', { count: hidden })}
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <button
                      onClick={() => void copyEntry(entry)}
                      title={t('logs.copyTitle')}
                      className="shrink-0 text-[10px] font-sans px-1.5 rounded bg-control text-muted hover:text-text opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      {copied === entry ? t('logs.copied') : t('logs.copy')}
                    </button>
                  </div>
                ))
              )}
            </div>
            {!autoScroll && filteredLogs.length > 0 && (
              <button
                onClick={() => setAutoScroll(true)}
                className="absolute bottom-3 right-5 px-3 py-1 text-[11px] rounded-full bg-primary hover:bg-primary-hover text-on-primary shadow-lg transition-colors"
              >
                {t('logs.jumpToNewest')}
              </button>
            )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const LINE_WIDTHS = ['72%', '54%', '88%', '64%', '80%', '46%', '70%', '60%'];

/** Place of the log viewer (header, then lines: time, level, message) while the first page loads. */
function LogLinesSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="bg-surface border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3.5 border-b border-border flex justify-between">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-3.5 w-28" />
      </div>
      <div className="p-3 space-y-2.5">
        {LINE_WIDTHS.map((width, i) => (
          <div key={i} className="flex items-center gap-2">
            <Skeleton className="h-2.5 w-28 shrink-0" />
            <Skeleton className="h-2.5 w-9 shrink-0" />
            <Skeleton className="h-2.5" style={{ width }} />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}
