import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  ConnectionDialog, EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable, deleteConnection, getConnection, listConnections,
  loadConnectionTypes, setDefaultConnection, testConnection,
} from '@qodalis/console-kit';
import type { Connection, ConnectionType, ConnectionUsage, ConnectionUsedByCounts, RestartNeeded } from '@qodalis/console-kit';
import { kindName } from '@qodalis/console-kit';
import { consoleKitApi } from '../../api/kitApi';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import DropdownMenu, { type DropdownMenuItem } from '../../components/DropdownMenu';
import HeaderOrToolbar from '../../components/HeaderOrToolbar';
import { useConfirm } from '../../components/useConfirm';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n, type MessageKey, type MessageParams } from '../../i18n';
import { serverMessage } from '../../api/auth';

const WRITE = 'connections:write';
const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY = 'px-3 py-1.5 text-xs rounded-lg bg-primary text-on-primary hover:bg-primary-hover transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const MENU_BUTTON = 'px-2 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const isCounts = (value: Connection['usedBy']): value is ConnectionUsedByCounts => !!value && !Array.isArray(value);

type Notice = { kind: 'status' | 'alert'; text: ReactNode };

/** What a consumer of a connection is called: `provider / section / key`, a data source, a plugin. */
function usageText(use: ConnectionUsage | RestartNeeded, t: (key: MessageKey, params?: MessageParams) => string): string {
  if (use.kind === 'source') return t('connections.usageSource', { source: use.source ?? '' });
  if (use.kind === 'plugin') return t('connections.usagePlugin', { plugin: use.plugin ?? '' });
  return t('connections.usageSetting', { path: [use.provider, use.section, use.key].filter(Boolean).join(' / ') });
}

function UsageList({ uses }: { uses: readonly (ConnectionUsage | RestartNeeded)[] }) {
  const { t } = useI18n();
  return (
    <ul className="list-disc pl-5 space-y-0.5 text-xs">
      {uses.map((use, index) => (
        <li key={index}>
          {usageText(use, t)}
          {'requiresRestart' in use && use.requiresRestart && <span className="text-subtle"> ({t('connections.needsRestart')})</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Connections (a tab of System; `embedded` leaves out the page header the tab bar replaces): the records the server's plugins and data sources use by name (spec 4.1), paged with the pager and the
 * search in the URL. A stored row can be edited, made the default of its kind and deleted (the confirmation lists what
 * uses it and offers to delete anyway); a row from code or from a plugin can only be tested. After a change that needs a
 * restart the page names what has to be restarted.
 */
export default function ConnectionsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t, formatRelative, formatDate } = useI18n();
  const { hasPermission } = useExtensions();
  const canWrite = hasPermission(WRITE);
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const paging = useSearchPaging();
  const { page, pageSize } = paging;
  const [types, setTypes] = useState<ConnectionType[]>([]);
  const [editing, setEditing] = useState<Connection | 'new' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [restart, setRestart] = useState<RestartNeeded[]>([]);
  const [testing, setTesting] = useState<string | null>(null);
  // The connection just created: its row is highlighted until the next change of the list
  const [created, setCreated] = useState<string | null>(null);

  const fetcher = useCallback(() => listConnections(consoleKitApi, { page: page + 1, size: pageSize, q: q || undefined }), [page, pageSize, q]);
  const list = useApi(fetcher, [fetcher]);
  useClampSearchPage(paging, list.data?.total);
  useEffect(() => {
    let current = true;
    loadConnectionTypes(consoleKitApi).then(found => { if (current) setTypes(found); }, () => {});
    return () => { current = false; };
  }, []);

  const typeTitle = (id: string) => types.find(type => type.id === id)?.title ?? id;
  const items = list.data?.items ?? [];
  const search = (value: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (value) next.set('q', value);
    else next.delete('q');
    next.delete('page');
    return next;
  }, { replace: true });

  const fail = (err: unknown) => setNotice({ kind: 'alert', text: t('connections.actionFailed', { message: serverMessage(err) }) });

  const runTest = async (row: Connection) => {
    setTesting(row.name);
    setNotice(null);
    try {
      const result = await testConnection(consoleKitApi, { name: row.name });
      if (!result.ok) setNotice({ kind: 'alert', text: t('connections.testFailed', { name: row.name, message: result.message ?? '' }) });
      else setNotice({ kind: 'status', text: t(result.level === 'reachable' ? 'connections.testReachable' : 'connections.testPassed', { name: row.name }) });
    } catch (err) {
      setNotice({ kind: 'alert', text: t('connections.testFailed', { name: row.name, message: serverMessage(err) }) });
    } finally {
      setTesting(null);
      void list.refresh();
    }
  };

  const makeDefault = async (row: Connection) => {
    setNotice(null);
    try {
      await setDefaultConnection(consoleKitApi, row.name);
      void list.refresh();
    } catch (err) {
      fail(err);
    }
  };

  const remove = async (row: Connection) => {
    setNotice(null);
    let uses: ConnectionUsage[] = [];
    try {
      const detail = await getConnection(consoleKitApi, row.name);
      if (Array.isArray(detail.usedBy)) uses = detail.usedBy;
    } catch {
      // Without the list the plain delete decides: the server refuses a used connection (409 in_use)
    }
    const used = uses.length > 0;
    await confirm({
      title: t('connections.deleteTitle', { name: row.name }),
      message: used
        ? <div className="space-y-2"><p>{t('connections.deleteUsedMessage', { name: row.name })}</p><UsageList uses={uses} /></div>
        : t('connections.deleteMessage'),
      confirmLabel: used ? t('connections.deleteAnyway') : t('connections.deleteConfirm'),
      cancelLabel: t('connections.cancel'),
      tone: 'danger',
      onConfirm: async () => {
        await deleteConnection(consoleKitApi, row.name, used);
        void list.refresh();
      },
    });
  };

  const saved = (record: Connection & { restartNeeded?: RestartNeeded[] }) => {
    setRestart(record.restartNeeded ?? []);
    setCreated(editing === 'new' ? record.name : null);
    void list.refresh();
  };

  const rowMenu = (row: Connection): DropdownMenuItem[] => {
    const fixedInCode = items.some(other => other.kind === row.kind && other.defaultInCode);
    return [
      { key: 'edit', label: t('connections.edit'), onSelect: () => setEditing(row) },
      ...(!row.isDefault && !fixedInCode ? [{ key: 'default', label: t('connections.makeDefault'), onSelect: () => void makeDefault(row) }] : []),
      { key: 'delete', label: t('connections.delete'), tone: 'danger' as const, onSelect: () => void remove(row) },
    ];
  };

  const usedBy = (row: Connection) => {
    if (!isCounts(row.usedBy) || row.usedBy.total === 0) return <span className="text-xs text-subtle">{t('connections.notUsed')}</span>;
    const { total, settings, sources } = row.usedBy;
    const others = total - settings - sources;
    const parts = [
      settings > 0 && t('connections.usedSettings', { count: settings }),
      sources > 0 && t('connections.usedSources', { count: sources }),
      others > 0 && t('connections.usedOthers', { count: others }),
    ].filter(Boolean);
    return <span className="flex flex-col text-xs text-text">{parts.map(part => <span key={String(part)}>{part}</span>)}</span>;
  };

  const lastTest = (row: Connection) => {
    const test = row.lastTest;
    if (!test) return <span className="text-xs text-subtle">{t('connections.neverTested')}</span>;
    const when = test.at ? formatRelative(test.at) : '';
    return (
      <span className={`text-xs ${test.ok ? 'text-success' : 'text-error'}`} title={[test.message, test.at ? formatDate(test.at) : ''].filter(Boolean).join(' · ') || undefined}>
        {t(test.ok ? 'connections.lastPassed' : 'connections.lastFailed', { when }).trim()}
      </span>
    );
  };

  return (
    <div>
      <HeaderOrToolbar
        embedded={embedded}
        title={t('connections.title')}
        subtitle={t('connections.subtitle')}
        actions={canWrite ? <button type="button" className={PRIMARY} onClick={() => setEditing('new')}>{t('connections.newConnection')}</button> : undefined}
      />
      <div className={embedded ? 'space-y-4' : 'p-4 sm:p-6 space-y-4'}>
        {notice && <div role={notice.kind} className={`rounded-lg border px-3 py-2 text-xs ${notice.kind === 'alert' ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{notice.text}</div>}
        {restart.length > 0 && (
          <div role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning space-y-2">
            <p>{t('connections.restartNotice')}</p>
            <UsageList uses={restart} />
            <button type="button" className={BUTTON} onClick={() => setRestart([])}>{t('connections.dismiss')}</button>
          </div>
        )}
        <SearchBox value={q} onApply={search} label={t('connections.search')} />
        {list.loading && !list.data ? (
          <SkeletonTable rows={5} columns={5} />
        ) : !list.data ? (
          <ErrorState title={t('connections.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : (
          <>
            <DataTable
              data={items}
              keyExtractor={row => row.name}
              highlight={row => row.name === created}
              emptyMessage={<EmptyState message={q ? t('connections.noMatch', { q }) : t('connections.noConnections')} />}
              columns={[
                {
                  key: 'name', header: t('connections.colName'),
                  render: (row: Connection) => (
                    <div className="min-w-0">
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-heading">{row.name}</span>
                        {row.origin === 'code' && <Badge variant="neutral">{t('connections.fromCode')}</Badge>}
                        {row.origin === 'plugin' && <Badge variant="neutral">{t('connections.fromPlugin')}</Badge>}
                      </span>
                      {row.description && <p className="text-[11px] text-subtle break-words">{row.description}</p>}
                    </div>
                  ),
                },
                { key: 'type', header: t('connections.colType'), className: 'hidden sm:table-cell', render: (row: Connection) => <span className="text-xs text-text">{typeTitle(row.type)}</span> },
                {
                  key: 'default', header: t('connections.colDefault'),
                  render: (row: Connection) => (row.isDefault
                    ? <span className="inline-flex flex-wrap items-center gap-2"><Badge variant="success" dot>{t('connections.defaultFor', { kind: kindName(row.kind) })}</Badge>{row.defaultInCode && <span className="text-[11px] text-subtle">{t('connections.defaultInCode')}</span>}</span>
                    : null),
                },
                { key: 'usedBy', header: t('connections.colUsedBy'), className: 'hidden md:table-cell', render: usedBy },
                { key: 'lastTest', header: t('connections.colLastTest'), className: 'hidden lg:table-cell', render: lastTest },
                {
                  key: 'actions', header: t('connections.colActions'), className: 'w-px whitespace-nowrap',
                  render: (row: Connection) => (!canWrite ? null : (
                    <span className="inline-flex items-center gap-2">
                      <button type="button" className={BUTTON} disabled={testing === row.name} aria-label={t('connections.testFor', { name: row.name })} onClick={() => void runTest(row)}>{t('connections.test')}</button>
                      {row.origin === 'stored' && (
                        <DropdownMenu items={rowMenu(row)} label={t('connections.actionsFor', { name: row.name })} align="end" buttonClassName={MENU_BUTTON}>⋯</DropdownMenu>
                      )}
                    </span>
                  )),
                },
              ]}
            />
            <Pagination page={page} pageSize={pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
      {editing && (
        <ConnectionDialog
          api={consoleKitApi}
          connection={editing === 'new' ? undefined : editing}
          onSaved={saved}
          onClose={() => setEditing(null)}
        />
      )}
      {dialog}
    </div>
  );
}
