import { useState } from 'react';
import {
  Badge, DropdownMenu, EmptyState, ErrorState, Modal, PageHeader, Pagination, SearchBox, downloadBlob,
  useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging, useQueryParams, type DropdownMenuItem,
} from '@qodalis/console-kit';
import { errorBody } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { Screen } from './layout';
import { SitesTabs } from './SitesTabs';
import ThemeDetails from './ThemeDetails';
import ThemeUploadDialog from './ThemeUploadDialog';
import { ThemeImage } from './themeImage';
import { deleteTheme, downloadTheme, getThemes, updateStoreTheme, type ThemeItem } from './themesApi';
import { sourceKey } from './themesView';
import { abilities } from './siteView';
import ThemesStore, { ThemeViews } from './ThemesStore';
import { BUTTON, CARD, PRIMARY_BUTTON } from './ui';

const GRID = 'grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(18rem,100%),1fr))]';

/** The Themes screen of the site list (`/?view=themes`, with `site:themes`): the installed themes as cards, search and pager in the address, upload, details, download and delete. */
export default function ThemesPage() {
  const [query] = useQueryParams();
  return query.get('tab') === 'store' ? <StoreScreen /> : <InstalledThemes />;
}

/** The Store tab with the screen around it: the same header and tabs, the Plugin store's themes below. */
function StoreScreen() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('site.themes.title')} subtitle={t('site.themes.subtitle')} />
      <SitesTabs active="themes" />
      <ThemeViews active="store" />
      <div className="p-4 sm:p-6">
        <Screen width="list">
          <ThemesStore onChanged={() => undefined} />
        </Screen>
      </div>
    </>
  );
}

function InstalledThemes() {
  const { t } = useI18n();
  const api = useApi();
  const { fetch, hasPermission, notify } = useConsole();
  const errorText = useErrorText();
  const can = abilities(hasPermission);
  const paging = useQueryPaging();
  const [query, setQuery] = useQueryParams();
  const q = query.get('q') ?? '';
  const opened = query.get('theme');
  const list = useAsync(() => getThemes(api, { q, page: paging.page + 1, size: paging.pageSize }), [api, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [uploading, setUploading] = useState(false);
  const [blocked, setBlocked] = useState<{ theme: ThemeItem; sites: string[] } | null>(null);
  const { confirm, dialog } = useConfirm();
  const items = list.data?.items ?? [];

  const search = (v: string) => setQuery(prev => { const next = new URLSearchParams(prev); next.delete('page'); if (v) next.set('q', v); else next.delete('q'); return next; });
  const open = (id: string | null) => setQuery(prev => { const next = new URLSearchParams(prev); if (id) next.set('theme', id); else next.delete('theme'); return next; });

  const download = async (theme: ThemeItem) => {
    try {
      downloadBlob(await downloadTheme(fetch, theme.id), `${theme.id}-${theme.version}.zip`);
    } catch (err) {
      notify(`${t('site.themes.download.failed', { name: theme.name })}: ${errorText(err)}`, 'error');
    }
  };

  const update = async (theme: ThemeItem) => {
    try {
      const done = await updateStoreTheme(api, theme.id);
      notify('updated' in done ? t('site.store.update.current', { name: theme.name }) : t('site.store.update.done', { name: done.name, version: done.version }), 'success');
      void list.refresh();
    } catch (err) {
      notify(`${t('site.store.update.failed', { name: theme.name })}: ${errorText(err)}`, 'error');
    }
  };

  const remove = async (theme: ThemeItem) => {
    // A built-in theme or one in use is explained, not tried
    if (theme.builtin) return setBlocked({ theme, sites: [] });
    const ok = await confirm({
      title: t('site.themes.delete.title', { name: theme.name }),
      message: t('site.themes.delete.message'),
      confirmLabel: t('site.themes.delete.confirm'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteTheme(api, theme.id);
        } catch (err) {
          const body = errorBody(err);
          if (body?.code === 'theme_in_use') {
            const sites = ((body as { sites?: Array<{ name: string }> }).sites ?? []).map(s => s.name);
            setBlocked({ theme, sites });
            return;
          }
          notify(`${t('site.themes.delete.failed', { name: theme.name })}: ${errorText(err)}`, 'error');
          throw err;
        }
      },
    });
    if (ok) {
      notify(t('site.themes.delete.done', { name: theme.name }), 'success');
      void list.refresh();
    }
  };

  const uploadButton = can.themes ? <button type="button" className={PRIMARY_BUTTON} onClick={() => setUploading(true)}>{t('site.themes.upload')}</button> : undefined;

  return (
    <>
      <PageHeader title={t('site.themes.title')} subtitle={t('site.themes.subtitle')} actions={items.length > 0 || q ? uploadButton : undefined} />
      <SitesTabs active="themes" />
      <ThemeViews active="installed" />
      <div className="p-4 sm:p-6">
        <Screen width="list">
          {list.loading && !list.data ? (
            <div role="status" aria-label={t('site.themes.loading')} className={GRID}>
              {[0, 1, 2].map(i => <div key={i} aria-hidden="true" className={`${CARD} h-72 animate-pulse bg-control`} />)}
            </div>
          ) : !list.data ? (
            <ErrorState title={t('site.themes.loadFailed')} error={list.error} onRetry={list.refetch} />
          ) : items.length === 0 && q ? (
            <>
              <SearchBox value={q} onApply={search} label={t('site.themes.search')} />
              <EmptyState message={t('site.themes.noMatch', { q })} />
            </>
          ) : items.length === 0 ? (
            <EmptyState message={t('site.themes.empty')} detail={t('site.themes.emptyHint')} action={uploadButton} />
          ) : (
            <>
              <SearchBox value={q} onApply={search} label={t('site.themes.search')} />
              <ul aria-label={t('site.themes.list')} className={GRID}>
                {items.map(theme => (
                  <ThemeCard key={theme.id} theme={theme} onOpen={() => open(theme.id)} onDownload={() => void download(theme)} onDelete={() => void remove(theme)} onUpdate={() => void update(theme)} />
                ))}
              </ul>
              <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
            </>
          )}
        </Screen>
      </div>
      {opened && <ThemeDetails id={opened} onClose={() => open(null)} onDownload={download} onDelete={remove} />}
      {uploading && (
        <ThemeUploadDialog
          onClose={() => setUploading(false)}
          onInstalled={theme => {
            setUploading(false);
            notify(t('site.themes.upload.done', { name: theme.name, version: theme.version }), 'success');
            void list.refresh();
          }}
        />
      )}
      {blocked && (
        <Modal open size="sm" title={blocked.theme.builtin ? t('site.themes.delete.builtinTitle', { name: blocked.theme.name }) : t('site.themes.delete.inUseTitle', { name: blocked.theme.name })} onClose={() => setBlocked(null)} actions={<button type="button" className={PRIMARY_BUTTON} onClick={() => setBlocked(null)}>{t('site.themes.delete.understood')}</button>}>
          <p className="text-sm text-muted">{blocked.theme.builtin ? t('site.themes.delete.builtin') : t('site.themes.delete.inUse', { sites: blocked.sites.join(', ') })}</p>
        </Modal>
      )}
      {dialog}
    </>
  );
}

/** One theme: its cover, name and version, who made it, where it came from, whether a site uses it; the card opens the details. */
function ThemeCard({ theme, onOpen, onDownload, onDelete, onUpdate }: { theme: ThemeItem; onOpen: () => void; onDownload: () => void; onDelete: () => void; onUpdate: () => void }) {
  const { t } = useI18n();
  // A built-in theme cannot be deleted: the entry is not offered (the details say why)
  const menu: DropdownMenuItem[] = [
    { key: 'details', label: t('site.themes.menu.details'), onSelect: onOpen },
    ...(theme.update ? [{ key: 'update', label: t('site.store.menu.update', { version: theme.update.version }), onSelect: onUpdate }] : []),
    { key: 'download', label: t('site.themes.menu.download'), onSelect: onDownload },
    ...(theme.builtin ? [] : [{ key: 'delete', label: t('site.themes.menu.delete'), tone: 'danger' as const, onSelect: onDelete }]),
  ];
  return (
    <li className={`${CARD} group relative flex flex-col overflow-hidden transition-shadow hover:shadow-lg`}>
      <ThemeImage address={theme.cover} className="aspect-[8/5] w-full" />
      <div className="relative flex-1 space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onOpen}
            aria-label={t('site.themes.open', { name: theme.name })}
            className="min-w-0 break-words text-left text-sm font-semibold text-heading after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
          >
            {theme.name}
          </button>
          <span className="flex shrink-0 flex-wrap justify-end gap-1">
            {theme.builtin && <Badge variant="info">{t('site.themes.builtin')}</Badge>}
            {theme.update && <Badge variant="warning">{t('site.store.updateAvailable', { version: theme.update.version })}</Badge>}
            {theme.hasScripts && <Badge variant="neutral">{t('site.themes.script')}</Badge>}
          </span>
        </div>
        <p className="line-clamp-2 text-xs text-muted">{theme.description}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-subtle">
          <span>{t('site.themes.version', { version: theme.version })}</span>
          {theme.author && <><span aria-hidden="true">·</span><span>{t('site.themes.by', { author: theme.author })}</span></>}
          {!theme.builtin && <><span aria-hidden="true">·</span><span>{t(sourceKey(theme.source))}</span></>}
        </p>
      </div>
      <div className="relative z-10 flex items-center justify-between gap-2 border-t border-border px-3 py-2.5">
        <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
          {(theme.schemes ?? []).length > 0 && (
            <span data-testid="scheme-dots" className="flex shrink-0 -space-x-1">
              {(theme.schemes ?? []).slice(0, 6).map(s => (
                <span key={s.id} title={s.name} className="h-4 w-4 rounded-full border border-border" style={{ background: s.background ?? undefined, boxShadow: s.primary ? 'inset -6px 0 0 ' + s.primary : undefined }} />
              ))}
            </span>
          )}
          <span className="truncate">{theme.usedBy > 0 ? t('site.themes.usedBy', { count: theme.usedBy }) : t('site.themes.unused')}</span>
        </span>
        {theme.update && <button type="button" className={PRIMARY_BUTTON} onClick={onUpdate}>{t('site.store.update', { version: theme.update.version })}</button>}
        <DropdownMenu items={menu} label={t('site.themes.more', { name: theme.name })} align="end" buttonClassName={BUTTON}>⋯</DropdownMenu>
      </div>
    </li>
  );
}
