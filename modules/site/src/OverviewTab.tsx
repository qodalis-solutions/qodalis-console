import { useMemo } from 'react';
import { Badge, StatCard, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getAllForms, getMedia, getPage } from './api';
import { useI18n } from './i18n';
import BuildWarnings from './BuildWarnings';
import { siteAddresses, siteState } from './addressView';
import { nextSteps, stepTarget, stepsOpen, type StepId } from './overviewView';
import { designPath, editorPath, partEditorUrl } from './siteView';
import { navPatch, navPath } from './siteNav';
import { relativeTime } from './timeView';
import { BUTTON, CARD, LINK, PRIMARY_BUTTON } from './ui';
import { StateBadge, type TabProps } from './SitePanel';

/** The Overview: where the site is reachable, what changed since the last publish, what to do next, quick actions, numbers and the build warnings of the newest version. */
export default function OverviewTab({ site, can, status, open, publish, go }: TabProps) {
  const { t, formatDate, locale } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const state = siteState(site, status.changed.length);
  const home = useAsync(() => getPage(api, site.homePageId), [api, site.homePageId, site.revision]);
  const media = useAsync(() => getMedia(api, site.id, { page: 1, size: 1 }), [api, site.id]);
  const showForms = can.forms || can.edit;
  const forms = useAsync(() => (showForms ? getAllForms(api, site.id) : Promise.resolve(null)), [api, site.id, showForms]);
  const steps = useMemo(() => nextSteps(site, home.data ? home.data.document.blocks.length : null), [site, home.data]);
  const addresses = siteAddresses(site, origin);
  const version = status.version;
  const published = (status.pages ?? []).filter(p => p.state === 'published' || p.state === 'changed').length;
  const when = version ? relativeTime(version.createdAt, Date.now(), locale) ?? formatDate(version.createdAt) : null;
  const goStep = (id: StepId) => {
    const target = stepTarget(id);
    if (target === 'editor') navigate(editorPath(site.id, site.homePageId));
    else if (id === 'publish') publish();
    else open(target);
  };
  const chrome = (field: 'header' | 'footer') => {
    const id = site[field];
    navigate(id ? partEditorUrl(site.id, id, navPath(site.id, 'overview')) : designPath(site.id, field));
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <section aria-label={t('site.overview.status')} className={`${CARD} p-4 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-heading flex items-center gap-2">{t('site.overview.status')} <StateBadge state={state} /></h3>
          {can.publish && <button type="button" className={PRIMARY_BUTTON} onClick={publish} disabled={status.pages === null}>{t('site.header.publish')}</button>}
        </div>
        <ul aria-label={t('site.overview.addresses')} className="space-y-1">
          {addresses.map(url => (
            <li key={url}><a href={url} target="_blank" rel="noopener noreferrer" className={`${LINK} font-mono text-sm break-all`}>{url}</a></li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          {version === undefined ? t('site.loading') : version === null ? t('site.overview.neverPublished') : t('site.overview.lastPublished', { when: when ?? '', who: version.createdBy ?? t('site.overview.someone'), number: version.number })}
        </p>
        {status.changed.length > 0 && (
          <div>
            <p className="text-sm text-warning">{t('site.overview.changes', { count: status.changed.length })}</p>
            <ul aria-label={t('site.overview.changedPages')} className="mt-1 space-y-0.5 text-sm">
              {status.changed.slice(0, 10).map(page => (
                <li key={page.id}>
                  <button type="button" className={LINK} onClick={() => navigate(editorPath(site.id, page.id))}>{page.title || t('site.pages.home')}</button>
                  <span className="text-xs text-subtle"> · {page.path}</span>
                </li>
              ))}
              {status.changed.length > 10 && <li className="text-xs text-muted">{t('site.overview.moreChanged', { count: status.changed.length - 10 })}</li>}
            </ul>
          </div>
        )}
      </section>

      {home.data && stepsOpen(steps) && (
        <section aria-label={t('site.overview.next')} className={`${CARD} p-4 space-y-2`}>
          <h3 className="text-sm font-medium text-heading">{t('site.overview.next')}</h3>
          <ul className="space-y-1">
            {steps.map(step => (
              <li key={step.id} className="flex items-center gap-2 text-sm">
                <span aria-hidden="true" className={`inline-flex w-4 h-4 items-center justify-center rounded-full border text-[10px] ${step.done ? 'bg-success/20 border-success/40 text-success' : 'border-subtle text-transparent'}`}>✓</span>
                {step.done ? (
                  <span className="text-muted line-through">{t(`site.overview.step.${step.id}`)}<span className="sr-only"> ({t('site.overview.done')})</span></span>
                ) : (
                  <button type="button" className={LINK} onClick={() => goStep(step.id)} disabled={step.id === 'publish' && !can.publish}>{t(`site.overview.step.${step.id}`)}</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label={t('site.overview.actions')} className="space-y-2">
        <h3 className="text-sm font-medium text-heading">{t('site.overview.actions')}</h3>
        <div className="flex flex-wrap gap-2">
          {can.edit && <button type="button" className={BUTTON} onClick={() => go({ ...navPatch('pages'), new: '1' })} data-testid="action-add-page">{t('site.overview.addPage')}</button>}
          {can.edit && <button type="button" className={BUTTON} onClick={() => navigate(editorPath(site.id, site.homePageId))}>{t('site.overview.editHome')}</button>}
          <button type="button" className={BUTTON} onClick={() => chrome('header')}>{t('site.overview.editHeader')}</button>
          <button type="button" className={BUTTON} onClick={() => chrome('footer')}>{t('site.overview.editFooter')}</button>
          <button type="button" className={BUTTON} onClick={() => open('theme')}>{t('site.overview.changeTheme')}</button>
        </div>
      </section>

      <section aria-label={t('site.overview.numbers')} className="space-y-2">
        <h3 className="text-sm font-medium text-heading">{t('site.overview.numbers')}</h3>
        <div className="flex flex-wrap gap-3">
          <StatCard label={t('site.overview.pages')} value={status.pages ? status.pages.length : site.pageCount} sub={status.pages ? t('site.overview.publishedPages', { count: published }) : undefined} />
          <StatCard label={t('site.overview.media')} value={media.data ? media.data.total : '…'} />
          {showForms && (
            <StatCard
              label={t('site.overview.forms')}
              value={forms.data ? forms.data.length : '…'}
              sub={forms.data ? t('site.overview.newSubmissions', { count: forms.data.reduce((sum, f) => sum + f.newCount, 0) }) : undefined}
            />
          )}
        </div>
      </section>

      {version && version.warnings.length > 0 && (
        <section aria-label={t('site.overview.warnings')} className={`${CARD} p-4 space-y-1`}>
          <h3 className="text-sm font-medium text-heading flex items-center gap-2">{t('site.overview.warnings')} <Badge variant="warning">{version.warnings.length}</Badge></h3>
          <p className="text-xs text-muted">{t('site.overview.warningsHint', { number: version.number })}</p>
          <BuildWarnings warnings={version.warnings} label={t('site.overview.warnings')} />
        </section>
      )}
    </div>
  );
}
