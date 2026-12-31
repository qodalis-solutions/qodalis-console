import { useMemo, useState, type ReactNode } from 'react';
import { Badge, SkeletonText, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getAllForms, getMedia, getPage, type SiteVersion } from './api';
import { useI18n } from './i18n';
import ShareConsoleWarning from './ShareConsoleWarning';
import { siteState, type SiteState } from './addressView';
import { nextSteps, stepTarget, stepsOpen, type NextStep, type StepId } from './overviewView';
import { designPath, editorPath, partEditorUrl } from './siteView';
import { navPatch, navPath, type NavId } from './siteNav';
import { relativeTime } from './timeView';
import { knownWarning } from './warningsView';
import { Icon, type IconName } from './icons';
import { BUTTON, CARD, LINK, PRIMARY_BUTTON } from './ui';
import { type TabProps } from './SitePanel';
import { Screen } from './layout';
import { MaintenanceBanner } from './MaintenanceSettings';

const hiddenKey = (siteId: string) => `qd.site.${siteId}.nextStepsHidden`;

/** A flag kept in the browser's local storage per site (false when the storage is not available). */
function useStoredFlag(key: string): [boolean, (on: boolean) => void] {
  const read = () => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  };
  const [on, setOn] = useState(read);
  return [on, value => {
    setOn(value);
    try {
      if (value) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      /* the choice only lasts until the page closes */
    }
  }];
}


/** The Overview: the state of the site as a band, what to do next, what changed, quick actions, the site in numbers and the build warnings of the newest version. */
export default function OverviewTab({ site, can, status, open, publish, go }: TabProps) {
  const { t, formatDate, locale } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  const state = siteState(site, status.changed.length);
  const home = useAsync(() => getPage(api, site.homePageId), [api, site.homePageId, site.revision]);
  const media = useAsync(() => getMedia(api, site.id, { page: 1, size: 1 }), [api, site.id]);
  const showForms = can.forms || can.edit;
  const forms = useAsync(() => (showForms ? getAllForms(api, site.id) : Promise.resolve(null)), [api, site.id, showForms]);
  const steps = useMemo(() => nextSteps(site, home.data ? home.data.document.blocks.length : null), [site, home.data]);
  const [hidden, setHidden] = useStoredFlag(hiddenKey(site.id));
  const version = status.version;
  const published = (status.pages ?? []).filter(p => p.state === 'published' || p.state === 'changed').length;
  const when = (iso: string) => relativeTime(iso, Date.now(), locale, t('site.time.justNow')) ?? formatDate(iso);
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
  const showSteps = !!home.data && stepsOpen(steps);
  const changes = status.changed.length > 0;
  const actions: Array<{ id: string; icon: IconName; title: string; hint: string; show: boolean; run: () => void; testId?: string }> = [
    { id: 'add', icon: 'plus', title: t('site.overview.addPage'), hint: t('site.overview.actionHint.addPage'), show: can.edit, run: () => go({ ...navPatch('pages'), new: '1' }), testId: 'action-add-page' },
    { id: 'home', icon: 'edit', title: t('site.overview.editHome'), hint: t('site.overview.actionHint.editHome'), show: can.edit, run: () => navigate(editorPath(site.id, site.homePageId)) },
    { id: 'header', icon: 'chrome', title: t('site.overview.editHeader'), hint: t('site.overview.actionHint.editHeader'), show: true, run: () => chrome('header') },
    { id: 'footer', icon: 'chrome', title: t('site.overview.editFooter'), hint: t('site.overview.actionHint.editFooter'), show: true, run: () => chrome('footer') },
    { id: 'theme', icon: 'theme', title: t('site.overview.changeTheme'), hint: t('site.overview.actionHint.changeTheme'), show: true, run: () => open('theme') },
  ];

  return (
    <Screen width="list" gap="sections">
      <MaintenanceBanner site={site} can={can} open={open} />
      <ShareConsoleWarning site={site} short when="running" onOpen={() => open('address')} />
      <StatusBand
        label={t('site.overview.status')}
        state={state}
        title={state === 'never' ? t('site.overview.band.never') : state === 'waiting' ? t('site.overview.band.waiting') : state === 'changes' ? `${t('site.state.live')} · ${t('site.header.changes', { count: status.changed.length })}` : t('site.state.live')}
        detail={version === undefined ? null : version === null ? t('site.overview.band.neverHint') : <PublishedLine version={version} when={when(version.createdAt)} exact={formatDate(version.createdAt)} />}
        loading={version === undefined}
        action={<>{state === 'waiting' && can.publish && <button type="button" className={PRIMARY_BUTTON} onClick={publish}>{t('site.overview.band.publishNow')}</button>}<button type="button" className={BUTTON} onClick={() => open('versions')}>{t('site.overview.band.versions')}</button></>}
      />

      {(showSteps || changes || (hidden && stepsOpen(steps))) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {showSteps && !hidden && (
            <NextSteps
              steps={steps}
              canPublish={can.publish}
              className={changes ? '' : 'lg:col-span-2'}
              onGo={goStep}
              onHide={() => setHidden(true)}
            />
          )}
          {changes && (
            <section aria-label={t('site.overview.changedPages')} className={`${CARD} space-y-3 p-4 ${showSteps && !hidden ? '' : 'lg:col-span-2'}`}>
              <h3 className="flex items-center gap-2 text-sm font-medium text-heading">{t('site.state.changes')} <Badge variant="warning">{status.changed.length}</Badge></h3>
              <ul aria-label={t('site.overview.changedPages')} className="divide-y divide-border text-sm">
                {status.changed.slice(0, 10).map(page => (
                  <li key={page.id} className="flex items-center justify-between gap-3 py-1.5">
                    <button type="button" className={`${LINK} min-w-0 truncate text-left`} onClick={() => navigate(editorPath(site.id, page.id))}>{page.title || t('site.pages.home')}</button>
                    <span className="shrink-0 truncate font-mono text-xs text-subtle">{page.path}</span>
                  </li>
                ))}
              </ul>
              {status.changed.length > 10 && <p className="text-xs text-muted">{t('site.overview.moreChanged', { count: status.changed.length - 10 })}</p>}
              <p className="text-xs text-muted">{t('site.overview.changes', { count: status.changed.length })}</p>
            </section>
          )}
        </div>
      )}
      {hidden && !!home.data && stepsOpen(steps) && (
        <button type="button" className={`${LINK} text-xs`} onClick={() => setHidden(false)}>{t('site.overview.showSteps')}</button>
      )}

      <section aria-label={t('site.overview.actions')} className="space-y-2">
        <h3 className="text-sm font-medium text-heading">{t('site.overview.actions')}</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {actions.filter(a => a.show).map(a => (
            <button
              key={a.id}
              type="button"
              onClick={a.run}
              data-testid={a.testId}
              aria-label={a.title}
              aria-describedby={`overview-action-${a.id}`}
              className={`${CARD} flex items-center gap-3 p-3 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-control text-muted"><Icon name={a.icon} className="h-4 w-4" /></span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-heading">{a.title}</span>
                <span id={`overview-action-${a.id}`} className="block truncate text-xs text-muted">{a.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section aria-label={t('site.overview.numbers')} className="space-y-2">
        <h3 className="text-sm font-medium text-heading">{t('site.overview.numbers')}</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <NumberCard icon="pages" label={t('site.overview.pages')} value={status.pages ? status.pages.length : site.pageCount} sub={status.pages ? t('site.overview.publishedPages', { count: published }) : null} onOpen={() => open('pages')} />
          <NumberCard icon="media" label={t('site.overview.media')} value={media.data ? media.data.total : media.error ? '–' : null} sub={t('site.overview.mediaHint')} onOpen={() => open('media')} />
          {showForms && (
            <NumberCard
              icon="forms"
              label={t('site.overview.forms')}
              value={forms.data ? forms.data.length : forms.error ? '–' : null}
              sub={forms.data ? t('site.overview.newSubmissions', { count: forms.data.reduce((sum, f) => sum + f.newCount, 0) }) : null}
              onOpen={() => open('forms')}
            />
          )}
        </div>
      </section>

      {version && version.warnings.length > 0 && <Warnings version={version} open={open} />}
    </Screen>
  );
}

function PublishedLine({ version, when, exact }: { version: SiteVersion; when: string; exact: string }) {
  const { t } = useI18n();
  return (
    <span title={exact}>
      {version.createdBy ? t('site.overview.band.published', { when, who: version.createdBy }) : t('site.overview.band.publishedAnon', { when })}
      <span className="text-subtle"> · {t('site.overview.band.version', { number: version.number })}</span>
    </span>
  );
}

/** The state of the site, big: Live, Not published yet, or Live with pages that changed; when it was published and by whom; actions that the header does not have. */
function StatusBand({ label, state, title, detail, loading, action }: { label: string; state: SiteState; title: string; detail: ReactNode; loading: boolean; action: ReactNode }) {
  const tone = state === 'live' ? 'bg-success/15 text-success border-success' : state === 'changes' || state === 'waiting' ? 'bg-warning/15 text-warning border-warning' : 'bg-control text-muted border-subtle';
  return (
    <section aria-label={label} className={`${CARD} flex flex-wrap items-center justify-between gap-4 border-l-4 p-5 ${tone.split(' ').pop()}`}>
      <div className="flex min-w-0 items-center gap-4">
        <span data-testid="band-icon" data-icon={state === 'waiting' ? 'waiting' : state} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${tone.split(' ').slice(0, 2).join(' ')}`}><Icon name={state === 'never' ? 'publish' : state === 'waiting' ? 'versions' : 'check'} className="h-5 w-5" /></span>
        <div className="min-w-0">
          <h3 className="text-xl font-semibold text-heading">{title}</h3>
          <div className="text-sm text-muted">{loading ? <SkeletonText lines={1} label="…" /> : detail}</div>
        </div>
      </div>
      <div className="flex items-center gap-2">{action}</div>
    </section>
  );
}

/** The checklist: a header with the count and a bar, the finished steps muted with a check, the next open one with its explanation and a button. */
function NextSteps({ steps, canPublish, className, onGo, onHide }: { steps: NextStep[]; canPublish: boolean; className: string; onGo: (id: StepId) => void; onHide: () => void }) {
  const { t } = useI18n();
  const done = steps.filter(s => s.done).length;
  const next = steps.find(s => !s.done)?.id;
  return (
    <section aria-label={t('site.overview.next')} className={`${CARD} space-y-3 p-4 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-heading">{t('site.overview.next')} <span className="font-normal text-muted">· {t('site.overview.progress', { done, total: steps.length })}</span></h3>
        <button type="button" className={`${LINK} text-xs text-muted`} onClick={onHide}>{t('site.overview.hide')}</button>
      </div>
      <div role="progressbar" aria-label={t('site.overview.progressLabel')} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} className="h-1.5 overflow-hidden rounded-full bg-control">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="space-y-2">
        {steps.map(step => (
          <li key={step.id} className="flex items-start gap-3 text-sm">
            {step.done ? (
              <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-on-primary"><Icon name="check" className="h-3 w-3" /></span>
            ) : (
              <span aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 border-subtle" />
            )}
            <div className="min-w-0 flex-1">
              {step.done ? (
                <span className="text-muted">{t(`site.overview.step.${step.id}`)}<span className="sr-only"> ({t('site.overview.done')})</span></span>
              ) : step.id === next ? (
                <div className="space-y-1.5">
                  <div className="font-medium text-heading">{t(`site.overview.step.${step.id}`)}</div>
                  <p className="text-xs text-muted">{t(`site.overview.step.${step.id}.hint`)}</p>
                  <button type="button" className={BUTTON} onClick={() => onGo(step.id)} disabled={step.id === 'publish' && !canPublish}>{t(`site.overview.step.${step.id}.action`)}</button>
                </div>
              ) : (
                <button type="button" className={`${LINK} text-left`} onClick={() => onGo(step.id)} disabled={step.id === 'publish' && !canPublish}>{t(`site.overview.step.${step.id}`)}</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NumberCard({ icon, label, value, sub, onOpen }: { icon: IconName; label: string; value: number | string | null; sub: string | null; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={`${CARD} flex items-center gap-3 p-4 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-control text-muted"><Icon name={icon} className="h-5 w-5" /></span>
      <span className="min-w-0">
        <span className="block text-xs text-muted">{label}</span>
        <span className="block text-2xl font-semibold leading-tight text-heading">{value ?? '…'}</span>
        {sub ? <span className="block truncate text-xs text-muted">{sub}</span> : <span aria-hidden="true" className="mt-1 block h-3 w-24 animate-pulse rounded bg-control" />}
      </span>
    </button>
  );
}

const WARNINGS_OPEN = 5;

/** The warnings of the newest version: the ones that are known in plain words with the section that fixes them, the others as they are. */
function Warnings({ version, open }: { version: SiteVersion; open: (id: NavId) => void }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const shown = all ? version.warnings : version.warnings.slice(0, WARNINGS_OPEN);
  return (
    <section aria-label={t('site.overview.warnings')} className={`${CARD} space-y-2 p-4`}>
      <h3 className="flex items-center gap-2 text-sm font-medium text-heading">{t('site.overview.warnings')} <Badge variant="warning">{version.warnings.length}</Badge></h3>
      <p className="text-xs text-muted">{t('site.overview.warningsHint', { number: version.number })}</p>
      <ul aria-label={t('site.overview.warnings')} className="divide-y divide-border text-sm">
        {shown.map((text, i) => {
          const known = knownWarning(text);
          return (
            <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              {known ? (
                <>
                  <span className="min-w-0 text-text" title={text}>{t(known.key, known.params)}</span>
                  {known.action && <button type="button" className={`${LINK} shrink-0 text-xs`} onClick={() => open(known.action!.target)}>{t(known.action.label)}</button>}
                </>
              ) : (
                <span className="min-w-0 whitespace-pre-wrap break-words text-xs text-text">{text}</span>
              )}
            </li>
          );
        })}
      </ul>
      {version.warnings.length > WARNINGS_OPEN && !all && (
        <button type="button" className={`${LINK} text-xs`} onClick={() => setAll(true)}>{t('site.publish.warningsShow', { count: version.warnings.length })}</button>
      )}
    </section>
  );
}

