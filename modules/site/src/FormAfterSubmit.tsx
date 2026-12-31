import { useState } from 'react';
import { ApiError, EmptyState, ErrorState, PluginRequired, SkeletonText, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getAutomations } from './actionsApi';
import AutomationsTable from './Automations';
import { useI18n } from './i18n';
import RecipeDialog from './RecipeDialog';
import { BUTTON } from './ui';

/**
 * In the form editor: "After someone submits": what happens each time the form is submitted, written as sentences, and "Do something" to add one: the same choices as a button's "When clicked"
 * (email me, notify me, create a task, ...). Without the flows plugin it offers to install it.
 */
export default function FormAfterSubmit({ site, form, canEdit, canPublish, flowsMissing, flowsDenied = false }: { site: { id: string }; form: { id: string; name: string }; canEdit: boolean; canPublish: boolean; flowsMissing: boolean; /** The viewer may not read flows: the list comes masked, read-only. */ flowsDenied?: boolean }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const list = useAsync(() => (flowsMissing ? Promise.resolve(null) : getAutomations(api, site.id, { formId: form.id, page: 1, size: 50 }).then(page => ({ page, forbidden: false })).catch(err => {
    if (err instanceof ApiError && err.status === 403) return { page: null, forbidden: true };
    throw err;
  })), [api, site.id, form.id, flowsMissing]);
  const [adding, setAdding] = useState(false);

  return (
    <section aria-label={t('site.forms.after.title')} className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-heading">{t('site.forms.after.title')}</h3>
        {canEdit && !flowsMissing && <button type="button" className={BUTTON} onClick={() => setAdding(true)}>{t('site.forms.after.add')}</button>}
      </div>
      <p className="text-xs text-muted">{t('site.forms.after.hint')}</p>
      {flowsDenied && <p role="note" data-testid="flows-masked-note" className="rounded-lg bg-control px-3 py-2 text-xs text-muted">{t('site.automations.maskedNote')}</p>}
      {flowsMissing ? (
        <PluginRequired compact plugin="flows" name={t('site.nav.flows')} state="missing" text={t('site.forms.flows.offer')} />
      ) : list.loading && !list.data ? (
        <SkeletonText lines={2} label={t('site.flows.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('site.flows.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : list.data.forbidden || !list.data.page ? (
        <PluginRequired compact plugin="flows" name={t('site.nav.flows')} state="noAccess" text={t('site.forms.flows.offer')} />
      ) : (
        <AutomationsTable siteId={site.id} rows={list.data.page.items} canEdit={canEdit} canPublish={canPublish} canRead={!flowsDenied} compact onChanged={() => void list.refresh()} empty={<EmptyState message={t('site.forms.after.none')} />} />
      )}
      {adding && (
        <RecipeDialog
          siteId={site.id}
          target={{ kind: 'form', formId: form.id }}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            notify(t('site.forms.after.added'), 'success');
            void list.refresh();
          }}
        />
      )}
    </section>
  );
}
