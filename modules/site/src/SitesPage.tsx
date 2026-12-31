import { useState } from 'react';
import {
  DropdownMenu, EmptyState, ErrorState, PageHeader, Pagination, SearchBox,
  useApi, useAsync, useClampPage, useConsole, useLiveReload, useQueryPaging, useQueryParams, type DropdownMenuItem,
} from '@qodalis/console-kit';
import { getPages, getSites, getStats, getVersions, type Site } from './api';
import { useI18n } from './i18n';
import { abilities, sitePath } from './siteView';
import { navPath } from './siteNav';
import GuessedAddress from './GuessedAddress';
import { addressGuessed, siteState, tidyAddress, visitUrl } from './addressView';
import { DeleteDialog } from './DangerZone';
import NewSiteDialog from './NewSiteDialog';
import { StateBadge } from './SitePanel';
import ThemesPage from './ThemesPage';
import { SitesTabs } from './SitesTabs';
import { Screen, useRelative } from './layout';
import { BUTTON, CARD, LINK, PRIMARY_BUTTON } from './ui';
import { Icon } from './icons';
import { useSiteData } from './pickers/data';
import { isImageType } from './mediaView';

/** More sites than this show a search box. */
const SEARCH_FROM = 6;
const GRID = 'grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(20rem,100%),1fr))]';
const HEX = /^#[0-9a-fA-F]{6}$/;

/** The sites (`/`): a card each with its address and state, "New site", delete (both `site:admin`). */
export default function SitesPage() {
  const { hasPermission } = useConsole();
  const [query] = useQueryParams();
  return query.get('view') === 'themes' && abilities(hasPermission).themes ? <ThemesPage /> : <SitesList />;
}

function SitesList() {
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
  // The assistant changed something: the list and the counts load again
  useLiveReload('site:*', () => { void list.refresh(); void stats.refresh(); });
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Site | null>(null);

  const sites = list.data?.items ?? [];
  const newButton = can.admin ? (
    <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('site.sites.new')}</button>
  ) : undefined;

  return (
    <>
      <PageHeader
        title={t('site.sites.list')}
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
      <SitesTabs active="sites" />
      <div className="p-4 sm:p-6">
      <Screen width="list">
        {list.loading && !list.data ? (
          <div role="status" aria-label={t('site.sites.loading')} className={GRID}>
            {[0, 1, 2].map(i => <div key={i} aria-hidden="true" className={`${CARD} h-64 animate-pulse bg-control`} />)}
          </div>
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
            {(q || list.data.total > SEARCH_FROM) && <SearchBox value={q} onApply={v => setQuery(prev => { const next = new URLSearchParams(prev); next.delete('page'); if (v) next.set('q', v); else next.delete('q'); return next; })} label={t('site.sites.search')} />}
            <ul aria-label={t('site.sites.list')} className={GRID}>
              {sites.map(site => (
                <SiteCard key={site.id} site={site} canAdmin={can.admin} onOpen={() => navigate(sitePath(site.id))} onSettings={() => navigate(navPath(site.id, 'general'))} onAddress={() => navigate(navPath(site.id, 'address'))} onDelete={() => setDeleting(site)} />
              ))}
              {can.admin && (
                <li className="flex">
                  <button
                    type="button"
                    onClick={() => setCreating(true)}
                    className="flex min-h-48 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border text-sm text-muted transition-colors hover:border-primary hover:bg-control-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-control"><Icon name="plus" className="h-5 w-5" /></span>
                    {t('site.sites.new')}
                  </button>
                </li>
              )}
            </ul>
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </Screen>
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

/** The favicon of a site (loaded only when it has one), else its initial, on the band of the card. */
function Mark({ site }: { site: Site }) {
  const files = useSiteData('media', site.id);
  const icon = files.data?.find(m => m.id === site.faviconMediaId);
  if (icon && isImageType(icon.mime)) return <img src={icon.url} alt="" className="h-14 w-14 rounded-xl bg-surface object-contain p-2 shadow" />;
  return <Initial site={site} />;
}

function Initial({ site }: { site: Site }) {
  return <span aria-hidden="true" className="select-none text-5xl font-semibold leading-none">{(site.name.trim().charAt(0) || '·').toUpperCase()}</span>;
}

/** The language's own name in the Console's language (`en` → English), the code when the browser does not know it. */
function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** One site: a band in its theme colour with the favicon or the initial, its name and state, its address, a meta line, and the actions in a footer row; the card opens the site. */
function SiteCard({ site, canAdmin, onOpen, onSettings, onAddress, onDelete }: { site: Site; canAdmin: boolean; onOpen: () => void; onSettings: () => void; onAddress: () => void; onDelete: () => void }) {
  const { t, formatDate, locale } = useI18n();
  const relative = useRelative();
  const api = useApi();
  const live = site.activeVersionId !== null;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const address = tidyAddress(visitUrl(site, origin));
  // The newest version (when it was published) and the pages changed since: two small reads per card
  const version = useAsync(() => (live ? getVersions(api, site.id, { page: 1, size: 1 }) : Promise.resolve(null)), [api, site.id, site.activeVersionId]);
  const changed = useAsync(() => (live ? getPages(api, site.id, { state: 'changed', page: 1, size: 1 }) : Promise.resolve(null)), [api, site.id, site.activeVersionId, site.revision]);
  const state = siteState(site, changed.data?.total ?? 0);
  const newest = version.data?.items[0];
  const when = newest ? relative(newest.createdAt) : null;
  const primary = site.theme?.colors?.primary;
  const onPrimary = site.theme?.colors?.primaryText;
  const band = primary && HEX.test(primary) ? { backgroundColor: primary, color: onPrimary && HEX.test(onPrimary) ? onPrimary : 'var(--color-on-primary)' } : undefined;
  const menu: DropdownMenuItem[] = [
    { key: 'settings', label: t('site.sites.settings'), onSelect: onSettings },
    ...(canAdmin ? [{ key: 'delete', label: t('site.sites.deleteItem'), tone: 'danger' as const, onSelect: onDelete }] : []),
  ];
  const meta = [
    t('site.sites.pages', { count: site.pageCount }),
    newest ? <span key="p" title={formatDate(newest.createdAt)}>{t('site.sites.lastPublished', { when: when ?? '' })}</span> : live ? '…' : t('site.sites.neverPublished'),
    languageName(site.language, locale),
  ];
  return (
    <li className={`${CARD} group relative flex flex-col overflow-hidden transition-shadow hover:shadow-lg`}>
      <div className={`flex h-24 items-center justify-center ${band ? '' : 'bg-primary text-on-primary'}`} style={band}>
        <Mark site={site} />
      </div>
      <div className="relative flex-1 space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onOpen}
            aria-label={t('site.sites.open', { name: site.name })}
            className="min-w-0 break-words text-left text-sm font-semibold text-heading after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
          >
            {site.name}
          </button>
          <StateBadge state={state} />
        </div>
        <div className="relative z-10 min-w-0 text-xs">
          <a href={address} target="_blank" rel="noopener noreferrer" className={`${LINK} inline-flex max-w-full items-center gap-1 font-mono`} aria-label={t('site.header.openAddress', { address })}>
            <span className="truncate">{address}</span><Icon name="external" className="h-3 w-3" />
          </a>
        </div>
        {addressGuessed(site) && <GuessedAddress className="relative z-10" onOpen={onAddress} />}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          {meta.map((part, i) => (
            <span key={i} className="inline-flex items-center gap-2">{i > 0 && <span aria-hidden="true" className="text-subtle">·</span>}{part}</span>
          ))}
        </p>
      </div>
      <div role="group" aria-label={t('site.sites.actionsFor', { name: site.name })} className="relative z-10 flex items-center justify-end gap-2 border-t border-border px-3 py-2.5">
        <button type="button" className={BUTTON} onClick={onOpen}>{t('site.sites.manage')}</button>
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
