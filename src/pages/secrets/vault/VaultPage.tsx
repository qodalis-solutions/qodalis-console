import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { API_PAGE_SIZES, Badge, ContextMenu, DropdownMenu, EmptyState, ErrorState, Pagination, SearchBox, Select, SkeletonTable, Tabs, Tree, deleteSecretFolder, getSecretsOverview, getSecretsStatus, listSecretFolders, listSecrets,
  migrateSecrets, SECRET_TYPES, useAsync, useConfirm, Checkbox } from '@qodalis/console-kit';
import type { DropdownMenuItem, ListSecretsParams, SecretFolder, SecretFolderRename, SecretMountSummary, SecretType, SecretsOverview, TreeNode } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { serverMessage } from '../../../api/auth';
import HeaderOrToolbar from '../../../components/HeaderOrToolbar';
import { useExtensions } from '../../../context/ExtensionsContext';
import { useClampSearchPage, useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import { StatusBand } from '../StatusBand';
import { FolderPathDialog, FolderRulesDialog } from './FolderDialogs';
import { MountDialog } from './MountDialog';
import { MountsView } from './MountsView';
import { stateVariant, useMountBackends, useStateLabel } from './mounts';
import { ExportDialog, TransferDialog } from './TransferDialogs';
import { useVaultFeatures } from './useVaultFeatures';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError } from './vaultError';
import { SecretPanel, StatusBadge } from './SecretPanel';
import { SecretWizard } from './SecretWizard';
import { folderOf, leafOf } from './secretName';
import { SecretTypeIcon, TYPE_KEYS } from './typeCatalog';

const PRIMARY = 'px-3 py-1.5 text-xs rounded-lg bg-primary text-on-primary hover:bg-primary-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';
const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const FIELD = 'px-2 py-1.5 text-xs bg-field border border-field-border rounded-lg text-text focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';
/** The switcher's choice for "no environment": the base values, which every environment falls back to. */
const BASE_VALUES = '$base';
const ROOT = '__root__';

type CardId = 'all' | 'expiring' | 'due' | 'expired' | 'unreadable' | 'never' | 'plain';
/** The URL parameters each card sets (and the others clear). */
const CARD_PARAMS: Record<Exclude<CardId, 'all' | 'plain'>, [string, string]> = {
  expiring: ['status', 'due_soon'], due: ['status', 'overdue'], expired: ['status', 'expired'], unreadable: ['readable', 'false'], never: ['neverUsed', 'true'],
};
const FILTER_PARAMS = ['status', 'readable', 'neverUsed'];

type Sort = NonNullable<ListSecretsParams['sort']>;

/** The folder tree: the root, the user's folders by path, and the two built-in folders last. */
export function buildFolderNodes(folders: readonly SecretFolder[], total: number, labels: { root: string; settings: string; connections: string }, mark?: (folder: SecretFolder) => ReactNode): TreeNode[] {
  const children = new Map<string, TreeNode[]>();
  const nodes = new Map<string, TreeNode>();
  const own = folders.filter(folder => !folder.builtin);
  const ensure = (path: string): TreeNode => {
    let node = nodes.get(path);
    if (node) return node;
    const found = own.find(folder => folder.path === path);
    node = { id: path, label: leafOf(path), detail: found ? String(found.count) : undefined, badge: found && mark ? mark(found) : undefined, children: [] };
    nodes.set(path, node);
    const parent = folderOf(path);
    if (parent) ensure(parent).children!.push(node);
    else (children.get('') ?? children.set('', []).get('')!).push(node);
    return node;
  };
  [...own].sort((a, b) => a.path.localeCompare(b.path)).forEach(folder => ensure(folder.path));
  const top = children.get('') ?? [];
  const builtin = folders.filter(folder => folder.builtin).map<TreeNode>(folder => ({
    id: folder.path, label: folder.builtin === 'settings' ? labels.settings : labels.connections, detail: String(folder.count), data: folder,
  }));
  return [{ id: ROOT, label: labels.root, detail: String(total), children: [...top, ...builtin] }];
}

function ancestorsOf(path: string): string[] {
  const out: string[] = [];
  for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) out.push(path.slice(0, at));
  return out;
}

/**
 * Secrets, second round (spec 1b.10): a header of cards that filter, the key state, the folder tree on the left and the list on
 * the right (server search, sort, paging, all in the URL), a secret in a side panel, and the new-secret wizard.
 */
export default function VaultPage({ embedded = false, initialOverview }: { embedded?: boolean; initialOverview?: SecretsOverview }) {
  const { t, formatRelative, formatNumber } = useI18n();
  const { hasPermission } = useExtensions();
  const canWrite = hasPermission('secrets:write');
  const canAdmin = hasPermission('secrets:admin');
  const canRead = hasPermission('secrets:read');
  const errorText = useVaultErrorText();
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging();
  const { page, pageSize } = paging;
  const q = params.get('q') ?? '';
  const folder = params.get('folder') ?? '';
  const typeFilter = SECRET_TYPES.find(type => type === params.get('type'));
  const status = params.get('status') as ListSecretsParams['status'] | null;
  const unreadableOnly = params.get('readable') === 'false';
  const neverUsed = params.get('neverUsed') === 'true';
  const showManaged = params.get('managed') === '1';
  const sort = (['name', 'updatedAt', 'lastUsedAt', 'expiresAt'] as const).find(s => s === params.get('sort')) ?? 'name';
  const dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const sortInUrl = params.get('sort') !== null;
  const secretName = params.get('secret');
  const envParam = params.get('env') || undefined;
  const ownOnly = params.get('own') === '1';
  const [creating, setCreating] = useState(false);
  const [dialog_, setDialog] = useState<{ kind: 'newFolder' | 'import' | 'export' | 'restore' | 'connect' } | { kind: 'rules' | 'renameFolder'; path: string } | null>(null);
  const [menu, setMenu] = useState<{ node: TreeNode; point: { x: number; y: number } } | null>(null);
  const stateLabel = useStateLabel();
  const view = params.get('view') === 'vaults' ? 'vaults' : 'secrets';
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string; more?: string } | null>(null);

  // The page that probed the server hands over its answer: asked again only after a change
  const [counts, setCounts] = useState<SecretsOverview | undefined>(initialOverview);
  const features = useVaultFeatures({ canRead, canWrite, canAdmin, overview: counts });
  // The external vaults: the backends the server offers (`null`: it has no mount routes)
  const backends = useMountBackends(canRead);
  const hasMounts = backends !== null && backends !== undefined && backends.length > 0;
  const mounts = counts?.mounts ?? [];
  const mountOf = (id: string | undefined): SecretMountSummary | undefined => (id ? mounts.find(m => m.id === id) : undefined);
  const backendTitle = (id: string | undefined): string => (id ? (backends ?? []).find(b => b.id === id)?.title ?? id : '');
  const envs = features.environments;
  const refreshOverview = useCallback(() => { void getSecretsOverview(consoleKitApi).then(setCounts, () => undefined); }, []);
  useEffect(() => { if (!initialOverview) refreshOverview(); }, [initialOverview, refreshOverview]);
  const folders = useAsync(() => listSecretFolders(consoleKitApi), []);
  const statusInfo = useAsync(() => getSecretsStatus(consoleKitApi), []);
  const folderList = folders.data ?? [];
  const builtinFolder = folderList.find(entry => entry.path === folder && entry.builtin);

  const fetcher = useCallback(() => listSecrets(consoleKitApi, {
    page: page + 1, size: pageSize, q: q || undefined, folder: folder || undefined, type: typeFilter,
    status: (status as ListSecretsParams['status']) || undefined, readable: unreadableOnly ? false : undefined, neverUsed: neverUsed ? true : undefined,
    managed: builtinFolder ? true : showManaged ? undefined : false, env: envParam, resolved: envParam && !ownOnly ? true : undefined,
    sort: sortInUrl ? sort : undefined, dir: sortInUrl || dir === 'desc' ? dir : undefined,
  }), [page, pageSize, q, folder, typeFilter, status, unreadableOnly, neverUsed, builtinFolder, showManaged, sort, dir, sortInUrl, envParam, ownOnly]);
  const list = useAsync(fetcher, [fetcher]);
  useClampSearchPage(paging, list.data?.total);
  const items = list.data?.items ?? [];

  const [revision, setRevision] = useState(0);
  const changed = () => { setRevision(n => n + 1); void list.refresh(); refreshOverview(); void folders.refresh(); void statusInfo.refresh(); };

  // Typing a search, sorting, the filters and the pagers replace the entry they are in; moving (a folder, a secret, the view, a tab) is an entry of its own, so Back and Forward follow
  const setParam = (updates: Record<string, string | null>, keepPage = false, push = false) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [key, value] of Object.entries(updates)) { if (value) next.set(key, value); else next.delete(key); }
    if (!keepPage) next.delete('page');
    return next;
  }, { replace: !push });

  const activeCard: CardId = status === 'due_soon' ? 'expiring' : status === 'overdue' ? 'due' : status === 'expired' ? 'expired' : unreadableOnly ? 'unreadable' : neverUsed ? 'never' : 'all';
  const pick = (id: Exclude<CardId, 'plain'>) => {
    const updates: Record<string, string | null> = Object.fromEntries(FILTER_PARAMS.map(name => [name, null]));
    if (id !== 'all') { const [name, value] = CARD_PARAMS[id]; updates[name] = value; }
    setParam(updates);
  };

  const migrate = async () => {
    await confirm({
      title: t('vault.moveTitle'),
      message: t('secrets.plainText', { count: counts?.plainTextSettings ?? 0 }),
      confirmLabel: t('secrets.moveToVault'),
      cancelLabel: t('secrets.cancel'),
      onConfirm: async () => {
        try {
          const { moved, failed } = await migrateSecrets(consoleKitApi);
          setNotice({ tone: failed > 0 ? 'error' : 'info', text: [t('secrets.moved', { count: moved }), failed > 0 ? t('secrets.moveFailed', { count: failed }) : ''].filter(Boolean).join(' ') });
        } catch (e) {
          setNotice({ tone: 'error', text: t('secrets.actionFailed', { message: serverMessage(e) }) });
        } finally {
          changed();
        }
      },
    });
  };

  const cards: { id: CardId; label: string; count: number | undefined }[] = [
    { id: 'all', label: t('vault.cardAll'), count: counts?.total },
    { id: 'expiring', label: t('vault.cardExpiring'), count: counts?.byStatus.due_soon },
    { id: 'due', label: t('vault.cardDue'), count: counts?.byStatus.overdue },
    { id: 'expired', label: t('vault.cardExpired'), count: counts?.byStatus.expired },
    { id: 'unreadable', label: t('vault.cardUnreadable'), count: counts?.unreadable },
    { id: 'never', label: t('vault.cardNever'), count: counts?.neverUsed },
    { id: 'plain', label: t('vault.cardPlain'), count: counts?.plainTextSettings },
  ];

  // The tree: open down to the chosen folder
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([ROOT, ...ancestorsOf(folder)]));
  const expanded = useMemo(() => new Set([...opened, ...ancestorsOf(folder)]), [opened, folder]);
  const mark = (entry: SecretFolder): ReactNode => {
    const mount = mountOf(entry.mount);
    if (!mount) return undefined;
    const title = t('vaultMounts.markerTitle', { backend: backendTitle(mount.backend), state: stateLabel(mount.state) });
    return <span role="img" aria-label={title} title={title} className="inline-flex shrink-0"><Badge variant={stateVariant(mount.state)} dot>{backendTitle(mount.backend)}</Badge></span>;
  };
  const nodes = useMemo(() => buildFolderNodes(folderList, counts?.total ?? 0, { root: t('vault.allSecrets'), settings: t('vault.folderSettings'), connections: t('vault.folderConnections') }, mark),
    // `mark` follows the mounts, the backends and the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [folderList, counts?.total, t, mounts, backends, stateLabel]);
  const selectedNode = folder === '' ? ROOT : folder;
  const renameNotice = (result: SecretFolderRename) => ({
    tone: 'info' as const,
    text: result.references.updated > 0
      ? t('vaultAdmin.folderRenamedRefs', { to: result.to, secrets: result.renamed, references: result.references.updated, settings: result.references.settings ?? 0, connections: result.references.connections ?? 0 })
      : t('vaultAdmin.folderRenamed', { to: result.to, secrets: result.renamed, references: 0 }),
    ...(result.unrewritten.length ? { more: t('vaultAdmin.unrewritten', { list: result.unrewritten.map(u => `${u.kind} ${u.name}`).join(', ') }) } : {}),
  });
  const choose = (node: TreeNode) => setParam({ folder: node.id === ROOT ? null : node.id }, false, true);

  const deleteFolder = async (path: string) => {
    if (!path) return;
    await confirm({
      title: t('vaultAdmin.deleteFolderTitle', { path }),
      message: t('vaultAdmin.deleteFolderMessage'),
      confirmLabel: t('secrets.delete'),
      cancelLabel: t('secrets.cancel'),
      tone: 'danger',
      onConfirm: async () => {
        let refusal: string | null = null;
        try {
          await deleteSecretFolder(consoleKitApi, path);
        } catch (e) {
          const error = vaultError(e);
          refusal = error.code === 'not_empty' || error.status === 409 ? t('vaultAdmin.folderNotEmpty') : errorText(error);
        }
        // The dialog shows the message of what is thrown and stays open
        if (refusal !== null) throw new Error(refusal);
        if (folder === path) setParam({ folder: null });
        changed();
      },
    });
  };
  const inUserFolder = folder !== '' && !builtinFolder;
  // The actions of a folder row, by what the server's route needs (`secrets:admin` to rename; a write that needs the admin right to delete a folder or set its rules) and what the folder is. A folder of a
  // connected vault cannot be renamed or deleted here (the server answers 409 `mounted`); its rules can be set.
  const actionsOf = (node: TreeNode): DropdownMenuItem[] => {
    if (!features.folders) return [];
    const path = node.id === ROOT ? '' : node.id;
    const entry = folderList.find(candidate => candidate.path === path);
    if (entry?.builtin) return [];
    const items: DropdownMenuItem[] = [];
    if (path !== '' && canAdmin && !entry?.mount) items.push({ key: 'rename', label: t('vaultAdmin.renameFolder'), onSelect: () => setDialog({ kind: 'renameFolder', path }) });
    if (path !== '' && canWrite && canAdmin && entry?.explicit && !entry.mount) items.push({ key: 'delete', label: t('vaultAdmin.deleteFolder'), tone: 'danger', onSelect: () => void deleteFolder(path) });
    if (canWrite && canAdmin) items.push({ key: 'rules', label: t('vaultAdmin.folderRules'), onSelect: () => setDialog({ kind: 'rules', path }) });
    return items;
  };
  const newFolder = features.folders && canWrite && (
    <div className="px-1 pb-2">
      <button type="button" className={SMALL} onClick={() => setDialog({ kind: 'newFolder' })}>{t('vaultAdmin.newFolder')}</button>
    </div>
  );

  const sortBy = (column: Sort) => setParam({ sort: column, dir: sort === column && dir === 'asc' ? 'desc' : 'asc' });
  const header = (column: Sort, text: string, className = '') => (
    <th scope="col" aria-sort={sort === column ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className={`px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide ${className}`}>
      <button type="button" aria-label={t('vault.sortBy', { column: text })} onClick={() => sortBy(column)} className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-text ${sort === column ? 'text-text' : ''}`}>
        {text}
        <span aria-hidden className={`text-[9px] ${sort === column ? '' : 'opacity-30'}`}>{sort === column && dir === 'desc' ? '▼' : '▲'}</span>
      </button>
    </th>
  );

  const open = (name: string) => setParam({ secret: name, tab: null, vpage: null, vsize: null }, true, true);
  const closePanel = (replace = false) => setParam({ secret: null, tab: null, vpage: null, vsize: null }, true, !replace);

  const emptyState = (): ReactNode => {
    const newButton = canWrite ? <button type="button" className={PRIMARY} onClick={() => setCreating(true)}>{t('secrets.newSecret')}</button> : undefined;
    const showAll = <button type="button" className={BUTTON} onClick={() => setParam({ ...Object.fromEntries(FILTER_PARAMS.map(n => [n, null])), q: null, type: null })}>{t('vault.showAll')}</button>;
    if (q) return <EmptyState message={t('secrets.noMatch', { q })} action={showAll} />;
    if (activeCard !== 'all') return <EmptyState message={t(`vault.empty_${activeCard}`)} action={showAll} />;
    if (typeFilter) return <EmptyState message={t('vault.emptyType')} action={showAll} />;
    if (folder) return <EmptyState message={t('vault.emptyFolder')} detail={t('vault.emptyFolderHint')} action={newButton} />;
    return <EmptyState message={t('secrets.noSecrets')} action={newButton} />;
  };

  // A resolved list marks an own value (`environment`) or the base's (`fallback`); a server without `resolved` marks neither: the older tag
  const envTag = (row: { environment?: string; fallback?: boolean }, env: string) =>
    row.fallback ? t('vaultAdmin.fromBase') : row.environment ? t('vaultAdmin.ownValue') : t('vaultAdmin.fromEnv', { env });
  const writable = statusInfo.data ? statusInfo.data.writable : true;
  return (
    <div>
      <HeaderOrToolbar
        embedded={embedded}
        title={t('secrets.title')}
        subtitle={t('secrets.subtitle')}
        actions={(
          <>
            {envs && (
              <Select
                label={t('vaultAdmin.environment')}
                options={[{ value: BASE_VALUES, label: t('vaultAdmin.baseValues') }, ...envs.known.map(name => ({ value: name, label: name === envs.current ? t('vaultAdmin.currentEnv', { env: name }) : name }))]}
                value={envParam ?? BASE_VALUES}
                onChange={name => setParam({ env: name === BASE_VALUES ? null : name })}
                width="auto"
              />
            )}
            {canAdmin && hasMounts && <button type="button" className={BUTTON} onClick={() => setDialog({ kind: 'connect' })}>{t('vaultMounts.connect')}</button>}
            {canWrite && features.importing && <button type="button" className={BUTTON} onClick={() => setDialog({ kind: 'import' })}>{t('vaultAdmin.import')}</button>}
            {canAdmin && features.backup && <button type="button" className={BUTTON} onClick={() => setDialog({ kind: 'restore' })}>{t('vaultAdmin.restore')}</button>}
            {canAdmin && features.backup && <button type="button" className={BUTTON} onClick={() => setDialog({ kind: 'export' })}>{t('vaultAdmin.export')}</button>}
            {canWrite && <button type="button" className={PRIMARY} disabled={!writable} onClick={() => setCreating(true)}>{t('secrets.newSecret')}</button>}
          </>
        )}
      />
      <div className={embedded ? 'space-y-4' : 'p-4 sm:p-6 space-y-4'}>
        {backends && (backends.length > 0 || mounts.length > 0) && (
          <Tabs
            tabs={[{ id: 'secrets', label: t('vaultMounts.viewSecrets') }, { id: 'vaults', label: t('vaultMounts.viewVaults') }]}
            active={view}
            onChange={id => setParam(id === 'vaults' ? { view: 'vaults' } : { view: null, mpage: null, msize: null }, false, true)}
            label={t('vaultMounts.viewsLabel')}
          />
        )}
        {mounts.length > 0 && (
          <p className="text-xs text-muted">
            <button type="button" className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" onClick={() => setParam({ view: 'vaults' }, false, true)}>
              {[
                t('vaultMounts.summary', { count: mounts.length }),
                mounts.filter(m => m.state === 'stale').length > 0 ? t('vaultMounts.summaryStale', { count: mounts.filter(m => m.state === 'stale').length }) : '',
                mounts.filter(m => m.state === 'error').length > 0 ? t('vaultMounts.summaryError', { count: mounts.filter(m => m.state === 'error').length }) : '',
              ].filter(Boolean).join(', ')}
            </button>
          </p>
        )}
        {canAdmin && backends && backends.length === 0 && <p className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">{t('vaultMounts.noBackends')}</p>}
        {view === 'secrets' && <div role="group" aria-label={t('vault.overview')} className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
          {cards.map(card => {
            const pressed = card.id !== 'plain' && activeCard === card.id;
            const interactive = card.id !== 'plain' || (canAdmin && (card.count ?? 0) > 0);
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={card.id === 'plain' ? undefined : pressed}
                disabled={!interactive}
                onClick={() => (card.id === 'plain' ? void migrate() : pick(card.id))}
                className={`text-left rounded-xl border px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 ${pressed ? 'border-primary bg-primary/10' : 'border-border bg-surface hover:bg-control-hover'}`}
              >
                <span className="block text-[11px] text-subtle">{card.label}</span>
                <span className="block text-xl font-semibold text-heading">{card.count === undefined ? '–' : formatNumber(card.count)}</span>
              </button>
            );
          })}
        </div>}
        {notice && <div role={notice.tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${notice.tone === 'error' ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{notice.text}{notice.more && <p className="mt-1">{notice.more}</p>}</div>}
        <div id="secrets-key" tabIndex={-1}>
          {statusInfo.data && <StatusBand status={statusInfo.data} unreadableKids={[...new Set(items.filter(item => item.readable === false && item.kid).map(item => item.kid!))]} canAdmin={canAdmin} onChanged={changed} showPlainText={false} />}
        </div>

        {view === 'vaults' && backends && <MountsView backends={backends} canAdmin={canAdmin} onChanged={changed} />}
        {view === 'secrets' && <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav aria-label={t('vault.folders')} className="rounded-xl border border-border bg-surface p-2 self-start">
            {newFolder}
            <Tree
              label={t('vault.folders')}
              actionsLabel={t('vaultMounts.folderActionsHint')}
              renderActions={node => {
                const items = node.id === selectedNode ? actionsOf(node) : [];
                return items.length > 0 ? (
                  <DropdownMenu items={items} label={t('vaultMounts.folderActions')} align="end" buttonClassName={SMALL}>
                    <span aria-hidden>⋯</span>
                  </DropdownMenu>
                ) : null;
              }}
              onContextMenu={(node, point) => { if (actionsOf(node).length > 0) { choose(node); setMenu({ node, point }); } }}
              nodes={nodes}
              expanded={expanded}
              selected={selectedNode}
              onSelect={choose}
              onActivate={choose}
              onToggle={(node, openIt) => setOpened(prev => { const next = new Set(prev); if (openIt) next.add(node.id); else next.delete(node.id); return next; })}
            />
            <ContextMenu open={menu !== null} point={menu?.point ?? null} items={menu ? actionsOf(menu.node) : []} onClose={() => setMenu(null)} label={t('vaultMounts.folderActions')} />
          </nav>

          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <SearchBox value={q} onApply={value => setParam({ q: value || null })} label={t('secrets.search')} />
              <label className="inline-flex items-center gap-2 text-xs text-muted">
                {t('vault.filterType')}
                <select className={FIELD} value={typeFilter ?? ''} onChange={e => setParam({ type: e.target.value || null })}>
                  <option value="">{t('vault.allTypes')}</option>
                  {SECRET_TYPES.map(type => <option key={type} value={type}>{t(TYPE_KEYS[type].title)}</option>)}
                </select>
              </label>
              <Checkbox className="text-xs items-center" checked={showManaged} onChange={on => setParam({ managed: on ? '1' : null })} label={t('secrets.showManaged')} />
            </div>

            {envs && envParam && (
              <div className="space-y-1">
                <Checkbox className="text-xs items-center" checked={ownOnly} onChange={on => setParam({ own: on ? '1' : null })} label={t('vaultAdmin.onlyOwnFilter')} />
                {ownOnly && <p className="text-xs text-muted">{t('vaultAdmin.onlyOwnValues', { env: envParam })}</p>}
              </div>
            )}
            {list.loading && !list.data ? (
              <SkeletonTable rows={5} columns={envs ? 6 : 5} />
            ) : !list.data ? (
              <ErrorState title={t('secrets.loadFailed')} error={list.error} onRetry={list.refetch} />
            ) : (
              <>
                <div className="relative bg-surface border border-border rounded-xl overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        {header('name', t('secrets.colName'))}
                        <th scope="col" className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide hidden sm:table-cell">{t('vault.colType')}</th>
                        {envs && <th scope="col" className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide hidden md:table-cell">{t('vaultAdmin.environments')}</th>}
                        {header('expiresAt', t('vault.colStatus'))}
                        {header('lastUsedAt', t('vault.colLastUsed'), 'hidden md:table-cell')}
                        <th scope="col" className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide hidden lg:table-cell">{t('secrets.colUsedBy')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.length === 0 && <tr><td colSpan={envs ? 6 : 5}>{emptyState()}</td></tr>}
                      {items.map(row => {
                        const where = folderOf(row.name);
                        const used = row.usedBy ? row.usedBy.settings + row.usedBy.connections : 0;
                        return (
                          <tr key={row.name} className={`border-b border-border last:border-0 ${secretName === row.name ? 'bg-control-hover' : ''}`}>
                            <td className="px-4 py-2.5 min-w-0">
                              <div className="flex flex-wrap items-baseline gap-x-1.5">
                                {where !== folder && where !== '' && <span className="text-[11px] text-subtle break-all">{where}</span>}
                                <button type="button" onClick={() => open(row.name)} className="font-mono text-xs text-heading text-left break-all hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">{leafOf(row.name)}</button>
                                {row.mount && <span className="text-[11px] text-subtle">{t('vaultMounts.fromBackend', { backend: backendTitle(mountOf(row.mount)?.backend) || row.mount })}</span>}
                                {row.stale && <Badge variant="warning">{t('vaultMounts.state_stale')}</Badge>}
                                {row.missing && <Badge variant="error">{t('vaultMounts.badgeMissing')}</Badge>}
                              </div>
                              {row.description && <p className="text-[11px] text-subtle break-words">{row.description}</p>}
                            </td>
                            <td className="px-4 py-2.5 hidden sm:table-cell">
                              <span className="inline-flex items-center gap-1.5 text-xs text-text"><span className="text-muted"><SecretTypeIcon type={row.type ?? 'text'} size={14} /></span>{t(TYPE_KEYS[(row.type ?? 'text') as SecretType].title)}</span>
                            </td>
                            {envs && (
                              <td className="px-4 py-2.5 hidden md:table-cell text-xs text-text">
                                {envParam ? envTag(row, envParam) : row.environments?.length ? row.environments.join(', ') : t('vaultAdmin.baseOnly')}
                              </td>
                            )}
                            <td className="px-4 py-2.5"><StatusBadge item={row} /></td>
                            <td className="px-4 py-2.5 hidden md:table-cell text-xs text-muted">{row.lastUsedAt ? <time dateTime={row.lastUsedAt}>{formatRelative(row.lastUsedAt)}</time> : t('vault.never')}</td>
                            <td className="px-4 py-2.5 hidden lg:table-cell text-xs">{used > 0 ? <span className="text-text">{used}</span> : <span className="text-subtle">{t('secrets.notUsed')}</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination page={page} pageSize={pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
              </>
            )}
          </div>
        </div>}
      </div>
      {secretName && (
        <SecretPanel
          key={secretName} name={secretName} folders={folderList} env={{ name: envParam, shown: envs !== null }} revision={revision}
          onOpenFolderRules={features.folders && canWrite && canAdmin ? path => setDialog({ kind: 'rules', path }) : undefined}
          onClose={closePanel} onChanged={changed}
        />
      )}
      {dialog_?.kind === 'newFolder' && <FolderPathDialog mode="create" from={inUserFolder ? folder : ''} onDone={path => { setParam({ folder: path }, false, true); changed(); }} onClose={() => setDialog(null)} />}
      {dialog_?.kind === 'renameFolder' && <FolderPathDialog mode="rename" from={dialog_.path} onDone={(path, result) => { setParam({ folder: path }); if (result) setNotice(renameNotice(result)); changed(); }} onClose={() => setDialog(null)} />}
      {dialog_?.kind === 'rules' && <FolderRulesDialog key={dialog_.path} path={dialog_.path} onSaved={changed} onOpenFolder={path => setDialog({ kind: 'rules', path })} onClose={() => setDialog(null)} />}
      {(dialog_?.kind === 'import' || dialog_?.kind === 'restore') && (
        <TransferDialog mode={dialog_.kind} folders={folderList} env={envs ? envParam : undefined} onDone={text => { setNotice({ tone: 'info', text }); changed(); }} onClose={() => setDialog(null)} />
      )}
      {dialog_?.kind === 'export' && <ExportDialog folders={folderList} onDone={text => setNotice({ tone: 'info', text })} onClose={() => setDialog(null)} />}
      {dialog_?.kind === 'connect' && backends && <MountDialog backends={backends} onSaved={() => { changed(); }} onClose={() => setDialog(null)} />}
      {creating && <SecretWizard folders={folderList} defaultFolder={folder && !builtinFolder ? folder : ''} onSaved={saved => { changed(); open(saved.name); }} onClose={() => setCreating(false)} />}
      {dialog}
    </div>
  );
}
