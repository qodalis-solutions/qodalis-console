import { useMemo, useState } from 'react';
import { Badge, FormDialog, FormField, Modal, Spinner, maxLength, useApi, useConsole, useForm } from '@qodalis/console-kit';
import BuildWarnings from './BuildWarnings';
import { isCode, type PageSummary, type Site, type SiteInfo, type SiteVersion } from './api';
import { hasField, useErrorText } from './errors';
import { useI18n } from './i18n';
import { displayPath, initialSelection, isItemPage, publishPlan, requestOf, toggleSelection, type Selection } from './pagesView';
import { publishSite, type PublishStep } from './publish';
import { BUTTON, Check, TEXTAREA } from './ui';

type PublishForm = {
  note: string;
  again: boolean;
};

/**
 * "Publish site": what will change (drafts and changed pages to publish, live pages that can be taken down), a note and a
 * one-line summary. Publishing needs `site:publish`; on a server that cannot render the browser builds the site.
 */
export default function PublishDialog({ site, info, pages, onClose, onPublished, initialPageId }: {
  site: Site;
  info: SiteInfo;
  pages: PageSummary[];
  onClose: () => void;
  onPublished: (version: SiteVersion) => void;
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
  const form = useForm<PublishForm>({
    initial: { note: '', again: false },
    rules: { note: maxLength(500) },
  });
  const request = requestOf(plan, selection);
  const nothing = request.publish.length === 0 && request.unpublish.length === 0;
  const again = form.values.again;

  const toggle = (list: keyof Selection, id: string, on: boolean) => setSelection(prev => toggleSelection(prev, list, id, on));
  const count = (n: number) => t('site.publish.nPages', { count: n });
  const summary = nothing
    ? again ? t('site.publish.summary.again') : t('site.publish.summary.none')
    : request.publish.length > 0 && request.unpublish.length > 0
      ? t('site.publish.summary.both', { publish: count(request.publish.length), unpublish: count(request.unpublish.length) })
      : request.publish.length > 0
        ? t('site.publish.summary.publish', { pages: count(request.publish.length) })
        : t('site.publish.summary.unpublish', { pages: count(request.unpublish.length) });

  const save = async (values: PublishForm) => {
    try {
      const version = await publishSite(api, info, site.id, { ...request, note: values.note.trim() || undefined }, { onStep: setStep });
      notify(t('site.publish.done', { number: version.number }), 'success');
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
          <BuildWarnings warnings={done.warnings} label={t('site.publish.warningsList')} />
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
      submitLabel={t('site.publish.submit')}
      submitDisabled={nothing && !again}
    >
      {info.render === 'client' && <p className="text-xs text-muted">{t('site.publish.clientHint')}</p>}

      <section aria-label={t('site.publish.sectionPublish')} className="space-y-1">
        <h3 className="text-xs font-medium text-heading">{t('site.publish.sectionPublish')}</h3>
        {plan.publish.length === 0 ? (
          <p className="text-xs text-subtle">{t('site.publish.nothingToPublish')}</p>
        ) : (
          <ul className="max-h-48 overflow-y-auto space-y-0.5">
            {plan.publish.map(page => (
              <li key={page.id} className="flex items-center gap-2">
                <Check label={`${page.title} (${displayPath(page)})`} checked={selection.publish.has(page.id)} onChange={on => toggle('publish', page.id, on)} />
                {isItemPage(page) && <Badge variant="info">{t('site.pages.itemBadge')}</Badge>}
                <Badge variant={page.state === 'changed' ? 'warning' : 'neutral'}>{page.state === 'changed' ? t('site.publish.changedBadge') : t('site.publish.draftBadge')}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="space-y-1">
        <summary className="text-xs font-medium text-heading cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
          {t('site.publish.sectionUnpublish', { count: plan.live.length })}
        </summary>
        {plan.live.length === 0 ? (
          <p className="text-xs text-subtle mt-1">{t('site.publish.nothingLive')}</p>
        ) : (
          <ul className="max-h-48 overflow-y-auto space-y-0.5 mt-1">
            {plan.live.map(page => (
              <li key={page.id} className="flex items-center gap-2">
                <Check label={`${page.title} (${displayPath(page)})`} checked={selection.unpublish.has(page.id)} onChange={on => toggle('unpublish', page.id, on)} />
                {isItemPage(page) && <Badge variant="info">{t('site.pages.itemBadge')}</Badge>}
              </li>
            ))}
          </ul>
        )}
      </details>
      {unchangedLive > 0 && <p className="text-xs text-subtle">{t('site.publish.unchanged', { count: unchangedLive })}</p>}

      <Check label={t('site.publish.again')} checked={again} onChange={on => form.setValue('again', on)} />

      <FormField form={form} name="note" label={t('site.publish.note')} hint={t('site.publish.noteHint')}>
        {p => <textarea {...p} className={TEXTAREA} rows={2} />}
      </FormField>

      <p role="status" className="text-sm text-heading font-medium flex items-center gap-2">
        {form.saving ? (
          <>
            <Spinner size={14} />
            <span>{step ? t(`site.publish.step.${step}`) : t('site.publish.working')}</span>
          </>
        ) : summary}
      </p>
    </FormDialog>
  );
}
