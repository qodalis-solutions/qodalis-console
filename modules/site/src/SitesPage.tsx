import { useState } from 'react';
import {
  DropdownMenu, EmptyState, ErrorState, PageHeader, Pagination, SearchBox, SkeletonText,
  useApi, useAsync, useClampPage, useConsole, useQueryPaging, useQueryParams, type DropdownMenuItem,
} from '@qodalis/console-kit';
import { getPages, getSites, getStats, getVersions, type Site } from './api';
import { useI18n } from './i18n';
import { abilities, sitePath } from './siteView';
import { navPath } from './siteNav';
import { siteState, visitUrl } from './addressView';
import { relativeTime } from './timeView';
import { DeleteDialog } from './DangerZone';
import NewSiteDialog from './NewSiteDialog';
import { StateBadge } from './SitePanel';
import { BUTTON, CARD, LINK, PRIMARY_BUTTON } from './ui';

/** The sites (`/`): a card each with its address and state, "New site", delete (both `site:admin`). */
export default function SitesPage() {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission, navigate, notify } = useConsole();
  const can = abilities(hasPermission);
  const paging = useQueryPaging();
  const [query, setQuery] = useQueryParams();
  const q = query.get('q') ?? '';
  const list = useAsync(() => getSites(api, { q, page: paging.page + 1, size: paging.pageSize }), [api, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const stats = useAsync(() => getStats(api), [api]);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Site | null>(null);

  const sites = list.data?.items ?? [];
  const newButton = can.admin ? (
    <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('site.sites.new')}</button>
  ) : undefined;

  return (
    <>
      <PageHeader
        title={t('site.title')}
        subtitle={t('site.sites.subtitle')}
        actions={
          <>
            {can.forms && (stats.data?.newSubmissions ?? 0) > 0 && (
              <span className="text-xs text-accent" data-testid="new-submissions">{t('site.forms.newCount', { count: stats.data!.newSubmissions })}</span>
            )}
            {sites.length > 0 ? newButton : undefined}
          </>
        }
      />
      <div className="p-4 sm:p-6 space-y-4">
        {list.loading && !list.data ? (
          <SkeletonText lines={4} label={t('site.sites.loading')} />
        ) : !list.data ? (
          <ErrorState title={t('site.sites.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : sites.length === 0 && q ? (
          <>
            <SearchBox value={q} onApply={v => setQuery(prev => { const next = new URLSearchParams(prev); next.delete('page'); if (v) next.set('q', v); else next.delete('q'); return next; })} label={t('site.sites.search')} />
            <EmptyState message={t('site.sites.noMatch', { q })} />
          </>
        ) : sites.length === 0 ? (
          <EmptyState
            message={t('site.sites.empty')}
            detail={can.admin ? t('site.sites.emptyHint') : t('site.sites.emptyReadOnly')}
            action={newButton}
          />
        ) : (
          <>
            <SearchBox value={q} onApply={v => setQuery(prev => { const next = new URLSearchParams(prev); next.delete('page'); if (v) next.set('q', v); else next.delete('q'); return next; })} label={t('site.sites.search')} />
            <ul aria-label={t('site.sites.list')} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {sites.map(site => (
                <SiteCard key={site.id} site={site} canAdmin={can.admin} onOpen={() => navigate(sitePath(site.id))} onSettings={() => navigate(navPath(site.id, 'general'))} onDelete={() => setDeleting(site)} />
              ))}
            </ul>
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
      {creating && (
        <NewSiteDialog
          onClose={() => setCreating(false)}
          onCreated={site => {
            setCreating(false);
            notify(t('site.sites.create.done', { name: site.name }), 'success');
            navigate(sitePath(site.id));
          }}
        />
      )}
      {deleting && (
        <DeleteDialog
          site={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            void list.refresh();
          }}
        />
      )}
    </>
  );
}

/** One site: its state, public address (a link), pages, last publish and language; the card opens the site, "Visit" opens it in a new tab, "⋯" has Settings and Delete. */
function SiteCard({ site, canAdmin, onOpen, onSettings, onDelete }: { site: Site; canAdmin: boolean; onOpen: () => void; onSettings: () => void; onDelete: () => void }) {
  const { t, formatDate, locale } = useI18n();
  const api = useApi();
  const live = site.activeVersionId !== null;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const address = visitUrl(site, origin);
  // The newest version (when it was published) and the pages changed since: two small reads per card
  const version = useAsync(() => (live ? getVersions(api, site.id, { page: 1, size: 1 }) : Promise.resolve(null)), [api, site.id, site.activeVersionId]);
  const changed = useAsync(() => (live ? getPages(api, site.id, { state: 'changed', page: 1, size: 1 }) : Promise.resolve(null)), [api, site.id, site.activeVersionId, site.revision]);
  const state = siteState(site, changed.data?.total ?? 0);
  const newest = version.data?.items[0];
  const when = newest ? relativeTime(newest.createdAt, Date.now(), locale) ?? formatDate(newest.createdAt) : null;
  const menu: DropdownMenuItem[] = [
    { key: 'settings', label: t('site.sites.settings'), onSelect: onSettings },
    ...(canAdmin ? [{ key: 'delete', label: t('site.sites.deleteItem'), tone: 'danger' as const, onSelect: onDelete }] : []),
  ];
  return (
    <li className={`${CARD} flex flex-col`}>
      <div className="relative flex-1 p-4 space-y-2 rounded-t-xl hover:bg-control-hover">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onOpen}
            aria-label={t('site.sites.open', { name: site.name })}
            className="text-left text-sm font-medium text-heading break-words min-w-0 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary after:rounded-t-xl"
          >
            {site.name}
          </button>
          <StateBadge state={state} />
        </div>
        <div className="relative z-10 text-xs">
          <a href={address} target="_blank" rel="noopener noreferrer" className={`${LINK} font-mono break-all`} aria-label={t('site.header.openAddress', { address })}>{address}</a>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{t('site.sites.pages', { count: site.pageCount })}</span>
          <span>{newest ? t('site.sites.lastPublished', { when: when ?? '' }) : live ? '…' : t('site.sites.neverPublished')}</span>
          <span>{t('site.sites.language', { language: site.language })}</span>
        </div>
      </div>
      <div role="group" aria-label={t('site.sites.actionsFor', { name: site.name })} className="flex flex-wrap items-center justify-end gap-2 px-3 pb-3">
        <button type="button" className={PRIMARY_BUTTON} onClick={onOpen}>{t('site.sites.manage')}</button>
        {live ? (
          <a href={address} target="_blank" rel="noopener noreferrer" className={BUTTON}>{t('site.header.visit')}</a>
        ) : (
          <button type="button" className={BUTTON} disabled title={t('site.header.visitNever')}>{t('site.header.visit')}</button>
        )}
        <DropdownMenu items={menu} label={t('site.sites.moreFor', { name: site.name })} align="end" buttonClassName={BUTTON}>⋯</DropdownMenu>
      </div>
    </li>
  );
}
