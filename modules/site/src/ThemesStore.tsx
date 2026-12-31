import { useState } from 'react';
import { Badge, EmptyState, ErrorState, Pagination, SearchBox, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging, useQueryParams } from '@qodalis/console-kit';
import { errorBody, type Paged } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { Icon } from './icons';
import { getStoreThemes, installStoreTheme, updateStoreTheme, type StoreTheme } from './themesApi';
import { humanSize } from './themesView';
import { BUTTON, CARD, PRIMARY_BUTTON, Tabs } from './ui';

const GRID = 'grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(18rem,100%),1fr))]';

/** "Installed" and "Store" above the themes (`?tab=store` in the address; the search and the page are dropped when the view changes). */
export function ThemeViews({ active }: { active: 'installed' | 'store' }) {
  const { t } = useI18n();
  const [, setQuery] = useQueryParams();
  const open = (id: string) => setQuery(() => { const next = new URLSearchParams({ view: 'themes' }); if (id === 'store') next.set('tab', 'store'); return next; });
  return <Tabs label={t('site.themes.view')} active={active} onChange={open} tabs={[{ id: 'installed', label: t('site.themes.view.installed') }, { id: 'store', label: t('site.themes.view.store') }]} />;
}

/** The colours of the dots a card shows: the schemes with a primary or background colour, else the theme's own two colours. */
export function storeDots(theme: StoreTheme): Array<{ key: string; name?: string; primary?: string | null; background?: string | null }> {
  const schemes = (theme.theme?.schemes ?? []).flatMap((s, i) => (typeof s === 'object' && s && (s.primary || s.background) ? [{ key: s.id ?? String(i), name: s.name, primary: s.primary, background: s.background }] : []));
  if (schemes.length > 0) return schemes.slice(0, 6);
  const colors = theme.theme?.colors;
  return colors && (colors.primary || colors.background) ? [{ key: 'colors', primary: colors.primary, background: colors.background }] : [];
}

/** The sentence about a scripted store theme's scripts: reviewed and trusted here, reviewed but sandboxed by this server, or not reviewed (sandboxed). */
export function scriptsNote(x: StoreTheme): 'site.store.scriptsReviewed' | 'site.store.scriptsReviewedNotTrusted' | 'site.store.scriptsSandboxed' {
  if (!x.theme?.scriptsReviewed) return 'site.store.scriptsSandboxed';
  return (x.willTrustScripts ?? true) ? 'site.store.scriptsReviewed' : 'site.store.scriptsReviewedNotTrusted';
}

/** A cover is shown only from an https address (the store's own pictures), or from http on this machine (a store on localhost); no referrer is sent. */
export function safeCover(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(address);
    if (url.protocol === 'https:') return address;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? address : null;
  } catch {
    return null;
  }
}

/** The Store tab of the Themes screen (`?tab=store`): the Plugin store's themes as cards; search and pager in the address; install and update. */
export default function ThemesStore({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const paging = useQueryPaging();
  const [query, setQuery] = useQueryParams();
  const q = query.get('q') ?? '';
  // A store that is not there is an answer to show (`store_unavailable` with its reason), not a failure of the screen
  const list = useAsync<{ page: Paged<StoreTheme> | null; unavailable: 'not_configured' | 'unreachable' | null }>(async () => {
    try {
      return { page: await getStoreThemes(api, { q, page: paging.page + 1, size: paging.pageSize }), unavailable: null };
    } catch (err) {
      const body = errorBody(err);
      if (body?.code !== 'store_unavailable') throw err;
      return { page: null, unavailable: (body as { reason?: string }).reason === 'not_configured' ? 'not_configured' : 'unreachable' };
    }
  }, [api, q, paging.page, paging.pageSize]);
  const page = list.data?.page ?? null;
  useClampPage(paging, page?.total);
  const { confirm, dialog } = useConfirm();
  /** The package being installed or updated (its button says so and the others wait). */
  const [busy, setBusy] = useState<string | null>(null);
  const items = page?.items ?? [];

  const search = (v: string) => setQuery(prev => { const next = new URLSearchParams(prev); next.delete('page'); if (v) next.set('q', v); else next.delete('q'); return next; });
  const titleOf = (x: StoreTheme) => x.title || x.theme?.name || x.shortName || x.name;

  const run = async (x: StoreTheme, kind: 'install' | 'update') => {
    setBusy(x.name);
    try {
      if (kind === 'install') {
        const done = await installStoreTheme(api, { name: x.name, ...(x.version ?? x.latest ? { version: x.version ?? x.latest } : {}) });
        notify(t('site.store.install.done', { name: done.name, version: done.version }), 'success');
      } else {
        const done = await updateStoreTheme(api, x.installed?.id ?? x.theme?.id ?? x.shortName ?? '');
        notify('updated' in done ? t('site.store.update.current', { name: titleOf(x) }) : t('site.store.update.done', { name: done.name, version: done.version }), 'success');
      }
      void list.refresh();
      onChanged();
    } catch (err) {
      notify(`${t(kind === 'install' ? 'site.store.install.failed' : 'site.store.update.failed', { name: titleOf(x) })}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  // A theme with scripts says before the install whether the store reviewed them; one without is installed straight away
  const install = async (x: StoreTheme) => {
    if (x.theme?.hasScripts) {
      const ok = await confirm({
        title: t('site.store.confirm.title', { name: titleOf(x) }),
        message: (
          <div className="space-y-2 text-sm text-text">
            <p>{t(scriptsNote(x))}</p>
            {(x.theme.scripts ?? []).length > 0 && (
              <>
                <p className="text-muted">{t('site.store.confirm.files')}</p>
                <ul data-testid="store-script-files" className="space-y-0.5 font-mono text-xs">
                  {(x.theme.scripts ?? []).map(f => <li key={f.path}>{f.path}{typeof f.size === 'number' ? ` (${humanSize(f.size)})` : ''}</li>)}
                </ul>
              </>
            )}
          </div>
        ),
        confirmLabel: t('site.store.confirm.confirm'),
      });
      if (!ok) return;
    }
    await run(x, 'install');
  };

  const reason = list.data?.unavailable ?? null;

  return (
    <>
      {list.loading && !list.data ? (
        <div role="status" aria-label={t('site.store.loading')} className={GRID}>
          {[0, 1, 2].map(i => <div key={i} aria-hidden="true" className={`${CARD} h-72 animate-pulse bg-control`} />)}
        </div>
      ) : reason ? (
        <EmptyState
          message={t(`site.store.unavailable.${reason}`)}
          detail={t(`site.store.unavailable.${reason}.hint`)}
          action={<button type="button" className={BUTTON} onClick={() => void list.refetch()}>{t('site.store.retry')}</button>}
        />
      ) : !page ? (
        <ErrorState title={t('site.store.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : items.length === 0 && q ? (
        <>
          <SearchBox value={q} onApply={search} label={t('site.store.search')} />
          <EmptyState message={t('site.store.noMatch', { q })} />
        </>
      ) : items.length === 0 ? (
        <EmptyState message={t('site.store.empty')} detail={t('site.store.emptyHint')} />
      ) : (
        <>
          <SearchBox value={q} onApply={search} label={t('site.store.search')} />
          <ul aria-label={t('site.store.list')} className={GRID}>
            {items.map(x => <StoreCard key={x.name} item={x} title={titleOf(x)} busy={busy} onInstall={() => void install(x)} onUpdate={() => void run(x, 'update')} />)}
          </ul>
          <Pagination page={paging.page} pageSize={paging.pageSize} total={page.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {dialog}
    </>
  );
}

function StoreCard({ item, title, busy, onInstall, onUpdate }: { item: StoreTheme; title: string; busy: string | null; onInstall: () => void; onUpdate: () => void }) {
  const { t } = useI18n();
  const cover = safeCover(item.theme?.cover);
  const version = item.version ?? item.latest;
  const dots = storeDots(item);
  const counts = item.theme?.counts;
  const incompatible = item.compatible === false;
  const mine = busy === item.name;
  return (
    <li className={`${CARD} flex flex-col overflow-hidden`}>
      {cover ? (
        <img src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[8/5] w-full bg-control object-cover object-top" />
      ) : (
        <div className="flex aspect-[8/5] w-full items-center justify-center bg-control text-subtle"><span className="flex flex-col items-center gap-1 text-xs"><Icon name="image" className="h-6 w-6" />{t('site.themes.noCover')}</span></div>
      )}
      <div className="flex-1 space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 break-words text-sm font-semibold text-heading">{title}</h3>
          <span className="flex shrink-0 flex-wrap justify-end gap-1">
            {item.official && <Badge variant="info">{t('site.store.official')}</Badge>}
            {item.featured && <Badge variant="neutral">{t('site.store.featured')}</Badge>}
            {item.theme?.hasScripts && <Badge variant="neutral">{t('site.store.containsScripts')}</Badge>}
            {item.installed && <Badge variant="success">{t('site.store.installed', { version: item.installed.version })}</Badge>}
          </span>
        </div>
        {(item.description || item.theme?.description) && <p className="line-clamp-2 text-xs text-muted">{item.description || item.theme?.description}</p>}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-subtle">
          {version && <span>{t('site.store.version', { version })}</span>}
          {item.publisher?.name && (
            <>
              {version && <span aria-hidden="true">·</span>}
              <span className="inline-flex items-center gap-1">
                {t('site.store.by', { publisher: item.publisher.name })}
                {item.publisher.verified && <span role="img" aria-label={t('site.store.verified')} title={t('site.store.verified')} className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-on-primary"><Icon name="check" className="h-2.5 w-2.5" /></span>}
              </span>
            </>
          )}
          {typeof item.downloads?.weekly === 'number' && <><span aria-hidden="true">·</span><span>{t('site.store.downloads', { count: item.downloads.weekly })}</span></>}
        </p>
        {counts && <p className="text-xs text-subtle">{t('site.store.counts', { pages: counts.pages ?? 0, sections: counts.sections ?? 0, blocks: counts.blocks ?? 0 })}</p>}
        {item.theme?.hasScripts && <p data-testid="store-scripts" className={`text-xs ${scriptsNote(item) === 'site.store.scriptsReviewed' ? 'text-muted' : 'text-warning'}`}>{t(scriptsNote(item))}</p>}
        {incompatible && <p role="note" data-testid="store-incompatible" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{t('site.store.incompatible')}{item.reason ? `: ${item.reason}` : ''}</p>}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2.5">
        <span data-testid="scheme-dots" className="flex shrink-0 -space-x-1">
          {dots.map(d => <span key={d.key} title={d.name} className="h-4 w-4 rounded-full border border-border" style={{ background: d.background ?? undefined, boxShadow: d.primary ? `inset -6px 0 0 ${d.primary}` : undefined }} />)}
        </span>
        {item.installed && item.update ? (
          <button type="button" className={PRIMARY_BUTTON} disabled={busy !== null || incompatible} onClick={onUpdate}>{mine ? t('site.store.updating') : t('site.store.update', { version: version ?? '' })}</button>
        ) : !item.installed ? (
          <button type="button" className={PRIMARY_BUTTON} disabled={busy !== null || incompatible} aria-label={`${t('site.store.install')} ${title}`} onClick={onInstall}>{mine ? t('site.store.installing') : t('site.store.install')}</button>
        ) : null}
      </div>
    </li>
  );
}
