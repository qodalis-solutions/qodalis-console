import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  API_PAGE_SIZES, DropdownMenu, Pagination, SearchBox, copyText, useClampPage, useConfirm, useConsole, useQueryPaging,
  type DropdownMenuItem,
} from '@qodalis/console-kit';
import type { DataExplorerSource } from '../api';
import { useI18n } from '../i18n';
import { loadHistory, onHistoryChange, saveHistory, searchHistory, type HistoryEntry, type HistoryOutcome } from '../state/history';
import { BUTTON } from '../ui';
import { firstLine, shortTime } from './format';

export interface HistoryListProps {
  source: DataExplorerSource;
  /** The entry opens in a new query tab. */
  onOpen: (entry: HistoryEntry) => void;
  /** The text goes into the active editor at the cursor (absent when the active tab has no editor). */
  onInsert?: (entry: HistoryEntry) => void;
  /** The text opens in a new tab and runs. */
  onRun: (entry: HistoryEntry) => void;
}

const MENU_BUTTON = 'px-1.5 py-0.5 rounded text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const OUTCOME_STYLE: Record<HistoryOutcome, string> = { ok: 'text-success', failed: 'text-error', refused: 'text-warning', cancelled: 'text-subtle' };

function OutcomeIcon({ outcome, label }: { outcome: HistoryOutcome; label: string }) {
  return (
    <svg role="img" aria-label={label} width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 mt-0.5 ${OUTCOME_STYLE[outcome]}`}>
      <title>{label}</title>
      {outcome === 'ok' && <path d="M2 6.5l2.6 2.6L10 3.5" />}
      {outcome === 'failed' && <path d="M3 3l6 6M9 3l-6 6" />}
      {outcome === 'refused' && <><circle cx="6" cy="6" r="4.2" /><path d="M3 9l6-6" /></>}
      {outcome === 'cancelled' && <rect x="3" y="3" width="6" height="6" rx="1" />}
    </svg>
  );
}

/**
 * The History list of the left pane: what ran on the active source, newest first (kept in the browser), searched by text
 * and paged in the browser (`?historypage=`, `?historysize=`). Open, insert, run again, copy and remove per entry, and a
 * Clear history button (asks first).
 */
export default function HistoryList({ source, onOpen, onInsert, onRun }: HistoryListProps) {
  const { t, formatDate, formatRelative, formatNumber } = useI18n();
  const { user, apiBase, notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'history', sizes: API_PAGE_SIZES });
  const [q, setQ] = useState('');
  const [version, setVersion] = useState(0);
  const name = source.name;

  useEffect(() => onHistoryChange(() => setVersion(n => n + 1)), []);
  // Another window ran something: its entries are read again
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key.includes('.history.')) setVersion(n => n + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => loadHistory(user.id, apiBase, name), [user.id, apiBase, name, version]);
  const found = useMemo(() => searchHistory(all, q), [all, q]);
  useClampPage(paging, found.length);
  const shown = found.slice(paging.page * paging.pageSize, (paging.page + 1) * paging.pageSize);
  const firstPage = () => { if (paging.page !== 0) paging.setPage(0); };
  // Another source has its own list: back to the first page
  const lastSource = useRef(name);
  useEffect(() => {
    if (lastSource.current === name) return;
    lastSource.current = name;
    firstPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const remove = useCallback((entry: HistoryEntry) => {
    saveHistory(user.id, apiBase, name, loadHistory(user.id, apiBase, name).filter(e => e.id !== entry.id));
  }, [user.id, apiBase, name]);

  async function clear() {
    const ok = await confirm({
      title: t('saved.clearTitle', { source: name }),
      message: t('saved.clearMessage'),
      confirmLabel: t('saved.clearConfirm'),
      cancelLabel: t('saved.cancel'),
      tone: 'danger',
    });
    if (ok) saveHistory(user.id, apiBase, name, []);
  }

  const menuFor = (entry: HistoryEntry): DropdownMenuItem[] => [
    { key: 'open', label: t('saved.historyOpen'), onSelect: () => onOpen(entry) },
    ...(onInsert ? [{ key: 'insert', label: t('saved.historyInsert'), onSelect: () => onInsert(entry) }] : []),
    { key: 'run', label: t('saved.historyRun'), onSelect: () => onRun(entry), ...(entry.truncated ? { disabled: true, title: t('saved.historyTruncated') } : {}) },
    { key: 'copy', label: t('saved.historyCopy'), onSelect: () => void copyText(entry.text).then(ok => notify(ok ? t('saved.copied') : t('saved.copyFailed'), ok ? 'success' : 'error')) },
    { key: 'remove', label: t('saved.historyRemove'), tone: 'danger', onSelect: () => remove(entry) },
  ];

  return (
    <div className="space-y-2 min-w-0">
      <SearchBox value={q} onApply={value => { setQ(value); firstPage(); }} label={t('saved.historySearch')} className="sm:!w-full" inputClassName="!py-1 !text-xs" />
      {found.length === 0 ? (
        <p className="text-xs text-subtle">{q ? t('saved.historyEmptySearch', { q }) : t('saved.historyEmpty')}</p>
      ) : (
        <ul className="space-y-0.5" aria-label={t('saved.historyTitle')}>
          {shown.map(entry => (
            <li key={entry.id} className="flex items-start gap-1">
              <button
                type="button"
                onClick={() => onOpen(entry)}
                title={entry.text}
                className="min-w-0 flex-1 text-left px-2 py-1 rounded hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="flex items-start gap-1.5 min-w-0">
                  <OutcomeIcon outcome={entry.outcome} label={t(`saved.outcome_${entry.outcome}`)} />
                  <span className="block truncate font-mono text-xs text-text">{firstLine(entry.text)}</span>
                </span>
                <span className="block mt-0.5 pl-[18px] text-[10px] text-subtle tabular-nums">
                  <time dateTime={entry.at} title={formatDate(entry.at)}>{formatRelative(entry.at)}</time>
                  {' · '}{shortTime(entry.durationMs, formatNumber)}
                  {entry.outcome === 'ok' && <>{' · '}{t('tree.rows', { count: entry.rows })}</>}
                </span>
              </button>
              <DropdownMenu items={menuFor(entry)} label={t('saved.historyActionsFor', { text: firstLine(entry.text) })} align="end" buttonClassName={MENU_BUTTON}>
                <span aria-hidden>⋯</span>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={paging.page} pageSize={paging.pageSize} total={found.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
      {all.length > 0 && <button type="button" onClick={() => void clear()} className={BUTTON}>{t('saved.historyClear')}</button>}
      {dialog}
    </div>
  );
}
