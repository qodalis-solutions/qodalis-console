import { useCallback, useId, useMemo, useState } from 'react';
import { Badge, ErrorState, FormField, Modal, Pagination, SkeletonPage, SubmitButton, errorText, useAsync, useClampPage, useConfirm, useConsole, useForm, useFormErrorText, useQueryPaging } from '@qodalis/console-kit';
import {
  createArticle, deleteArticle, getAllCategories, getArticle, getRevision, getRevisions, restoreRevision, updateArticle,
  type Article, type RevisionInfo, type RevisionSnapshot,
} from './api';
import { useApi } from '@qodalis/console-kit';
import {
  articleRules, categoryTree, conflictKind, formFromArticle, inputFromForm, isDirty, newForm, settableStatuses, slugify, statusTone, toggleId,
  type Abilities, type ArticleForm, type TermRow,
} from './contentView';
import { useI18n, type MessageKey } from './i18n';
import MarkdownPreview from './MarkdownPreview';
import { SuggestionList } from './TermSuggestions';
import { pickValue, suggestValues, useTaxonomies, useTaxonomyValues } from './taxonomySuggest';
import type { TaxonomySummary } from './api';
import { BUTTON, CARD, Check, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';

const loadNumbers = new WeakMap<Article, number>();
let loadCount = 0;
/** A number per loaded article object: a new load (Reload, Restore, Save) is a new number, a re-render keeps it. */
function loadNumber(article: Article): number {
  let n = loadNumbers.get(article);
  if (n === undefined) {
    n = ++loadCount;
    loadNumbers.set(article, n);
  }
  return n;
}

type Mode = 'write' | 'preview' | 'split';
type Conflict = { kind: 'stale' } | null;

/**
 * The article editor (`?article=<id>`, `?article=new`): every field of the article, the markdown body beside its
 * preview, saving with the revision the edit started from (a 409 offers Reload or Keep my edits), the revision list
 * with Restore, Delete.
 */
export default function ArticleEditor({ id, can, onClose, onOpen }: { id: string; can: Abilities; onClose: () => void; onOpen: (id: string) => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const isNew = id === 'new';
  const loaded = useAsync(async () => (isNew ? null : await getArticle(api, id)), [api, id]);
  // The article a save or a restore answered with is the new state (no second GET); Reload fetches again
  const [fresh, setFresh] = useState<Article | null>(null);
  const current = fresh ?? loaded.data;
  const categories = useAsync(() => getAllCategories(api), [api]);
  // Every load gives the form a fresh start: the key changes when a new article object arrives (Reload, Restore, Save)
  const loadId = current ? loadNumber(current) : 0;

  if (!isNew && loaded.loading && !current) return <SkeletonPage label={t('content.loading')} />;
  if (!isNew && !current) return <ErrorState title={t('content.article.loadFailed')} error={loaded.error} onRetry={loaded.refetch} />;

  return (
    <EditorBody
      key={`${id}:${loadId}`}
      article={current}
      can={can}
      categories={categories.data ?? []}
      onClose={onClose}
      onOpen={onOpen}
      reload={() => {
        setFresh(null);
        loaded.refetch();
      }}
      onSaved={setFresh}
      t={t}
      formatDate={formatDate}
      notify={notify}
      confirm={confirm}
      dialog={dialog}
    />
  );
}

interface BodyProps {
  article: Article | null;
  can: Abilities;
  categories: import('./api').Category[];
  onClose: () => void;
  onOpen: (id: string) => void;
  reload: () => void;
  onSaved: (article: Article) => void;
  t: ReturnType<typeof useI18n>['t'];
  formatDate: ReturnType<typeof useI18n>['formatDate'];
  notify: ReturnType<typeof useConsole>['notify'];
  confirm: ReturnType<typeof useConfirm>['confirm'];
  dialog: React.ReactNode;
}

function EditorBody({ article, can, categories, onClose, onOpen, reload, onSaved, t, formatDate, notify, confirm, dialog }: BodyProps) {
  const api = useApi();
  const initial = useMemo(() => (article ? formFromArticle(article) : newForm()), [article]);
  const [revision, setRevision] = useState<number | undefined>(article?.revision);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [mode, setMode] = useState<Mode>('write');
  const form = useForm<ArticleForm>({
    initial,
    rules: articleRules({ slug: t('content.article.problem.slug'), publishAt: t('content.article.problem.publishAt'), terms: t('content.article.problem.terms') }),
  });
  const formText = useFormErrorText();
  const values = form.values;
  const dirty = isDirty(values, initial);
  const readOnly = !can.write;
  const tree = useMemo(() => categoryTree(categories), [categories]);
  const link = values.kind === 'link';
  const statuses = settableStatuses(can, article?.status);
  const labels = {
    title: t('content.article.title'),
    slug: t('content.article.slug'),
    sourceUrl: t('content.article.sourceUrl'),
    publishAt: t('content.article.publishAt'),
    terms: t('content.article.terms'),
  };

  /** A server 400 about an input that is not on screen (the body of a link, the time of an unscheduled article) goes in the banner. */
  const hiddenNames: (keyof ArticleForm)[] = [link ? 'body' : 'sourceUrl', ...(values.status === 'scheduled' ? [] : (['publishAt'] as const))];
  const hiddenError = hiddenNames.map(name => form.visibleError(name)).find(e => e !== undefined);
  const banner = form.submitError ?? (hiddenError !== undefined ? formText(hiddenError) : null);

  const save = async () => {
    form.clearServerErrors();
    try {
      if (article) {
        const saved = await updateArticle(api, article.id, inputFromForm(values, revision));
        notify(t('content.article.saved'), 'success');
        onSaved(saved);
      } else {
        const created = await createArticle(api, inputFromForm(values));
        notify(t('content.article.created'), 'success');
        onOpen(created.id);
      }
      setConflict(null);
    } catch (err) {
      const kind = conflictKind(err);
      if (kind === 'stale') setConflict({ kind: 'stale' });
      else if (kind === 'slug') form.setServerError('slug', t('content.article.slugTaken'));
      else throw err; // a 400 naming an input goes under it, anything else in the banner (see useForm)
    }
  };

  /** Someone saved after this edit started: keep the edits on top of their revision. */
  const keepMine = async () => {
    if (!article) return;
    try {
      const latest = await getArticle(api, article.id);
      setRevision(latest.revision);
      setConflict(null);
      notify(t('content.article.keptMine', { revision: latest.revision }), 'info');
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  const remove = () =>
    article &&
    void confirm({
      title: t('content.article.deleteTitle', { title: article.title }),
      message: t('content.article.deleteMessage'),
      confirmLabel: t('content.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteArticle(api, article.id);
          notify(t('content.article.deleted'), 'success');
          onClose();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  const back = () => {
    if (!dirty) return onClose();
    void confirm({ title: t('content.article.discardTitle'), message: t('content.article.discardMessage'), confirmLabel: t('content.article.discard'), tone: 'danger', onConfirm: onClose });
  };

  const bodyError = form.visibleError('body');
  const categoriesError = form.visibleError('categories');
  const termsError = form.visibleError('terms');

  return (
    <div className="space-y-4" data-testid="article-editor">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={back}>← {t('content.back')}</button>
        <h3 className="text-base font-semibold text-heading min-w-0 truncate">{article ? article.title : t('content.article.new')}</h3>
        {article && <Badge variant={statusTone(article)}>{t(`content.status.${article.status}` as MessageKey)}</Badge>}
        {article && <span className="text-xs text-subtle">{t('content.article.revisionNo', { revision: article.revision })}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {article && can.admin && <button type="button" className={`${BUTTON} text-error`} onClick={remove}>{t('content.delete')}</button>}
          {!readOnly && <SubmitButton form={form} labels={labels} savingLabel={t('content.saving')}>{t('content.save')}</SubmitButton>}
        </div>
      </div>

      {article?.redirectedFrom && <p className="text-xs text-subtle">{t('content.article.redirectedFrom', { slug: article.redirectedFrom })}</p>}

      {conflict && (
        <div role="alert" data-testid="stale-revision" className="rounded-xl border border-warning/30 bg-warning/[0.06] p-4 space-y-2">
          <p className="text-sm text-heading font-medium">{t('content.article.staleTitle')}</p>
          <p className="text-sm text-muted">{t('content.article.staleMessage')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY_BUTTON} onClick={reload}>{t('content.article.reload')}</button>
            <button type="button" className={BUTTON} onClick={() => void keepMine()}>{t('content.article.keepMine')}</button>
          </div>
        </div>
      )}
      {banner && <p role="alert" className="text-sm text-error break-words">{banner}</p>}

      <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate>
      <fieldset disabled={readOnly} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] min-w-0 border-0 p-0 m-0">
        <div className="space-y-3 min-w-0">
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <FormField form={form} name="title" label={t('content.article.title')}>
              {p => <input {...p} className={INPUT} autoComplete="off" />}
            </FormField>
            <FormField form={form} name="kind" label={t('content.article.kind')}>
              {p => (
                <select {...p} className={INPUT} disabled={!!article}>
                  <option value="article">{t('content.kind.article')}</option>
                  <option value="link">{t('content.kind.link')}</option>
                </select>
              )}
            </FormField>
          </div>
          <FormField form={form} name="slug" label={t('content.article.slug')} hint={values.slug ? undefined : t('content.article.slugHint', { slug: slugify(values.title) || '…' })}>
            {p => <input {...p} className={INPUT} autoComplete="off" placeholder={slugify(values.title)} />}
          </FormField>
          {article && article.oldSlugs.length > 0 && <p className="text-xs text-subtle">{t('content.article.oldSlugs', { slugs: article.oldSlugs.join(', ') })}</p>}
          <FormField form={form} name="excerpt" label={t('content.article.excerpt')}>
            {p => <textarea {...p} rows={3} className={INPUT} />}
          </FormField>
          {link ? (
            <FormField form={form} name="sourceUrl" label={t('content.article.sourceUrl')} hint={t('content.article.sourceUrlHint')}>
              {p => <input {...p} className={INPUT} placeholder="https://" inputMode="url" />}
            </FormField>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">{t('content.article.body')}</span>
                <div role="group" aria-label={t('content.article.view')} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
                  {(['write', 'preview', 'split'] as Mode[]).map(m => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      className={`px-3 py-1.5 ${m === 'split' ? 'hidden lg:block' : ''} ${mode === m ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}
                    >
                      {t(`content.article.view.${m}` as MessageKey)}
                    </button>
                  ))}
                </div>
              </div>
              {bodyError !== undefined && <p id={`${form.fieldId('body')}-error`} role="alert" className="text-xs text-error">{formText(bodyError)}</p>}
              <div className={mode === 'split' ? 'grid gap-3 lg:grid-cols-2' : ''}>
                {mode !== 'preview' && (
                  <textarea
                    {...form.field('body')}
                    aria-label={t('content.article.body')}
                    rows={18}
                    spellCheck
                    className={`${TEXTAREA} min-h-[16rem] resize-y`}
                  />
                )}
                {mode !== 'write' && (
                  <div className={`${CARD} p-4 min-h-[16rem] min-w-0 overflow-auto max-h-[60vh]`}>
                    <MarkdownPreview text={values.body} empty={t('content.article.previewEmpty')} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-4 min-w-0">
          <Panel title={t('content.article.publishing')}>
            <FormField form={form} name="status" label={t('content.article.status')}>
              {p => (
                <select {...p} className={INPUT}>
                  {statuses.map(s => <option key={s} value={s}>{t(`content.status.${s}` as MessageKey)}</option>)}
                </select>
              )}
            </FormField>
            {values.status === 'scheduled' && (
              <FormField form={form} name="publishAt" label={t('content.article.publishAt')}>
                {p => <input {...p} type="datetime-local" className={INPUT} />}
              </FormField>
            )}
            {article?.publishedAt && <p className="text-xs text-subtle">{t('content.article.publishedAt', { date: formatDate(article.publishedAt) })}</p>}
            <FormField form={form} name="commentsMode" label={t('content.article.commentsMode')}>
              {p => (
                <select {...p} className={INPUT}>
                  {values.commentsMode === '' && <option value="">{t('content.commentsMode.default')}</option>}
                  <option value="open">{t('content.commentsMode.open')}</option>
                  <option value="closed">{t('content.commentsMode.closed')}</option>
                  <option value="hidden">{t('content.commentsMode.hidden')}</option>
                </select>
              )}
            </FormField>
            <FormField form={form} name="language" label={t('content.article.language')} hint={t('content.article.languageHint')}>
              {p => <input {...p} className={INPUT} placeholder="en" autoComplete="off" />}
            </FormField>
            <FormField form={form} name="authors" label={t('content.article.authors')} hint={t('content.article.listHint')}>
              {p => <input {...p} className={INPUT} autoComplete="off" />}
            </FormField>
            <FormField form={form} name="coverUrl" label={t('content.article.coverUrl')}>
              {p => <input {...p} className={INPUT} placeholder="https://" inputMode="url" />}
            </FormField>
          </Panel>

          <Panel title={t('content.article.categories')}>
            {categoriesError !== undefined && <p role="alert" className="text-xs text-error">{formText(categoriesError)}</p>}
            {tree.length === 0 ? (
              <p className="text-xs text-subtle">{t('content.article.noCategories')}</p>
            ) : (
              <ul className="space-y-0.5" aria-label={t('content.article.categories')}>
                {tree.map(({ category, depth }) => (
                  <li key={category.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
                    <Check label={category.name} checked={values.categories.includes(category.id)} onChange={on => form.setValue('categories', toggleId(values.categories, category.id, on))} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={t('content.article.tagsAndTerms')}>
            <FormField form={form} name="tags" label={t('content.article.tags')} hint={t('content.article.tagsHint')}>
              {p => <input {...p} className={INPUT} autoComplete="off" />}
            </FormField>
            <TermsEditor rows={values.terms} onChange={rows => form.setValue('terms', rows)} onBlur={() => form.touch('terms')} t={t} />
            {termsError !== undefined && <p role="alert" className="text-xs text-error">{formText(termsError)}</p>}
          </Panel>

          <details className={`${CARD} p-3`}>
            <summary className="cursor-pointer text-sm font-medium text-heading">{t('content.article.seo')}</summary>
            <div className="mt-3 space-y-3">
              <FormField form={form} name="metaTitle" label={t('content.article.metaTitle')}>{p => <input {...p} className={INPUT} />}</FormField>
              <FormField form={form} name="metaDescription" label={t('content.article.metaDescription')}>{p => <textarea {...p} rows={2} className={INPUT} />}</FormField>
              <FormField form={form} name="canonicalUrl" label={t('content.article.canonicalUrl')}>{p => <input {...p} className={INPUT} placeholder="https://" inputMode="url" />}</FormField>
              <FormField form={form} name="ogImageUrl" label={t('content.article.ogImageUrl')}>{p => <input {...p} className={INPUT} placeholder="https://" inputMode="url" />}</FormField>
            </div>
          </details>
        </aside>
      </fieldset>
      </form>

      {article && <Revisions article={article} can={can} onRestored={onSaved} t={t} formatDate={formatDate} notify={notify} confirm={confirm} />}
      {dialog}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={`${CARD} p-3 space-y-3`}>
      <h4 className="text-sm font-medium text-heading">{title}</h4>
      {children}
    </section>
  );
}

/** Custom taxonomies as rows: a key (e.g. `countries`) and its comma separated values. */
function TermsEditor({ rows, onChange, onBlur, t }: { rows: TermRow[]; onChange: (rows: TermRow[]) => void; onBlur: () => void; t: BodyProps['t'] }) {
  const update = (index: number, patch: Partial<TermRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const taxonomies = useTaxonomies();
  const listId = useId();
  return (
    <div className="space-y-2">
      <span className="block text-xs text-muted">{t('content.article.terms')}</span>
      {/* The existing taxonomies, offered by the browser as the key is typed */}
      <datalist id={listId}>{taxonomies.map(tx => <option key={tx.key} value={tx.key} />)}</datalist>
      {rows.map((row, index) => (
        <TermRowEditor key={index} row={row} taxonomies={taxonomies} listId={listId} t={t} onBlur={onBlur}
          onChange={patch => update(index, patch)} onRemove={() => onChange(rows.filter((_, i) => i !== index))} />
      ))}
      <button type="button" className={BUTTON} onClick={() => onChange([...rows, { key: '', values: '' }])}>{t('content.article.termAdd')}</button>
    </div>
  );
}

/** One taxonomy row: the key with the existing keys as suggestions, the values with the values already used under that key. */
function TermRowEditor({ row, taxonomies, listId, t, onBlur, onChange, onRemove }: { row: TermRow; taxonomies: TaxonomySummary[]; listId: string; t: BodyProps['t']; onBlur: () => void; onChange: (patch: Partial<TermRow>) => void; onRemove: () => void }) {
  const [focused, setFocused] = useState(false);
  const typing = row.values.split(',').pop() ?? '';
  const known = useTaxonomyValues(row.key, taxonomies, typing);
  const options = focused ? suggestValues(known, row.values) : [];
  return (
    <div className="grid grid-cols-[1fr_1.4fr_auto] gap-2 items-start">
      <input aria-label={t('content.article.termKey')} placeholder={t('content.article.termKey')} value={row.key} list={listId} onChange={e => onChange({ key: e.target.value })} onBlur={onBlur} className={INPUT} autoComplete="off" />
      <div className="relative">
        <input aria-label={t('content.article.termValues')} placeholder={t('content.article.termValues')} value={row.values} onChange={e => onChange({ values: e.target.value })}
          onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); onBlur(); }} className={INPUT} autoComplete="off" />
        <SuggestionList id={`${listId}-values`} label={t('content.article.termSuggestions')} options={options} onPick={value => onChange({ values: pickValue(row.values, value) })}
          className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-auto bg-surface border border-border rounded-lg shadow-lg py-1" />
      </div>
      <button type="button" aria-label={t('content.article.termRemove')} className={BUTTON} onClick={onRemove}>✕</button>
    </div>
  );
}

/** The revisions of an article: when and who, the snapshot of one, and Restore (`content:publish`). */
function Revisions({ article, can, onRestored, t, formatDate, notify, confirm }: { article: Article; can: Abilities; onRestored: (article: Article) => void } & Pick<BodyProps, 't' | 'formatDate' | 'notify' | 'confirm'>) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const paging = useQueryPaging({ prefix: 'rev' });
  const list = useAsync(async () => (open ? await getRevisions(api, article.id, { page: paging.page + 1, size: paging.pageSize }) : { items: [], total: 0 }), [api, article.id, article.revision, open, paging.page, paging.pageSize]);
  useClampPage(paging, open ? list.data?.total : undefined);
  const [viewing, setViewing] = useState<RevisionSnapshot | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const view = useCallback(async (revision: number) => {
    setBusy(revision);
    try {
      setViewing(await getRevision(api, article.id, revision));
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  }, [api, article.id, notify]);

  const restore = (info: RevisionInfo) =>
    void confirm({
      title: t('content.revisions.restoreTitle', { revision: info.revision }),
      message: t('content.revisions.restoreMessage'),
      confirmLabel: t('content.revisions.restore'),
      onConfirm: async () => {
        try {
          const restored = await restoreRevision(api, article.id, info.revision);
          notify(t('content.revisions.restored', { revision: info.revision }), 'success');
          onRestored(restored);
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  return (
    <section className={`${CARD} p-3`} aria-label={t('content.revisions.title')}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="text-sm font-medium text-heading">
        {open ? '▾' : '▸'} {t('content.revisions.title')}
      </button>
      {open && (
        <div className="mt-3">
          {list.loading && !list.data ? <p className="text-xs text-subtle">{t('content.loading')}</p> : list.error ? <p role="alert" className="text-xs text-error">{list.error}</p> : (
            <ul className="divide-y divide-border/60">
              {(list.data?.items ?? []).map(info => (
                <li key={info.revision} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-medium text-heading">#{info.revision}</span>
                  {info.revision === article.revision && <Badge variant="info">{t('content.revisions.current')}</Badge>}
                  <span className="text-xs text-muted">{info.createdAt ? formatDate(info.createdAt) : ''}{info.createdBy ? ` · ${info.createdBy}` : ''}</span>
                  <span className="ml-auto flex gap-2">
                    <button type="button" className={BUTTON} disabled={busy === info.revision} onClick={() => void view(info.revision)}>{t('content.revisions.view')}</button>
                    {can.publish && info.revision !== article.revision && <button type="button" className={BUTTON} onClick={() => restore(info)}>{t('content.revisions.restore')}</button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data?.total ?? 0} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </div>
      )}
      <Modal open={viewing !== null} onClose={() => setViewing(null)} size="lg" title={viewing ? t('content.revisions.viewTitle', { revision: viewing.revision }) : ''} actions={<button type="button" className={BUTTON} onClick={() => setViewing(null)}>{t('content.close')}</button>}>
        {viewing && (
          <div className="space-y-3">
            <p className="text-sm font-medium text-heading">{String(viewing.snapshot.title ?? '')}</p>
            {viewing.snapshot.excerpt ? <p className="text-sm text-muted">{String(viewing.snapshot.excerpt)}</p> : null}
            <MarkdownPreview text={String(viewing.snapshot.body ?? '')} empty={t('content.article.previewEmpty')} />
          </div>
        )}
      </Modal>
    </section>
  );
}
