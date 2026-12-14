import { useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Modal, Pagination, SkeletonTable, errorText, useApi, useAsync, useConfirm, useConsole, useClampPage, useQueryPaging } from '@qodalis/console-kit';
import { createSource, deleteSource, fetchSource, getAllCategories, getSources, updateSource, type FetchResult, type Source } from './api';
import { categoryTree, newSourceForm, sourceFormFrom, sourceInputFrom, toggleId, validateSource, type Abilities, type SourceForm, type TermRow } from './contentView';
import { useI18n, type MessageKey } from './i18n';
import { ACTIONS_COL, BUTTON, Check, Field, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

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
                <div className="font-medium text-heading truncate max-w-[16rem]">{s.name}</div>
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

function SourceDialog({ target, categories, onClose, onSaved }: { target: Target; categories: import('./api').Category[]; onClose: () => void; onSaved: (name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const editing = target.kind === 'edit' ? target.source : null;
  const [form, setForm] = useState<SourceForm>(editing ? sourceFormFrom(editing) : newSourceForm());
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const problems = validateSource(form);
  const set = <K extends keyof SourceForm>(key: K, value: SourceForm[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const problem = (field: keyof typeof problems) => (showErrors && problems[field] ? t(`content.sources.problem.${field}` as MessageKey) : null);
  const tree = categoryTree(categories);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (Object.keys(problems).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      if (editing) await updateSource(api, editing.id, sourceInputFrom(form, false));
      else await createSource(api, sourceInputFrom(form, true));
      onSaved(form.name.trim());
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  const updateTerm = (index: number, patch: Partial<TermRow>) => set('terms', form.terms.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? t('content.sources.editTitle', { name: editing.name }) : t('content.sources.addTitle')}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('content.cancel')}</button>
          <button type="submit" form="content-source-form" className={PRIMARY_BUTTON} disabled={saving}>{t('content.save')}</button>
        </>
      }
    >
      <form id="content-source-form" onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('content.sources.name')} error={problem('name')}>
            <input value={form.name} onChange={e => set('name', e.target.value)} className={INPUT} autoFocus autoComplete="off" />
          </Field>
          {!editing && (
            <Field label={t('content.sources.id')} hint={t('content.sources.idHint')}>
              <input value={form.id} onChange={e => set('id', e.target.value)} className={INPUT} autoComplete="off" />
            </Field>
          )}
        </div>
        <Field label={t('content.sources.feedUrl')} error={problem('feedUrl')}>
          <input value={form.feedUrl} onChange={e => set('feedUrl', e.target.value)} className={INPUT} placeholder="https://" inputMode="url" autoComplete="off" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('content.sources.intervalMinutes')} error={problem('intervalMinutes')}>
            <input value={form.intervalMinutes} onChange={e => set('intervalMinutes', e.target.value)} className={INPUT} inputMode="numeric" />
          </Field>
          <Field label={t('content.sources.summaryLength')} error={problem('summaryLength')}>
            <input value={form.summaryLength} onChange={e => set('summaryLength', e.target.value)} className={INPUT} inputMode="numeric" />
          </Field>
          <Field label={t('content.article.language')}>
            <input value={form.language} onChange={e => set('language', e.target.value)} className={INPUT} placeholder="en" autoComplete="off" />
          </Field>
        </div>
        <div className="flex flex-wrap gap-x-6">
          <Check label={t('content.sources.enabled')} checked={form.enabled} onChange={on => set('enabled', on)} />
          <Check label={t('content.sources.requireApproval')} checked={form.requireApproval} onChange={on => set('requireApproval', on)} />
          <Check label={t('content.sources.allowImages')} checked={form.allowImages} onChange={on => set('allowImages', on)} />
        </div>
        {tree.length > 0 && (
          <fieldset className="space-y-1">
            <legend className="text-xs text-muted">{t('content.article.categories')}</legend>
            {tree.map(({ category, depth }) => (
              <div key={category.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
                <Check label={category.name} checked={form.categories.includes(category.id)} onChange={on => set('categories', toggleId(form.categories, category.id, on))} />
              </div>
            ))}
          </fieldset>
        )}
        <div className="space-y-2">
          <span className="block text-xs text-muted">{t('content.sources.terms')}</span>
          {form.terms.map((row, index) => (
            <div key={index} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
              <input aria-label={t('content.article.termKey')} placeholder={t('content.article.termKey')} value={row.key} onChange={e => updateTerm(index, { key: e.target.value })} className={INPUT} autoComplete="off" />
              <input aria-label={t('content.article.termValues')} placeholder={t('content.article.termValues')} value={row.values} onChange={e => updateTerm(index, { values: e.target.value })} className={INPUT} autoComplete="off" />
              <button type="button" aria-label={t('content.article.termRemove')} className={BUTTON} onClick={() => set('terms', form.terms.filter((_, i) => i !== index))}>✕</button>
            </div>
          ))}
          <button type="button" className={BUTTON} onClick={() => set('terms', [...form.terms, { key: '', values: '' }])}>{t('content.article.termAdd')}</button>
        </div>
        {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      </form>
    </Modal>
  );
}
