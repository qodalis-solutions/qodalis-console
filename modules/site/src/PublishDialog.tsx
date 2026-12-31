import { useMemo, useState } from 'react';
import { Badge, FormDialog, FormField, Modal, Spinner, maxLength, useApi, useConsole, useForm } from '@qodalis/console-kit';
import BuildWarnings from './BuildWarnings';
import PackWarnings from './PackWarnings';
import type { NavId } from './siteNav';
import { isCode, type PageSummary, type Site, type SiteInfo, type SiteVersion } from './api';
import { hasField, useErrorText } from './errors';
import { useI18n } from './i18n';
import { displayPath, initialSelection, isItemPage, publishPlan, requestOf, toggleSelection, type Selection } from './pagesView';
import { publishSite, siteChangedSince, type PublishStep } from './publish';
import { BUTTON, Check, TEXTAREA } from './ui';
import { Collapsible } from './uiParts';

type PublishForm = {
  note: string;
  again: boolean;
};

/**
 * "Publish site": what will change (drafts and changed pages to publish, live pages that can be taken down), a note and a
 * one-line summary. Publishing needs `site:publish`; on a server that cannot render the browser builds the site.
 */
export default function PublishDialog({ site, info, pages, version, onClose, onPublished, onDone, onOpenSection, initialPageId, rebuildBecause }: {
  site: Site;
  info: SiteInfo;
  pages: PageSummary[];
  /** The newest version (null: none yet; undefined: not known): the site itself counts as changed when it was saved after it. */
  version?: SiteVersion | null;
  onClose: () => void;
  onPublished: (version: SiteVersion) => void;
  /** Opens a section of the site (a warning's fix): the dialog closes first. */
  onOpenSection?: (id: NavId) => void;
  /** Runs as soon as the publish succeeded, before a result with warnings is closed. */
  onDone?: (version: SiteVersion) => void;
  /** Why the site must be built again though no page changed (e.g. a site text): the rebuild is already ticked and the sentence is shown. */
  rebuildBecause?: string;
  initialPageId?: string;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const plan = useMemo(() => publishPlan(pages), [pages]);
  const [selection, setSelection] = useState<Selection>(() => initialSelection(plan, initialPageId));
  const [step, setStep] = useState<PublishStep | null>(null);
  /** The version just published when its build had warnings: they are shown before the dialog closes. */
  const [done, setDone] = useState<SiteVersion | null>(null);
  /** Menus, theme, header and footer and the other settings live in the site: saved after the newest version, the live site does not show them yet. */
  const siteChanged = (!!version && siteChangedSince(site, version)) || site.rebuildNeeded === true;
  const [moreOpen, setMoreOpen] = useState(false);
  const form = useForm<PublishForm>({
    initial: { note: '', again: siteChanged || !!rebuildBecause },
    rules: { note: maxLength(500) },
  });
  const request = requestOf(plan, selection);
  const nothing = request.publish.length === 0 && request.unpublish.length === 0;
  const again = form.values.again;

  const toggle = (list: keyof Selection, id: string, on: boolean) => setSelection(prev => toggleSelection(prev, list, id, on));
  const state = plan.publish.length === 0 ? t(site.rebuildNeeded === true || rebuildBecause ? 'site.publish.state.siteChanges' : 'site.publish.state.none') : t('site.publish.state.changes', { count: plan.publish.length });
  const submitLabel = request.publish.length > 0
    ? request.unpublish.length > 0 ? t('site.publish.submit.both') : t('site.publish.submit.pages', { count: request.publish.length })
    : request.unpublish.length > 0 ? t('site.publish.submit.unpublish', { count: request.unpublish.length }) : t('site.publish.submit');
  const reason = nothing && !again ? t('site.publish.reason') : null;

  const save = async (values: PublishForm) => {
    try {
      const version = await publishSite(api, info, site.id, { ...request, note: values.note.trim() || undefined }, { onStep: setStep });
      notify(t('site.publish.done', { number: version.number }), 'success');
      onDone?.(version);
      if (version.warnings?.length) return void setDone(version);
      onPublished(version);
    } catch (err) {
      setStep(null);
      if (isCode(err, 'stale', 409)) return void form.setSubmitError(t('site.publish.stale'));
      if (isCode(err, 'render_on_client', 409)) return void form.setSubmitError(t('site.publish.renderOnClient'));
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  const unchangedLive = plan.unchanged;
  if (done) {
    return (
      <Modal
        open
        onClose={() => onPublished(done)}
        title={t('site.publish.doneTitle', { number: done.number })}
        actions={<button type="button" className={BUTTON} onClick={() => onPublished(done)}>{t('site.publish.warningsClose')}</button>}
      >
        <div className="space-y-2" role="status">
          <p className="text-sm font-medium text-heading">{t('site.publish.warnings', { count: done.warnings.length })}</p>
          <BuildWarnings warnings={done.warnings} label={t('site.publish.warningsList')} onOpen={onOpenSection ? id => { onPublished(done); onOpenSection(id); } : undefined} />
        </div>
      </Modal>
    );
  }
  return (
    <FormDialog
      onClose={onClose}
      size="lg"
      title={t('site.publish.title')}
      form={form}
      onSubmit={save}
      labels={{ note: t('site.publish.note') }}
      submitLabel={submitLabel}
      submitDisabled={nothing && !again}
    >
      <p className="text-sm font-medium text-heading" data-testid="publish-state">{state}</p>
      <PackWarnings site={site} />
      {rebuildBecause && <p data-testid="publish-rebuild-because" className="rounded-lg bg-control px-3 py-2 text-xs text-text">{rebuildBecause}</p>}
      {info.render === 'client' && <p className="text-xs text-muted">{t('site.publish.clientHint')}</p>}

      {plan.publish.length > 0 && (
        <section aria-label={t('site.publish.sectionPublish')} className="space-y-1">
          <h3 className="text-xs font-medium text-heading">{t('site.publish.sectionPublish')}</h3>
          <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {plan.publish.map(page => (
              <li key={page.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1">
                <Check label={page.title} checked={selection.publish.has(page.id)} onChange={on => toggle('publish', page.id, on)} />
                <span className="min-w-0 truncate font-mono text-xs text-muted">{displayPath(page)}</span>
                <span className="ml-auto flex items-center gap-1">
                  {isItemPage(page) && <Badge variant="info">{t('site.pages.itemBadge')}</Badge>}
                  <Badge variant={page.state === 'changed' ? 'warning' : 'neutral'}>{page.state === 'changed' ? t('site.publish.changedBadge') : t('site.publish.draftBadge')}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* What a publish does here is the same for every request: the whole site is built again, so site-wide changes always go live with it. The box exists only where it changes the request: nothing picked, rebuild anyway */}
      {siteChanged ? (
        <div data-testid="publish-sitewide" className="space-y-0.5">
          <p className="text-sm font-medium text-heading">{t('site.publish.siteWide')}</p>
          <p className="text-xs text-muted">{t('site.publish.siteWideHint')}</p>
        </div>
      ) : nothing && !rebuildBecause ? (
        <div className="space-y-0.5">
          <Check label={t('site.publish.rebuild')} checked={again} onChange={on => form.setValue('again', on)} />
          <p className="pl-7 text-xs text-muted">{t('site.publish.rebuildHint')}</p>
        </div>
      ) : null}

      <FormField form={form} name="note" label={t('site.publish.note')} hint={t('site.publish.noteHint')}>
        {p => <textarea {...p} className={TEXTAREA} rows={2} />}
      </FormField>

      <Collapsible title={t('site.publish.more')} open={moreOpen} onToggle={setMoreOpen}>
        <section aria-label={t('site.publish.sectionUnpublish')} className="space-y-1">
          <h3 className="text-xs font-medium text-heading">{t('site.publish.sectionUnpublish')}</h3>
          <p className="text-xs text-muted">{t('site.publish.unpublishHint')}</p>
          {plan.live.length === 0 ? (
            <p className="text-xs text-subtle">{t('site.publish.nothingLive')}</p>
          ) : (
            <ul className="max-h-48 space-y-0.5 overflow-y-auto">
              {plan.live.map(page => (
                <li key={page.id} className="flex items-center gap-2">
                  <Check label={`${page.title} (${displayPath(page)})`} checked={selection.unpublish.has(page.id)} onChange={on => toggle('unpublish', page.id, on)} />
                  {isItemPage(page) && <Badge variant="info">{t('site.pages.itemBadge')}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </Collapsible>
      {unchangedLive > 0 && <p data-testid="publish-unchanged" className="text-xs text-subtle">{again ? t('site.publish.rebuilt', { count: unchangedLive }) : t('site.publish.unchanged', { count: unchangedLive })}</p>}

      <p role="status" className="flex items-center gap-2 text-sm font-medium text-heading">
        {form.saving ? (
          <>
            <Spinner size={14} />
            <span>{step ? t(`site.publish.step.${step}`) : t('site.publish.working')}</span>
          </>
        ) : reason ?? ''}
      </p>
    </FormDialog>
  );
}
