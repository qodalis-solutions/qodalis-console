import { useCallback, useEffect, useRef, useState } from 'react';
import {
  API_PAGE_SIZES, Badge, DropdownMenu, ErrorState, Pagination, SearchBox, SkeletonList, useClampPage, useConfirm, useConsole, useQueryPaging,
  type DropdownMenuItem,
} from '@qodalis/console-kit';
import type { ApiOutcome, DataExplorerSource, SavedOutcome, SavedQueriesPage, SavedQuery } from '../api';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import SaveDialog, { type SaveValues } from './SaveDialog';
import { outcomeMessage } from './useSaveFlow';
import { savedInput, type SavedStore } from './useSavedQueries';

type Scope = 'mine' | 'shared' | 'all';
const SCOPES: readonly Scope[] = ['mine', 'shared', 'all'];

export interface SavedListProps {
  source: DataExplorerSource;
  store: SavedStore;
  /** The list is shown (its section is open): nothing is requested while it is collapsed. */
  active: boolean;
  /** A saved query was chosen: it opens in a tab. */
  onOpen: (saved: SavedQuery) => void;
  /** A template of the source was chosen. */
  onOpenTemplate: (template: { name: string; description?: string; query: string }) => void;
  /** A saved query was deleted. */
  onDeleted: (id: string) => void;
  /** A saved query got another name (its open tabs that still carry the old name follow it). */
  onRenamed?: (id: string, from: string, to: string) => void;
}

const ENTRY_BUTTON = 'min-w-0 flex-1 text-left px-2 py-1 rounded hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const MENU_BUTTON = 'px-1.5 py-0.5 rounded text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * The Saved list of the left pane: the saved queries of the active source and those for any source of its language (the
 * server pages them, or the browser does when the server has no store: `?savedpage=`, `?savedsize=`), searched by name,
 * filtered Mine / Shared / All, and under "Templates" the source's own templates (the first page; read-only).
 */
export default function SavedList({ source, store, active, onOpen, onOpenTemplate, onDeleted, onRenamed }: SavedListProps) {
  const { t } = useI18n();
  const { user, notify } = useConsole();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'saved', sizes: API_PAGE_SIZES });
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [nonce, setNonce] = useState(0);
  const [editing, setEditing] = useState<{ mode: 'rename' | 'edit'; entry: SavedQuery } | null>(null);
  const server = store.mode === 'server';
  const effectiveScope: Scope = server ? scope : 'mine';

  const firstPage = () => { if (paging.page !== 0) paging.setPage(0); };
  const lastSource = useRef(source.name);
  useEffect(() => {
    if (lastSource.current === source.name) return;
    lastSource.current = source.name;
    firstPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.name]);

  const [view, setView] = useState<{ key: string; source: string; outcome: ApiOutcome<SavedQueriesPage> } | null>(null);
  const requestKey = JSON.stringify([store.mode, source.name, q, effectiveScope, paging.page, paging.pageSize, store.revision, nonce]);
  const latest = useRef({ store, source });
  useEffect(() => { latest.current = { store, source }; });
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const sourceName = latest.current.source.name;
    latest.current.store.list({ source: latest.current.source, q, scope: effectiveScope, page: paging.page + 1, size: paging.pageSize }, controller.signal).then(outcome => {
      if (controller.signal.aborted || outcome.kind === 'cancelled') return;
      setView({ key: requestKey, source: sourceName, outcome });
    }, () => {
      if (!controller.signal.aborted) setView({ key: requestKey, source: sourceName, outcome: { kind: 'failed', message: '' } });
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, active]);

  // What was listed for another source is not shown (nor clickable) while this source's list loads
  const page = view?.outcome.kind === 'ok' && view.source === source.name ? view.outcome.data : undefined;
  useClampPage(paging, view?.key === requestKey ? page?.total : undefined);
  const loading = view?.key !== requestKey;

  const needle = q.trim().toLowerCase();
  const templates = effectiveScope === 'shared' || paging.page > 0
    ? []
    : (source.templates ?? []).filter(tp => !needle || [tp.name, tp.description ?? '', tp.query].some(text => text.toLowerCase().includes(needle)));
  // This source's queries first, then those for any source (the server's order within each)
  const items = [...(page?.items ?? [])].sort((a, b) => Number(a.source === null) - Number(b.source === null));

  const refresh = useCallback(() => setNonce(n => n + 1), []);
  const mayChange = (entry: SavedQuery) => (entry.shared ? store.canManage : entry.ownerId === user.id);

  /** What a refused change of `entry` says; the list is reloaded. */
  function report(entry: SavedQuery, outcome: SavedOutcome<unknown>) {
    if (outcome.kind === 'ok' || outcome.kind === 'cancelled') return;
    const name = entry.name;
    if (outcome.kind === 'conflict') notify(t('saved.entryChanged', { name }), 'error');
    else if (outcome.kind === 'failed' && outcome.status === 404) {
      notify(t('saved.entryGone', { name }), 'error');
      onDeleted(entry.id);
    } else if (outcome.kind === 'refused' && outcome.code === 'forbidden') notify(t('saved.entryForbidden', { name }), 'error');
    else notify(t('saved.actionFailed', { name, message: outcomeMessage(outcome, '') }), 'error');
    refresh();
  }

  async function remove(entry: SavedQuery) {
    const ok = await confirm({
      title: t('saved.deleteTitle'),
      message: t(entry.shared ? 'saved.deleteMessageShared' : 'saved.deleteMessage', { name: entry.name }),
      confirmLabel: t('saved.deleteConfirm'),
      cancelLabel: t('saved.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    const outcome = await store.remove(entry.id);
    if (outcome.kind === 'ok') {
      onDeleted(entry.id);
      notify(t('saved.deleted', { name: entry.name }), 'success');
    } else report(entry, outcome);
  }

  async function toggleShared(entry: SavedQuery) {
    report(entry, await store.update(entry.id, savedInput(entry, { shared: !entry.shared })));
  }

  async function submitEdit(entry: SavedQuery, mode: 'rename' | 'edit', values: SaveValues) {
    const patch = mode === 'rename'
      ? { name: values.name }
      : { name: values.name, description: values.description, source: values.available === 'source' ? source.name : null, shared: store.canManage ? values.shared : entry.shared };
    const outcome = await store.update(entry.id, savedInput(entry, patch));
    if (outcome.kind === 'ok') {
      if (outcome.data.name !== entry.name) onRenamed?.(entry.id, entry.name, outcome.data.name);
      return;
    }
    report(entry, outcome);
    throw new Error(outcome.kind === 'conflict' ? t('saved.entryChanged', { name: entry.name }) : outcomeMessage(outcome, t('saved.actionFailed', { name: entry.name, message: '' })));
  }

  const menuFor = (entry: SavedQuery): DropdownMenuItem[] => {
    const items: DropdownMenuItem[] = [{ key: 'open', label: t('saved.actionOpen'), onSelect: () => onOpen(entry) }];
    if (mayChange(entry)) {
      items.push(
        { key: 'rename', label: t('saved.actionRename'), onSelect: () => setEditing({ mode: 'rename', entry }) },
        { key: 'edit', label: t('saved.actionEdit'), onSelect: () => setEditing({ mode: 'edit', entry }) },
      );
      if (store.canManage) {
        items.push(entry.shared
          ? { key: 'unshare', label: t('saved.actionUnshare'), onSelect: () => void toggleShared(entry) }
          : { key: 'share', label: t('saved.actionShare'), onSelect: () => void toggleShared(entry) });
      }
      items.push({ key: 'delete', label: t('saved.actionDelete'), tone: 'danger', onSelect: () => void remove(entry) });
    }
    return items;
  };

  const empty = !loading && page && items.length === 0 && templates.length === 0;
  return (
    <div className="space-y-2 min-w-0">
      <SearchBox value={q} onApply={value => { setQ(value); firstPage(); }} label={t('saved.savedSearch')} className="sm:!w-full" inputClassName="!py-1 !text-xs" />
      {server && (
        <div role="group" aria-label={t('saved.scopeLabel')} className="flex gap-1">
          {SCOPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={scope === value}
              onClick={() => { setScope(value); firstPage(); }}
              className={`${BUTTON} !px-2 !py-1 ${scope === value ? '!bg-primary/15 !text-primary' : ''}`}
            >
              {t(`saved.scope_${value}`)}
            </button>
          ))}
        </div>
      )}
      {view?.key === requestKey && view.outcome.kind !== 'ok' && view.outcome.kind !== 'cancelled' ? (
        <ErrorState compact title={t('saved.savedError')} error={view.outcome.message || undefined} onRetry={refresh} />
      ) : !view || (!page && loading) ? (
        <SkeletonList items={3} label={t('saved.savedLoading')} />
      ) : empty ? (
        <p className="text-xs text-subtle">{q ? t('saved.savedEmptySearch', { q }) : t('saved.savedEmpty')}</p>
      ) : (
        <div aria-busy={loading} className={loading ? 'opacity-60' : undefined}>
          <ul className="space-y-0.5" aria-label={t('saved.savedTitle')}>
            {items.map(entry => (
              <li key={entry.id} className="flex items-start gap-1">
                <button type="button" onClick={() => onOpen(entry)} title={entry.description || entry.name} className={ENTRY_BUTTON}>
                  <span className="block truncate text-xs text-text">{entry.name}</span>
                  {(entry.shared || entry.source === null) && (
                    <span className="flex flex-wrap items-center gap-1 mt-0.5">
                      {entry.shared && <Badge variant="info">{t('saved.badgeShared')}</Badge>}
                      {entry.source === null && <Badge variant="neutral">{t('saved.badgeAny')}</Badge>}
                      {entry.shared && entry.ownerId !== user.id && <span className="text-[10px] text-subtle">{t('saved.ownedBy', { name: entry.ownerName })}</span>}
                    </span>
                  )}
                </button>
                <DropdownMenu items={menuFor(entry)} label={t('saved.savedActionsFor', { name: entry.name })} align="end" buttonClassName={MENU_BUTTON}>
                  <span aria-hidden>⋯</span>
                </DropdownMenu>
              </li>
            ))}
          </ul>
          {templates.length > 0 && (
            <div className={items.length > 0 ? 'mt-2' : undefined}>
              <p className="text-[10px] text-subtle uppercase tracking-wider font-medium mb-1">{t('saved.templatesGroup')}</p>
              <ul className="space-y-0.5" aria-label={t('saved.templatesGroup')}>
                {templates.map(template => (
                  <li key={template.name} className="flex">
                    <button type="button" onClick={() => onOpenTemplate(template)} title={template.description || template.name} className={ENTRY_BUTTON}>
                      <span className="block truncate text-xs text-text">{template.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {page && <Pagination page={paging.page} pageSize={paging.pageSize} total={page.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />}
      {store.mode === 'local' && <p className="text-[10px] text-subtle">{t('saved.savedLocalHint')}</p>}
      {editing && (
        <SaveDialog
          mode={editing.mode}
          title={editing.mode === 'rename' ? t('saved.renameTitle') : t('saved.editTitle')}
          source={source}
          initial={{ name: editing.entry.name, description: editing.entry.description, available: editing.entry.source === null ? 'any' : 'source', shared: editing.entry.shared }}
          canShare={server && store.canManage}
          local={false}
          onSubmit={values => submitEdit(editing.entry, editing.mode, values)}
          onClose={() => setEditing(null)}
        />
      )}
      {confirmDialog}
    </div>
  );
}
