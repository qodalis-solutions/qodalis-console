import { useState } from 'react';
import { Badge, ErrorState, SkeletonText, fetchAllPages, useApi, useAsync } from '@qodalis/console-kit';
import { getSiteFlows } from './flowsApi';
import { flowEditorLink, goTo, reactsToForm, triggerWords, type StepEntry } from './flowsView';
import { useI18n } from './i18n';
import NewFlowDialog from './NewFlowDialog';
import { BUTTON } from './ui';

/**
 * In the form editor: "When someone submits this form", the flows of the site that react to this form's submissions, and Add a flow (the first starter,
 * "Email me when a form is submitted", set to this form). The visitor never waits for a flow. Only shown when the server has the flows plugin.
 */
export default function FormFlows({ site, form, steps, canEdit }: { site: { id: string; name: string }; form: { id: string; name: string }; steps: readonly StepEntry[]; canEdit: boolean }) {
  const { t } = useI18n();
  const api = useApi();
  // All the site's flows (paged through): the ones that read this form's submissions are picked from them
  const list = useAsync(() => fetchAllPages(q => getSiteFlows(api, site.id, q)), [api, site.id]);
  const [adding, setAdding] = useState(false);
  const mine = (list.data ?? []).filter(f => reactsToForm(f, form.id));

  return (
    <section aria-label={t('site.forms.flows.title')} className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-heading">{t('site.forms.flows.title')}</h3>
        {canEdit && <button type="button" className={BUTTON} onClick={() => setAdding(true)}>{t('site.forms.flows.add')}</button>}
      </div>
      <p className="text-xs text-muted">{t('site.forms.flows.hint')}</p>
      {list.loading && !list.data ? (
        <SkeletonText lines={2} label={t('site.flows.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('site.flows.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : mine.length === 0 ? (
        <p className="text-xs text-subtle">{t('site.forms.flows.none')}</p>
      ) : (
        <ul aria-label={t('site.forms.flows.title')} className="divide-y divide-border">
          {mine.map(f => {
            const words = triggerWords(f.trigger);
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate text-heading" title={f.title || f.name}>{f.title || f.name}</span>
                <Badge variant={f.enabled ? 'success' : 'neutral'} dot>{f.enabled ? t('site.flows.on') : t('site.flows.off')}</Badge>
                <span className="sr-only">{t(words.key, words.params)}</span>
                <button type="button" className={BUTTON} onClick={() => goTo(flowEditorLink(window.location.pathname, f.id))}>{t('site.flows.open')}</button>
              </li>
            );
          })}
        </ul>
      )}
      {adding && (
        <NewFlowDialog
          target={{ siteId: site.id, siteName: site.name, form }}
          steps={steps}
          only={['formEmail']}
          onClose={() => setAdding(false)}
          onCreated={id => {
            setAdding(false);
            goTo(flowEditorLink(window.location.pathname, id));
          }}
        />
      )}
    </section>
  );
}
