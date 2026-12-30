import { useState } from 'react';
import {
  Badge, EmptyState, ErrorState, FormDialog, FormField, PageHeader, Pagination, SkeletonText, custom, maxLength, required,
  useApi, useAsync, useClampPage, useConsole, useForm, useQueryPaging,
} from '@qodalis/console-kit';
import { createSite, deleteSite, getSites, getStats, isCode, errorBody, type Site } from './api';
import { useI18n } from './i18n';
import { hasField, useErrorText } from './errors';
import { abilities, sitePath } from './siteView';
import { hostsProblem, normalizePrefix, parseHosts, prefixProblem, siteAddress, validLanguage } from './sitesView';
import { BUTTON, CARD, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';

/** The sites (`/`): a card each with its address and state, "New site", delete (both `site:admin`). */
export default function SitesPage() {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission, navigate, notify } = useConsole();
  const can = abilities(hasPermission);
  const paging = useQueryPaging();
  const list = useAsync(() => getSites(api, { page: paging.page + 1, size: paging.pageSize }), [api, paging.page, paging.pageSize]);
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
        ) : sites.length === 0 ? (
          <EmptyState
            message={t('site.sites.empty')}
            detail={can.admin ? t('site.sites.emptyHint') : t('site.sites.emptyReadOnly')}
            action={newButton}
          />
        ) : (
          <>
            <ul aria-label={t('site.sites.list')} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {sites.map(site => (
                <SiteCard key={site.id} site={site} canDelete={can.admin} onOpen={() => navigate(sitePath(site.id))} onDelete={() => setDeleting(site)} />
              ))}
            </ul>
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
      {creating && (
        <CreateSiteDialog
          onClose={() => setCreating(false)}
          onCreated={site => {
            setCreating(false);
            notify(t('site.sites.create.done', { name: site.name }), 'success');
            navigate(sitePath(site.id));
          }}
        />
      )}
      {deleting && (
        <DeleteSiteDialog
          site={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            notify(t('site.sites.delete.done', { name: deleting.name }), 'success');
            setDeleting(null);
            void list.refresh();
          }}
        />
      )}
    </>
  );
}

function SiteCard({ site, canDelete, onOpen, onDelete }: { site: Site; canDelete: boolean; onOpen: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const live = site.activeVersionId !== null;
  const address = siteAddress(site);
  return (
    <li className={`${CARD} flex flex-col`}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('site.sites.open', { name: site.name })}
        className="flex-1 text-left p-4 space-y-2 rounded-xl hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="text-sm font-medium text-heading break-words min-w-0">{site.name}</span>
          <Badge variant={live ? 'success' : 'neutral'} dot>{live ? t('site.sites.live') : t('site.sites.notPublished')}</Badge>
        </div>
        <div className="text-xs text-text font-mono break-all">{address ?? t('site.sites.root')}</div>
        <div className="text-xs text-muted break-words">{site.hosts.length > 0 ? t('site.sites.hosts', { hosts: site.hosts.join(', ') }) : t('site.sites.anyHost')}</div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{t('site.sites.pages', { count: site.pageCount })}</span>
          <span>{t('site.sites.language', { language: site.language })}</span>
        </div>
      </button>
      {canDelete && (
        <div role="group" aria-label={t('site.sites.actionsFor', { name: site.name })} className="flex justify-end px-3 pb-3">
          <button type="button" className={`${BUTTON} text-error`} aria-label={t('site.sites.deleteAria', { name: site.name })} onClick={onDelete}>{t('site.sites.delete')}</button>
        </div>
      )}
    </li>
  );
}

type CreateForm = {
  name: string;
  pathPrefix: string;
  hosts: string;
  language: string;
};

function CreateSiteDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (site: Site) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const form = useForm<CreateForm>({
    initial: { name: '', pathPrefix: '', hosts: '', language: 'en' },
    rules: {
      name: [required(), maxLength(200)],
      pathPrefix: custom<string, CreateForm>(value => {
        const problem = prefixProblem(value);
        return problem && t(`site.sites.error.prefix${problem === 'format' ? 'Format' : problem === 'segments' ? 'Segments' : 'Reserved'}`);
      }),
      hosts: custom<string, CreateForm>(value => {
        const problem = hostsProblem(value);
        return problem && t(problem === 'count' ? 'site.sites.error.hostsCount' : 'site.sites.error.hostsFormat');
      }),
      language: [required(), custom<string, CreateForm>(value => (validLanguage(value) ? null : t('site.sites.error.language')))],
    },
  });
  const labels = { name: t('site.sites.create.name'), pathPrefix: t('site.sites.create.prefix'), hosts: t('site.sites.create.hosts'), language: t('site.sites.create.language') };

  const save = async (values: CreateForm) => {
    try {
      const site = await createSite(api, {
        name: values.name.trim(),
        pathPrefix: normalizePrefix(values.pathPrefix),
        hosts: parseHosts(values.hosts),
        language: values.language.trim(),
      });
      onCreated(site);
    } catch (err) {
      if (isCode(err, 'address_taken', 409)) {
        const field = errorBody(err)?.field;
        form.setServerError(field === 'hosts' ? 'hosts' : 'pathPrefix', t('site.sites.error.addressTaken'));
        return;
      }
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  return (
    <FormDialog onClose={onClose} title={t('site.sites.create.title')} form={form} onSubmit={save} labels={labels} submitLabel={t('site.sites.create.submit')}>
      <FormField form={form} name="name" label={labels.name} hint={t('site.sites.create.nameHint')} required>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
      </FormField>
      <FormField form={form} name="pathPrefix" label={labels.pathPrefix} hint={t('site.sites.create.prefixHint')}>
        {p => <input {...p} className={`${INPUT} font-mono`} placeholder={t('site.sites.create.prefixPlaceholder')} autoComplete="off" spellCheck={false} />}
      </FormField>
      <FormField form={form} name="hosts" label={labels.hosts} hint={t('site.sites.create.hostsHint')}>
        {p => <textarea {...p} className={TEXTAREA} rows={2} spellCheck={false} />}
      </FormField>
      <FormField form={form} name="language" label={labels.language} hint={t('site.sites.create.languageHint')} required>
        {p => <input {...p} className={INPUT} autoComplete="off" spellCheck={false} />}
      </FormField>
    </FormDialog>
  );
}

type DeleteForm = {
  name: string;
};

/** Deleting a site removes everything it owns: the person types its name. */
function DeleteSiteDialog({ site, onClose, onDeleted }: { site: Site; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const form = useForm<DeleteForm>({
    initial: { name: '' },
    rules: { name: [required(), custom<string, DeleteForm>(value => (value.trim() === site.name ? null : t('site.sites.delete.mismatch', { name: site.name })))] },
  });
  const save = async () => {
    try {
      await deleteSite(api, site.id);
    } catch (err) {
      form.setSubmitError(`${t('site.sites.delete.failed')}: ${errorText(err)}`);
      return;
    }
    onDeleted();
  };
  return (
    <FormDialog onClose={onClose} title={t('site.sites.delete.title', { name: site.name })} form={form} onSubmit={save} labels={{ name: t('site.sites.delete.confirmLabel') }} submitLabel={t('site.sites.delete.submit')}>
      <p className="text-sm text-text">{t('site.sites.delete.message')}</p>
      <FormField form={form} name="name" label={t('site.sites.delete.confirmLabel')}>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" placeholder={site.name} />}
      </FormField>
    </FormDialog>
  );
}
