import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge, ButtonGroup, ChipList, ConfirmDialog, DataTable, EmptyState, ErrorState, PageHeader, Pagination, RevokeIcon, SkeletonTable, Tooltip, useApi, useAsync, useClampPage, useConsole, useQueryPaging, useQueryParams,
} from '@qodalis/console-kit';
import NewTokenModal from './NewTokenModal';
import { getApiTokens, getPermissions, revokeApiToken, type ApiTokenView, type CliPermission } from './api';
import { useI18n } from './i18n';
import { errorMessage, isLinkedTerminal, linkedClient, tokenState } from './tokenInfo';

const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40';
const INPUT = 'w-full px-3 py-2 text-sm bg-control border border-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary/50';
const PRIMARY_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors';

/** A search box that applies its text to the page's query 300 ms after typing stops. */
function SearchBox({ value, onApply, label }: { value: string; onApply: (value: string) => void; label: string }) {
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
  return <input type="search" value={text} onChange={e => setText(e.target.value)} placeholder={label} aria-label={label} className={`${INPUT} max-w-xs`} autoComplete="off" />;
}

/** API tokens of the signed-in user (or of everyone): terminals linked to the server, MCP clients, CI, scripts. */
export default function TokensPage() {
  const { t, formatDate, formatRelative, formatNumber } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  // Every user sees their own tokens; everyone's needs tokens:read
  const canReadAll = hasPermission('tokens:read');
  const [params, setParams] = useQueryParams();
  const all = canReadAll && params.get('all') === 'true';
  const paging = useQueryPaging();
  const query = params.get('q') ?? '';
  const user = params.get('user') ?? '';
  const { data, loading, error, refetch, refresh } = useAsync(
    async () => ({ list: await getApiTokens(api, { page: paging.page + 1, size: paging.pageSize, all, q: query, user }), now: Date.now() }),
    [api, all, query, user, paging.page, paging.pageSize],
  );
  useClampPage(paging, data?.list.total);
  const [revoking, setRevoking] = useState<ApiTokenView | null>(null);
  const [busy, setBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // The server's permissions: descriptions for the chips, and the new-token dialog's list. Servers before
  // 1.0.0-beta.29 have none (chips stay plain)
  const [catalog, setCatalog] = useState<CliPermission[] | undefined>(undefined);
  const descriptions = useMemo(() => new Map((catalog ?? []).map(e => [e.name.toLowerCase(), e.description])), [catalog]);

  useEffect(() => {
    let active = true;
    getPermissions(api)
      .then(entries => { if (active) setCatalog(entries); })
      .catch(() => {});
    return () => { active = false; };
  }, [api]);

  const tokens = data?.list.items ?? [];
  const total = data?.list.total ?? 0;
  // Linked terminals are counted on the page: shown only when the page holds every token
  const linked = total === tokens.length ? tokens.filter(isLinkedTerminal).length : 0;
  // Servers count requests only with their public-api plugin: the column appears when any token has a count
  const counted = tokens.some(tk => tk.usage);

  // A changed filter starts from the first page
  const setAll = (value: boolean) => setParams(prev => {
    const next = new URLSearchParams(prev);
    next.delete('page');
    if (value) next.set('all', 'true');
    else next.delete('all');
    return next;
  });
  const setQuery = useCallback((value: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    next.delete('page');
    if (value) next.set('q', value);
    else next.delete('q');
    return next;
  }), [setParams]);

  function openRevoke(token: ApiTokenView) {
    setRevokeError(null);
    setRevoking(token);
  }

  async function confirmRevoke() {
    if (!revoking) return;
    setBusy(true);
    try {
      await revokeApiToken(api, revoking.id);
      setRevoking(null);
      refresh();
    } catch (err) {
      setRevokeError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: 'name',
      header: t('tokens.name'),
      sortValue: (tk: ApiTokenView) => tk.name.toLowerCase(),
      render: (tk: ApiTokenView) => isLinkedTerminal(tk) ? (
        <div className="min-w-[11rem]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span aria-hidden>🔗</span>
            <span className="text-sm text-heading">{linkedClient(tk)}</span>
            <span className="whitespace-nowrap"><Badge variant="info">{t('tokens.linkedTerminal')}</Badge></span>
          </div>
          <div className="text-[11px] font-mono text-subtle mt-0.5">{tk.name}</div>
        </div>
      ) : tk.audience === 'host' ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-sm text-accent">{tk.name}</span>
          <span className="whitespace-nowrap" title={t('tokens.hostTokenHint')}><Badge variant="neutral">{t('tokens.hostToken')}</Badge></span>
        </span>
      ) : (
        <span className="font-mono text-sm text-accent">{tk.name}</span>
      ),
    },
    ...(all ? [{
      key: 'owner',
      header: t('tokens.owner'),
      sortValue: (tk: ApiTokenView) => tk.userName,
      render: (tk: ApiTokenView) => <span className="text-xs">{tk.userName}</span>,
    }] : []),
    {
      key: 'created',
      header: t('tokens.created'),
      sortValue: (tk: ApiTokenView) => tk.createdAt,
      render: (tk: ApiTokenView) => <span className="text-xs text-muted whitespace-nowrap" title={formatDate(tk.createdAt)}>{formatDate(tk.createdAt, { dateStyle: 'medium' })}</span>,
    },
    {
      key: 'lastUsed',
      header: t('tokens.lastUsed'),
      sortValue: (tk: ApiTokenView) => tk.lastUsedAt ?? undefined,
      render: (tk: ApiTokenView) => tk.lastUsedAt
        ? <span className="text-xs text-muted whitespace-nowrap" title={formatDate(tk.lastUsedAt)}>{formatRelative(tk.lastUsedAt)}</span>
        : <span className="text-xs text-subtle">{t('tokens.neverUsed')}</span>,
    },
    ...(counted ? [{
      key: 'requestsToday',
      header: t('tokens.requestsToday'),
      className: 'text-right',
      sortValue: (tk: ApiTokenView) => tk.usage?.today,
      render: (tk: ApiTokenView) => tk.usage ? (
        <Tooltip content={() => t('tokens.last30Days', { total: formatNumber(tk.usage!.last30Days) })}>
          {describedBy => (
            <span tabIndex={0} aria-describedby={describedBy} className="text-xs tabular-nums text-text rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
              {formatNumber(tk.usage!.today)}
            </span>
          )}
        </Tooltip>
      ) : <span className="text-xs text-subtle">–</span>,
    }] : []),
    {
      key: 'expires',
      header: t('tokens.expires'),
      sortValue: (tk: ApiTokenView) => tk.expiresAt ?? Number.MAX_SAFE_INTEGER,
      render: (tk: ApiTokenView) => {
        if (tk.expiresAt === null) return <span className="text-xs text-subtle">{t('tokens.neverExpires')}</span>;
        const state = tokenState(tk, data?.now ?? 0);
        return (
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted whitespace-nowrap" title={formatDate(tk.expiresAt)}>
            {formatDate(tk.expiresAt, { dateStyle: 'medium' })}
            {state === 'expired' && <Badge variant="error">{t('tokens.expired')}</Badge>}
            {state === 'expiring' && <Badge variant="warning">{t('tokens.expiringSoon')}</Badge>}
          </span>
        );
      },
    },
    {
      key: 'permissions',
      header: t('tokens.permissions'),
      render: (tk: ApiTokenView) => (
        <ChipList
          items={(tk.permissions ?? []).map(p => ({ key: p, label: p, title: descriptions.get(p.toLowerCase()) }))}
          max={3}
          className="max-w-[18rem]"
          label={t('tokens.permissions')}
          title={t('tokens.permissionsOf', { name: tk.name })}
          empty={t('tokens.allPermissions')}
        />
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (tk: ApiTokenView) => (
        <ButtonGroup
          label={t('tokens.rowActions', { name: tk.name })}
          labels="sm"
          items={[{
            key: 'revoke', label: t('tokens.revoke'), ariaLabel: t('tokens.revokeNamed', { name: tk.name }), icon: <RevokeIcon />,
            tone: 'danger', disabled: busy && revoking?.id === tk.id, onClick: () => openRevoke(tk),
          }]}
        />
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title={t('tokens.title')}
        subtitle={data ? t('tokens.subtitle', { count: total }) + (linked ? ` · ${t('tokens.linkedCount', { count: linked })}` : '') : t('tokens.loadingPage')}
        actions={
          <>
            <SearchBox value={query} onApply={v => setQuery(v.trim())} label={t('tokens.search')} />
            {canReadAll && (
              <label className="inline-flex items-center gap-2 text-xs text-muted">
                <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} className="accent-primary" />
                {t('tokens.allUsers')}
              </label>
            )}
            <button onClick={refetch} className={BUTTON}>{t('tokens.refresh')}</button>
            <button onClick={() => setCreating(true)} className={PRIMARY_BUTTON}>{t('tokens.newToken')}</button>
          </>
        }
      />
      <div className="p-4 sm:p-6 space-y-4">
        <p className="text-xs text-subtle max-w-3xl">{t('tokens.hint')}</p>
        {loading && !data && <SkeletonTable rows={4} columns={columns.length} label={t('tokens.loading')} />}
        {error && <ErrorState title={t('tokens.error', { message: errorMessage(new Error(error)) })} onRetry={refetch} />}
        {data && tokens.length === 0 && !error && (
          <div role="status"><EmptyState className="bg-surface border border-border rounded-xl" message={query || user ? t('tokens.nothingFound') : t('tokens.none')} /></div>
        )}
        {data && tokens.length > 0 && (
          <DataTable columns={columns} data={tokens} keyExtractor={tk => tk.id} defaultSort={{ key: 'created', direction: 'desc' }} />
        )}
        {data && <Pagination page={paging.page} pageSize={paging.pageSize} total={total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />}
      </div>

      <NewTokenModal open={creating} onClose={() => setCreating(false)} onCreated={() => refresh()} catalog={catalog} />

      <ConfirmDialog
        open={revoking !== null}
        tone="danger"
        title={t('tokens.revokeTitle')}
        message={revoking && (isLinkedTerminal(revoking) ? t('tokens.revokeLinked', { name: linkedClient(revoking) }) : t('tokens.revokeConfirm', { name: revoking.name }))}
        confirmLabel={t('tokens.revoke')}
        busyLabel={t('tokens.revoking')}
        busy={busy}
        error={revokeError}
        onConfirm={confirmRevoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}
