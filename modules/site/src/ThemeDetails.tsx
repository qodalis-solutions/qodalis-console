import { useState, type ReactNode } from 'react';
import { Badge, ErrorState, Modal, SkeletonText, Switch, useApi, useAsync, useConfirm, useConsole } from '@qodalis/console-kit';
import { getSites } from './api';
import { useI18n } from './i18n';
import SchemePicker from './SchemePicker';
import ThemePreviewPane from './ThemePreviewPane';
import { ThemeImage } from './themeImage';
import { getTheme, setThemeTrust, type ThemeDetail, type ThemeItem } from './themesApi';
import { useErrorText } from './errors';
import { humanPageName, humanSize, schemeDots, scriptState, reviewedNotTrusted, scriptTrust, sourceKey, storeWithdrew, unconfirmedReview } from './themesView';
import { abilities } from './siteView';
import { navPath } from './siteNav';
import ShareConsoleWarning from './ShareConsoleWarning';
import { BUTTON, INPUT, LINK } from './ui';

const row = (label: string, value: ReactNode) => (
  <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm"><dt className="text-muted">{label}</dt><dd className="min-w-0 text-right text-text">{value}</dd></div>
);

/** A theme in detail: a live preview with one of the server's sites (scheme and device switchable), what it contains, its scripts, and who uses it. */
export default function ThemeDetails({ id, onClose, onDownload, onDelete }: { id: string; onClose: () => void; onDownload: (theme: ThemeItem) => void; onDelete: (theme: ThemeItem) => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { hasPermission, navigate } = useConsole();
  const can = abilities(hasPermission);
  const detail = useAsync(() => getTheme(api, id), [api, id]);
  const theme = detail.data;
  return (
    <Modal open size="xl" title={t('site.themes.details.title', { name: theme?.name ?? id })} onClose={onClose}
      actions={theme && can.themes ? (
        <>
          {theme.builtin && <span className="mr-auto text-xs text-muted">{t('site.themes.details.builtinNoDelete')}</span>}
          <button type="button" className={BUTTON} onClick={() => onDownload(theme)}>{t('site.themes.menu.download')}</button>
          {!theme.builtin && <button type="button" className={BUTTON} onClick={() => { onDelete(theme); onClose(); }}>{t('site.themes.menu.delete')}</button>}
        </>
      ) : undefined}
    >
      {detail.loading && !theme ? (
        <div role="status" aria-label={t('site.themes.loading')} className="space-y-3"><SkeletonText /><SkeletonText /></div>
      ) : !theme ? (
        <ErrorState title={t('site.themes.details.loadFailed')} error={detail.error} onRetry={detail.refetch} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="h-[60vh] min-w-0 lg:h-[68vh]"><Preview theme={theme} /></div>
          <div className="min-w-0 lg:max-h-[68vh] lg:overflow-y-auto lg:pr-1">
            <Info theme={theme} when={formatDate(theme.installedAt)} onTrust={() => void detail.refresh()} />
            {can.design && <UseOnSite theme={theme} onUse={siteId => { onClose(); navigate(`/${encodeURIComponent(siteId)}?tab=theme&change=${encodeURIComponent(theme.id)}`); }} />}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** The ready pages of a theme as the server lists them (titles), else the ids of the package named as words. */
export function pagesOf(theme: ThemeDetail): Array<{ id: string; title: string }> {
  return theme.pagesList?.length ? theme.pagesList : (theme.manifest.pages ?? []).map(id => ({ id, title: humanPageName(id) }));
}

/** The theme's own page (its home page first) in its look, with the page, scheme, mode and device switchable: the theme's demo content, not any site's. */
function Preview({ theme }: { theme: ThemeDetail }) {
  const { t } = useI18n();
  const [scheme, setScheme] = useState<string | undefined>(undefined);
  const pages = pagesOf(theme);
  const home = theme.manifest.defaults?.home;
  const [page, setPage] = useState<string | null>(null);
  const shown = pages.find(p => p.id === page) ?? pages.find(p => p.id === home) ?? pages.find(p => (p as { slug?: string }).slug === '/') ?? pages[0];
  const dots = schemeDots(theme.manifest);
  return (
    <section aria-label={t('site.themes.preview.title')} className="flex h-full min-w-0 flex-col gap-3">
      <div className="min-h-0 flex-1">
        {shown ? (
          <ThemePreviewPane
            source={{ kind: 'theme', themeId: theme.id, themeName: theme.name, page: shown.id }}
            scheme={scheme}
            height="fill"
            toolbar={
              <>
                {pages.length > 1 && (
                  <select aria-label={t('site.themes.preview.page')} value={shown.id} onChange={e => setPage(e.target.value)} className={`${INPUT} w-auto max-w-full`}>
                    {pages.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                )}
                <SchemePicker dots={dots} value={scheme} onChange={setScheme} />
              </>
            }
          />
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted">{t('site.themes.preview.noPages')}</p>
            <ThemeImage address={theme.screenshots[0] ?? theme.cover} className="aspect-[8/5] w-full rounded-lg border border-border" />
          </div>
        )}
      </div>
    </section>
  );
}

/** "Use on {site}": the site to change to this theme (the Theme tab of that site opens with it chosen). */
function UseOnSite({ theme, onUse }: { theme: ThemeDetail; onUse: (siteId: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const sites = useAsync(() => getSites(api, { page: 1, size: 100 }), [api]);
  const [picked, setPicked] = useState<string | null>(null);
  const list = sites.data?.items ?? [];
  const site = list.find(s => s.id === picked) ?? list[0];
  if (!site) return null;
  return (
    <section aria-label={t('site.themes.details.useTitle')} className="mt-5 space-y-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.useTitle')}</h3>
      <div className="flex flex-wrap items-center gap-2">
        {list.length > 1 && <select aria-label={t('site.themes.details.useTitle')} value={site.id} onChange={e => setPicked(e.target.value)} className={`${INPUT} w-auto max-w-full`}>{list.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        <button type="button" className={BUTTON} onClick={() => onUse(site.id)} data-theme={theme.id}>{t('site.themes.details.use', { site: site.name })}</button>
      </div>
    </section>
  );
}

function Info({ theme, when, onTrust }: { theme: ThemeDetail; when: string; onTrust: () => void }) {
  const { t } = useI18n();
  const c = theme.contents;
  const none = t('site.themes.details.none');
  const script = scriptState(theme);
  return (
    <div className="min-w-0 space-y-5">
      <section aria-label={t('site.themes.details.about')} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">{t('site.themes.version', { version: theme.version })}</span>
          {theme.builtin && <Badge variant="info">{t('site.themes.builtin')}</Badge>}
          {theme.hasScripts && <Badge variant="neutral">{t('site.themes.script')}</Badge>}
        </div>
        <p className="text-sm text-text">{theme.description}</p>
        <dl className="divide-y divide-border">
          {row(t('site.themes.details.source'), t(sourceKey(theme.source)))}
          {theme.author && row(t('site.themes.details.author'), theme.author)}
          {theme.license && row(t('site.themes.details.license'), theme.license)}
          {theme.homepage && row(t('site.themes.details.homepage'), /^https:\/\//i.test(theme.homepage) ? <a href={theme.homepage} target="_blank" rel="noopener noreferrer" className={LINK}>{theme.homepage}</a> : <span className="break-all">{theme.homepage}</span>)}
          {row(t('site.themes.details.size'), humanSize(theme.size))}
          {row(t('site.themes.details.installed'), when)}
        </dl>
      </section>
      <section aria-label={t('site.themes.details.contains')} className="space-y-1">
        <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.contains')}</h3>
        <dl className="divide-y divide-border">
          {row(t('site.themes.details.pages'), c.pages || none)}
          {row(t('site.themes.details.sections'), c.sections || none)}
          {row(t('site.themes.details.parts'), c.parts || none)}
          {row(t('site.themes.details.blocks'), c.blocks || none)}
          {row(t('site.themes.details.schemes'), c.schemes.length > 0 ? c.schemes.map(s => s.name).join(', ') : none)}
        </dl>
      </section>
      {!(theme.source === 'store' && theme.hasScripts) && (
      <section aria-label={t('site.themes.details.script')} className="space-y-1">
        <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.script')}</h3>
        <p data-testid="script-state" data-state={script} className="text-sm text-muted">{t(script === 'none' ? 'site.themes.details.scriptNone' : script === 'run' ? 'site.themes.details.scriptRun' : 'site.themes.details.scriptOff')}</p>
      </section>
      )}
      {theme.source === 'store' && theme.hasScripts && <TrustSection theme={theme} onChanged={onTrust} />}
      <section aria-label={t('site.themes.details.sites')} className="space-y-1">
        <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.sites')}</h3>
        {theme.sites.length === 0 ? <p className="text-sm text-muted">{t('site.themes.details.noSites')}</p> : <ul className="text-sm text-text">{theme.sites.map(s => <li key={s.id}>{s.name}</li>)}</ul>}
      </section>
    </div>
  );
}

/** Whether a store theme's scripts are trusted, and for an administrator the switch (with a confirmation that says what it means). */
function TrustSection({ theme, onChanged }: { theme: ThemeDetail; onChanged: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { hasPermission, notify, navigate } = useConsole();
  const errorText = useErrorText();
  const { confirm, dialog } = useConfirm();
  // The sites that use this theme and run scripts on the Console's own address: trusting the theme's scripts there is an administrator-level act
  const siteList = useAsync(() => getSites(api, { page: 1, size: 100 }).catch(() => null), [api]);
  const sharing = (siteList.data?.items ?? []).filter(s => s.sharesConsoleAddress === true && theme.sites.some(x => x.id === s.id));
  const [busy, setBusy] = useState(false);
  /** The answer of the last change (until the details reload); else what the list said. */
  const [answer, setAnswer] = useState<ThemeItem | null>(null);
  const shown = answer ?? theme;
  const trusted = !!shown.trusted;
  const state = scriptTrust(shown);
  const unconfirmed = unconfirmedReview(shown);
  const admin = abilities(hasPermission).admin;
  const change = async (on: boolean) => {
    const ok = await confirm({
      title: t(on ? 'site.store.trust.confirmOn.title' : 'site.store.trust.confirmOff.title', { name: theme.name }),
      message: on && sharing.length > 0 ? (
        <div className="space-y-3">
          <p>{t('site.store.trust.confirmOn.message', { version: theme.version })}</p>
          <ShareConsoleWarning site={{ sharesConsoleAddress: true }}>
            <span className="mt-1 flex flex-col items-start gap-0.5">
              {sharing.slice(0, 3).map(s => <button key={s.id} type="button" className={`${LINK} font-medium`} onClick={() => navigate(navPath(s.id, 'address'))}>{t('site.share.link')}{sharing.length > 1 ? ` · ${s.name}` : ''}</button>)}
              {sharing.length > 3 && <span className="text-muted">{t('site.share.more', { count: sharing.length - 3 })}</span>}
            </span>
          </ShareConsoleWarning>
        </div>
      ) : t(on ? 'site.store.trust.confirmOn.message' : 'site.store.trust.confirmOff.message', { version: theme.version }),
      confirmLabel: t(on ? 'site.store.trust.confirmOn.confirm' : 'site.store.trust.confirmOff.confirm'),
      tone: on ? 'danger' : undefined,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const done = await setThemeTrust(api, theme.id, { trusted: on, version: theme.version, ...(theme.integrity ? { integrity: theme.integrity } : {}) });
      setAnswer({ ...theme, ...done });
      notify(t(on ? 'site.store.trust.done' : 'site.store.trust.undone', { name: theme.name }), 'success');
      onChanged();
    } catch (err) {
      notify(`${t('site.store.trust.failed', { name: theme.name })}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={t('site.themes.details.script')} className="space-y-2">
      <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.script')}</h3>
      <p data-testid="trust-state" data-state={state} className="text-sm text-muted">{scriptState(theme) === 'off' ? t('site.themes.details.scriptOff') : t(`site.store.trust.state.${state}`)}</p>
      {shown.trust?.givenBy === 'admin' && (shown.trust?.by || shown.trust?.at) && <p data-testid="trust-by" className="text-xs text-subtle">{shown.trust?.by && shown.trust?.at ? t('site.store.trust.byAt', { name: shown.trust.by, date: formatDate(shown.trust.at) }) : shown.trust?.by ? t('site.store.trust.by', { name: shown.trust.by }) : t('site.store.trust.at', { date: formatDate(shown.trust.at as string) })}</p>}
      {unconfirmed && <p data-testid="trust-unconfirmed" className="text-xs text-subtle">{t('site.store.trust.unconfirmed', { since: formatDate(unconfirmed.since.toISOString()), until: formatDate(unconfirmed.until.toISOString()) })}</p>}
      {storeWithdrew(shown) && <p role="note" data-testid="trust-withdrew" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{t('site.store.trust.withdrewOn', { date: formatDate(shown.trust?.withdrawnAt as string) })}</p>}
      {reviewedNotTrusted(shown) && <p data-testid="trust-store-reviewed" className="text-xs text-subtle">{t('site.store.trust.storeReviewedNotTrusted')}</p>}
      <Switch label={t('site.store.trust.switch')} checked={trusted} disabled={!admin || busy} title={admin ? undefined : t('site.store.trust.needsAdmin')} onChange={on => void change(on)} />
      {dialog}
    </section>
  );
}
