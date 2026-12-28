import { useState } from 'react';
import { Badge, CreatableSelect, DataTable, EmptyState, ErrorState, FormDialog, FormField, Modal, Pagination, SkeletonTable, errorText, useApi, useAsync, useConfirm, useConsole, useClampPage, useForm, useFormErrorText, useQueryPaging, Switch } from '@qodalis/console-kit';
import { createSource, deleteSource, fetchSource, getAllCategories, getSources, updateSource, type FetchResult, type Source } from './api';
import { categoryTree, newSourceForm, sourceFormFrom, sourceInputFrom, sourceRules, toggleId, type Abilities, type SourceForm, type TermRow } from './contentView';
import { useI18n } from './i18n';
import { ACTIONS_COL, BUTTON, Check, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, SourceBadge, TEXTAREA, Toolbar, Trunc } from './ui';

const NONE = '—';
type Target = { kind: 'add' } | { kind: 'edit'; source: Source };

/** The feed importer sources (`content:sources`): add and edit, enable, Fetch now with its result, the last error. */
export default function SourcesTab({ can }: { can: Abilities }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getSources(api, { page: paging.page + 1, size: paging.pageSize }), [api, paging.page, paging.pageSize]);
  const categories = useAsync(() => getAllCategories(api), [api]);
  useClampPage(paging, list.data?.total);
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ source: Source; result: FetchResult } | null>(null);

  const fetchNow = async (source: Source) => {
    setBusy(`fetch:${source.id}`);
    try {
      setResult({ source, result: await fetchSource(api, source.id) });
      list.refresh();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleEnabled = async (source: Source) => {
    setBusy(`toggle:${source.id}`);
    try {
      const { id: _id, lastFetchedAt: _f, lastError: _e, ...rest } = source;
      void _id; void _f; void _e;
      await updateSource(api, source.id, { ...rest, enabled: !source.enabled });
      list.refresh();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = (source: Source) =>
    void confirm({
      title: t('content.sources.deleteTitle', { name: source.name }),
      message: t('content.sources.deleteMessage'),
      confirmLabel: t('content.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteSource(api, source.id);
          notify(t('content.sources.deleted', { name: source.name }), 'success');
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={5} label={t('content.loading')} />;
  if (!list.data) return <ErrorState title={t('content.sources.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      <Toolbar>
        <button type="button" className={PRIMARY_BUTTON} onClick={() => setTarget({ kind: 'add' })}>{t('content.sources.add')}</button>
      </Toolbar>
      <DataTable
        data={list.data.items}
        keyExtractor={s => s.id}
        emptyMessage={<EmptyState message={t('content.sources.empty')} />}
        columns={[
          {
            key: 'name',
            header: t('content.sources.name'),
            render: s => (
              <div className="min-w-0">
                <div className="font-medium text-heading truncate max-w-[16rem]">
                  {s.name}
                  {s.shortName && <SourceBadge name={s.shortName} color={s.color} />}
                </div>
                <Trunc text={s.feedUrl} className="text-xs text-subtle font-mono" max="max-w-[16rem] xl:max-w-[26rem]" />
                <MobileMeta>
                  <Badge variant={s.enabled ? 'success' : 'neutral'}>{s.enabled ? t('content.sources.enabled') : t('content.sources.disabled')}</Badge>
                  {s.lastError && <span className="text-error">{t('content.sources.hasError')}</span>}
                </MobileMeta>
              </div>
            ),
          },
          { key: 'enabled', header: t('content.sources.state'), className: 'hidden sm:table-cell', render: s => <Badge variant={s.enabled ? 'success' : 'neutral'}>{s.enabled ? t('content.sources.enabled') : t('content.sources.disabled')}</Badge> },
          { key: 'interval', header: t('content.sources.interval'), className: 'hidden md:table-cell', render: s => <span className="text-xs text-muted whitespace-nowrap">{t('content.sources.everyMinutes', { minutes: s.intervalMinutes })}</span> },
          { key: 'last', header: t('content.sources.lastFetched'), className: 'hidden md:table-cell', render: s => <span className="text-xs text-muted whitespace-nowrap">{s.lastFetchedAt ? formatDate(s.lastFetchedAt) : NONE}</span> },
          { key: 'error', header: t('content.sources.lastError'), className: 'hidden lg:table-cell', render: s => (s.lastError ? <Trunc text={s.lastError} className="text-xs text-error" max="max-w-[16rem]" /> : <span className="text-xs text-subtle">{NONE}</span>) },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: s => (
              <RowActions
                label={t('content.actionsFor', { title: s.name })}
                items={[
                  { key: 'fetch', label: t('content.sources.fetchNow'), ariaLabel: `${t('content.sources.fetchNow')} ${s.name}`, loading: busy === `fetch:${s.id}`, disabled: busy !== null, onClick: () => void fetchNow(s) },
                  { key: 'edit', label: t('content.edit'), ariaLabel: `${t('content.edit')} ${s.name}`, disabled: busy !== null, onClick: () => setTarget({ kind: 'edit', source: s }) },
                ]}
                overflow={[
                  { key: 'toggle', label: s.enabled ? t('content.sources.disable') : t('content.sources.enable'), disabled: busy !== null, onSelect: () => void toggleEnabled(s) },
                  ...(can.admin ? [{ key: 'rm', label: t('content.delete'), tone: 'danger' as const, disabled: busy !== null, onSelect: () => remove(s) }] : []),
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {target && (
        <SourceDialog
          key={target.kind === 'edit' ? target.source.id : '\0new'}
          target={target}
          categories={categories.data ?? []}
          groups={[...new Set((list.data?.items ?? []).map(x => x.group).filter((g): g is string => !!g))]}
          onClose={() => setTarget(null)}
          onSaved={name => {
            setTarget(null);
            notify(t('content.sources.saved', { name }), 'success');
            list.refresh();
          }}
        />
      )}
      <Modal
        open={result !== null}
        onClose={() => setResult(null)}
        title={result ? t('content.sources.fetchTitle', { name: result.source.name }) : ''}
        actions={<button type="button" className={BUTTON} onClick={() => setResult(null)}>{t('content.close')}</button>}
      >
        {result && (
          <div className="space-y-2 text-sm" data-testid="fetch-result">
            {result.result.error ? <p role="alert" className="text-error break-words">{t('content.sources.fetchFailed', { message: result.result.error })}</p> : null}
            <p>{t('content.sources.fetchResult', { fetched: result.result.fetched, added: result.result.added, skipped: result.result.skipped })}</p>
          </div>
        )}
      </Modal>
      {dialog}
    </div>
  );
}

function SourceDialog({ target, categories, groups, onClose, onSaved }: { target: Target; categories: import('./api').Category[]; groups: string[]; onClose: () => void; onSaved: (name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const editing = target.kind === 'edit' ? target.source : null;
  const form = useForm<SourceForm>({ initial: editing ? sourceFormFrom(editing) : newSourceForm(), rules: sourceRules({ terms: t('content.article.problem.terms'), patterns: t('content.sources.problem.patterns'), color: t('content.sources.problem.color'), group: t('content.sources.problem.group') }) });
  const formText = useFormErrorText();
  const values = form.values;
  const tree = categoryTree(categories);
  const termsError = form.visibleError('terms');
  const labels = {
    name: t('content.sources.name'),
    feedUrl: t('content.sources.feedUrl'),
    intervalMinutes: t('content.sources.intervalMinutes'),
    summaryLength: t('content.sources.summaryLength'),
    terms: t('content.sources.terms'),
    excludeUrlPatterns: t('content.sources.excludeUrlPatterns'),
    maxAgeDays: t('content.sources.maxAgeDays'),
    shortName: t('content.sources.shortName'),
    color: t('content.sources.color'),
    website: t('content.sources.website'),
    group: t('content.sources.group'),
  };

  const save = async (v: SourceForm) => {
    if (editing) await updateSource(api, editing.id, sourceInputFrom(v, false));
    else await createSource(api, sourceInputFrom(v, true));
    onSaved(v.name.trim());
  };

  const updateTerm = (index: number, patch: Partial<TermRow>) => form.setValue('terms', values.terms.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <FormDialog
      onClose={onClose}
      size="lg"
      title={editing ? t('content.sources.editTitle', { name: editing.name }) : t('content.sources.addTitle')}
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={t('content.save')}
      cancelLabel={t('content.cancel')}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="name" label={t('content.sources.name')}>
          {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
        </FormField>
        {!editing && (
          <FormField form={form} name="id" label={t('content.sources.id')} hint={t('content.sources.idHint')}>
            {p => <input {...p} className={INPUT} autoComplete="off" />}
          </FormField>
        )}
      </div>
      <FormField form={form} name="feedUrl" label={t('content.sources.feedUrl')}>
        {p => <input {...p} className={INPUT} placeholder="https://" inputMode="url" autoComplete="off" />}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField form={form} name="intervalMinutes" label={t('content.sources.intervalMinutes')}>
          {p => <input {...p} className={INPUT} inputMode="numeric" />}
        </FormField>
        <FormField form={form} name="summaryLength" label={t('content.sources.summaryLength')}>
          {p => <input {...p} className={INPUT} inputMode="numeric" />}
        </FormField>
        <FormField form={form} name="language" label={t('content.article.language')}>
          {p => <input {...p} className={INPUT} placeholder="en" autoComplete="off" />}
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="shortName" label={t('content.sources.shortName')}>
          {p => <input {...p} className={INPUT} maxLength={32} autoComplete="off" />}
        </FormField>
        <FormField form={form} name="color" label={t('content.sources.color')} hint={t('content.sources.colorHint')}>
          {p => <input {...p} className={INPUT} placeholder="#1a73e8" autoComplete="off" />}
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="website" label={t('content.sources.website')}>
          {p => <input {...p} className={INPUT} placeholder="https://" inputMode="url" autoComplete="off" />}
        </FormField>
        <FormField form={form} name="group" label={t('content.sources.group')} hint={t('content.sources.groupHint')}>
          {p => <CreatableSelect id={p.id} name={p.name} size="md" width="full" existing={groups} value={typeof p.value === 'string' ? p.value : ''} onChange={p.onChange} onBlur={p.onBlur} aria-invalid={p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
        </FormField>
      </div>
      <FormField form={form} name="maxAgeDays" label={t('content.sources.maxAgeDays')} hint={t('content.sources.maxAgeDaysHint')}>
        {p => <input {...p} className={INPUT} inputMode="numeric" />}
      </FormField>
      <FormField form={form} name="excludeUrlPatterns" label={t('content.sources.excludeUrlPatterns')} hint={t('content.sources.excludeUrlPatternsHint')}>
        {p => <textarea {...p} className={TEXTAREA} rows={3} spellCheck={false} />}
      </FormField>
      <div className="flex flex-wrap gap-x-6">
        <Switch label={t('content.sources.enabled')} checked={values.enabled} onChange={on => form.setValue('enabled', on)} />
        <Switch label={t('content.sources.requireApproval')} checked={values.requireApproval} onChange={on => form.setValue('requireApproval', on)} />
        <Switch label={t('content.sources.allowImages')} checked={values.allowImages} onChange={on => form.setValue('allowImages', on)} />
      </div>
      {tree.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-xs text-muted">{t('content.article.categories')}</legend>
          {tree.map(({ category, depth }) => (
            <div key={category.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
              <Check label={category.name} checked={values.categories.includes(category.id)} onChange={on => form.setValue('categories', toggleId(values.categories, category.id, on))} />
            </div>
          ))}
        </fieldset>
      )}
      <div className="space-y-2">
        <span className="block text-xs text-muted">{t('content.sources.terms')}</span>
        {values.terms.map((row, index) => (
          <div key={index} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
            <input aria-label={t('content.article.termKey')} placeholder={t('content.article.termKey')} value={row.key} onChange={e => updateTerm(index, { key: e.target.value })} onBlur={() => form.touch('terms')} className={INPUT} autoComplete="off" />
            <input aria-label={t('content.article.termValues')} placeholder={t('content.article.termValues')} value={row.values} onChange={e => updateTerm(index, { values: e.target.value })} onBlur={() => form.touch('terms')} className={INPUT} autoComplete="off" />
            <button type="button" aria-label={t('content.article.termRemove')} className={BUTTON} onClick={() => form.setValue('terms', values.terms.filter((_, i) => i !== index))}>✕</button>
          </div>
        ))}
        <button type="button" className={BUTTON} onClick={() => form.setValue('terms', [...values.terms, { key: '', values: '' }])}>{t('content.article.termAdd')}</button>
        {termsError !== undefined && <p role="alert" className="text-xs text-error">{formText(termsError)}</p>}
      </div>
    </FormDialog>
  );
}
