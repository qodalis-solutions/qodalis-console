import { useCallback, useMemo, useState } from 'react';
import { Badge, ErrorState, Modal, Pagination, SkeletonPage, errorText, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import {
  createArticle, deleteArticle, getAllCategories, getArticle, getRevision, getRevisions, restoreRevision, updateArticle,
  type Article, type RevisionInfo, type RevisionSnapshot,
} from './api';
import { useApi } from '@qodalis/console-kit';
import {
  categoryTree, conflictKind, errorField, formFromArticle, inputFromForm, isDirty, newForm, settableStatuses, slugify, statusTone, toggleId, validateForm,
  type Abilities, type ArticleForm, type TermRow,
} from './contentView';
import { useI18n, type MessageKey } from './i18n';
import MarkdownPreview from './MarkdownPreview';
import { BUTTON, CARD, Check, Field, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';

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

/** The fields the editor shows an error under; a 400 about any other is shown in the banner. */
const INLINE_FIELDS = ['title', 'kind', 'slug', 'excerpt', 'body', 'sourceUrl', 'status', 'publishAt', 'commentsMode', 'language', 'authors', 'coverUrl', 'categories', 'tags', 'terms', 'metaTitle', 'metaDescription', 'canonicalUrl', 'ogImageUrl'];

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
  const [form, setForm] = useState<ArticleForm>(initial);
  const [revision, setRevision] = useState<number | undefined>(article?.revision);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<{ message: string; field: string | null } | null>(null);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [mode, setMode] = useState<Mode>('write');
  const problems = validateForm(form);
  // A server field such as `terms.countries` or `categories[0]` belongs to the input named before the dot or bracket
  const serverField = serverError?.field ? serverError.field.split(/[.[]/)[0] : null;
  const dirty = isDirty(form, initial);
  const readOnly = !can.write;
  const set = <K extends keyof ArticleForm>(key: K, value: ArticleForm[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const tree = useMemo(() => categoryTree(categories), [categories]);
  const link = form.kind === 'link';
  const statuses = settableStatuses(can, article?.status);

  const problemText = (field: string): string | null => {
    if (showErrors && field in problems) return t(`content.article.problem.${field}` as MessageKey);
    return serverField === field ? serverError!.message : null;
  };

  const save = async () => {
    setShowErrors(true);
    if (Object.keys(problems).length > 0) return;
    setSaving(true);
    setServerError(null);
    try {
      if (article) {
        const saved = await updateArticle(api, article.id, inputFromForm(form, revision));
        notify(t('content.article.saved'), 'success');
        onSaved(saved);
      } else {
        const created = await createArticle(api, inputFromForm(form));
        notify(t('content.article.created'), 'success');
        onOpen(created.id);
      }
      setConflict(null);
    } catch (err) {
      const kind = conflictKind(err);
      if (kind === 'stale') setConflict({ kind: 'stale' });
      else setServerError({ message: kind === 'slug' ? t('content.article.slugTaken') : errorText(err), field: errorField(err) ?? (kind === 'slug' ? 'slug' : null) });
    } finally {
      setSaving(false);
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

  return (
    <div className="space-y-4" data-testid="article-editor">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={back}>← {t('content.back')}</button>
        <h3 className="text-base font-semibold text-heading min-w-0 truncate">{article ? article.title : t('content.article.new')}</h3>
        {article && <Badge variant={statusTone(article)}>{t(`content.status.${article.status}` as MessageKey)}</Badge>}
        {article && <span className="text-xs text-subtle">{t('content.article.revisionNo', { revision: article.revision })}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {article && can.admin && <button type="button" className={`${BUTTON} text-error`} onClick={remove}>{t('content.delete')}</button>}
          {!readOnly && (
            <button type="button" className={PRIMARY_BUTTON} disabled={saving} onClick={() => void save()}>{saving ? t('content.saving') : t('content.save')}</button>
          )}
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
      {serverError && !(serverField && INLINE_FIELDS.includes(serverField)) && <p role="alert" className="text-sm text-error break-words">{serverError.message}</p>}

      <fieldset disabled={readOnly} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] min-w-0 border-0 p-0 m-0">
        <div className="space-y-3 min-w-0">
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <Field label={t('content.article.title')} error={problemText('title')}>
              <input value={form.title} onChange={e => set('title', e.target.value)} className={INPUT} autoComplete="off" />
            </Field>
            <Field label={t('content.article.kind')} error={problemText('kind')}>
              <select value={form.kind} onChange={e => set('kind', e.target.value as ArticleForm['kind'])} className={INPUT} disabled={!!article}>
                <option value="article">{t('content.kind.article')}</option>
                <option value="link">{t('content.kind.link')}</option>
              </select>
            </Field>
          </div>
          <Field label={t('content.article.slug')} hint={form.slug ? undefined : t('content.article.slugHint', { slug: slugify(form.title) || '…' })} error={problemText('slug')}>
            <input value={form.slug} onChange={e => set('slug', e.target.value)} className={INPUT} autoComplete="off" placeholder={slugify(form.title)} />
          </Field>
          {article && article.oldSlugs.length > 0 && <p className="text-xs text-subtle">{t('content.article.oldSlugs', { slugs: article.oldSlugs.join(', ') })}</p>}
          <Field label={t('content.article.excerpt')} error={problemText('excerpt')}>
            <textarea value={form.excerpt} onChange={e => set('excerpt', e.target.value)} rows={3} className={INPUT} />
          </Field>
          {link ? (
            <Field label={t('content.article.sourceUrl')} error={problemText('sourceUrl')} hint={t('content.article.sourceUrlHint')}>
              <input value={form.sourceUrl} onChange={e => set('sourceUrl', e.target.value)} className={INPUT} placeholder="https://" inputMode="url" />
            </Field>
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
              {problemText('body') && <p role="alert" className="text-xs text-error">{problemText('body')}</p>}
              <div className={mode === 'split' ? 'grid gap-3 lg:grid-cols-2' : ''}>
                {mode !== 'preview' && (
                  <textarea
                    aria-label={t('content.article.body')}
                    value={form.body}
                    onChange={e => set('body', e.target.value)}
                    rows={18}
                    spellCheck
                    className={`${TEXTAREA} min-h-[16rem] resize-y`}
                  />
                )}
                {mode !== 'write' && (
                  <div className={`${CARD} p-4 min-h-[16rem] min-w-0 overflow-auto max-h-[60vh]`}>
                    <MarkdownPreview text={form.body} empty={t('content.article.previewEmpty')} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-4 min-w-0">
          <Panel title={t('content.article.publishing')}>
            <Field label={t('content.article.status')} error={problemText('status')}>
              <select value={form.status} onChange={e => set('status', e.target.value as ArticleForm['status'])} className={INPUT}>
                {statuses.map(s => <option key={s} value={s}>{t(`content.status.${s}` as MessageKey)}</option>)}
              </select>
            </Field>
            {form.status === 'scheduled' && (
              <Field label={t('content.article.publishAt')} error={problemText('publishAt')}>
                <input type="datetime-local" value={form.publishAt} onChange={e => set('publishAt', e.target.value)} className={INPUT} />
              </Field>
            )}
            {article?.publishedAt && <p className="text-xs text-subtle">{t('content.article.publishedAt', { date: formatDate(article.publishedAt) })}</p>}
            <Field label={t('content.article.commentsMode')} error={problemText('commentsMode')}>
              <select value={form.commentsMode} onChange={e => set('commentsMode', e.target.value as ArticleForm['commentsMode'])} className={INPUT}>
                {form.commentsMode === '' && <option value="">{t('content.commentsMode.default')}</option>}
                <option value="open">{t('content.commentsMode.open')}</option>
                <option value="closed">{t('content.commentsMode.closed')}</option>
                <option value="hidden">{t('content.commentsMode.hidden')}</option>
              </select>
            </Field>
            <Field label={t('content.article.language')} hint={t('content.article.languageHint')} error={problemText('language')}>
              <input value={form.language} onChange={e => set('language', e.target.value)} className={INPUT} placeholder="en" autoComplete="off" />
            </Field>
            <Field label={t('content.article.authors')} hint={t('content.article.listHint')} error={problemText('authors')}>
              <input value={form.authors} onChange={e => set('authors', e.target.value)} className={INPUT} autoComplete="off" />
            </Field>
            <Field label={t('content.article.coverUrl')} error={problemText('coverUrl')}>
              <input value={form.coverUrl} onChange={e => set('coverUrl', e.target.value)} className={INPUT} placeholder="https://" inputMode="url" />
            </Field>
          </Panel>

          <Panel title={t('content.article.categories')}>
            {problemText('categories') && <p role="alert" className="text-xs text-error">{problemText('categories')}</p>}
            {tree.length === 0 ? (
              <p className="text-xs text-subtle">{t('content.article.noCategories')}</p>
            ) : (
              <ul className="space-y-0.5" aria-label={t('content.article.categories')}>
                {tree.map(({ category, depth }) => (
                  <li key={category.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
                    <Check label={category.name} checked={form.categories.includes(category.id)} onChange={on => set('categories', toggleId(form.categories, category.id, on))} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={t('content.article.tagsAndTerms')}>
            <Field label={t('content.article.tags')} hint={t('content.article.tagsHint')} error={problemText('tags')}>
              <input value={form.tags} onChange={e => set('tags', e.target.value)} className={INPUT} autoComplete="off" />
            </Field>
            <TermsEditor rows={form.terms} onChange={rows => set('terms', rows)} t={t} />
            {problemText('terms') && <p role="alert" className="text-xs text-error">{problemText('terms')}</p>}
          </Panel>

          <details className={`${CARD} p-3`}>
            <summary className="cursor-pointer text-sm font-medium text-heading">{t('content.article.seo')}</summary>
            <div className="mt-3 space-y-3">
              <Field label={t('content.article.metaTitle')} error={problemText('metaTitle')}><input value={form.metaTitle} onChange={e => set('metaTitle', e.target.value)} className={INPUT} /></Field>
              <Field label={t('content.article.metaDescription')} error={problemText('metaDescription')}><textarea value={form.metaDescription} onChange={e => set('metaDescription', e.target.value)} rows={2} className={INPUT} /></Field>
              <Field label={t('content.article.canonicalUrl')} error={problemText('canonicalUrl')}><input value={form.canonicalUrl} onChange={e => set('canonicalUrl', e.target.value)} className={INPUT} placeholder="https://" inputMode="url" /></Field>
              <Field label={t('content.article.ogImageUrl')} error={problemText('ogImageUrl')}><input value={form.ogImageUrl} onChange={e => set('ogImageUrl', e.target.value)} className={INPUT} placeholder="https://" inputMode="url" /></Field>
            </div>
          </details>
        </aside>
      </fieldset>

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
function TermsEditor({ rows, onChange, t }: { rows: TermRow[]; onChange: (rows: TermRow[]) => void; t: BodyProps['t'] }) {
  const update = (index: number, patch: Partial<TermRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className="space-y-2">
      <span className="block text-xs text-muted">{t('content.article.terms')}</span>
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[1fr_1.4fr_auto] gap-2 items-center">
          <input aria-label={t('content.article.termKey')} placeholder={t('content.article.termKey')} value={row.key} onChange={e => update(index, { key: e.target.value })} className={INPUT} autoComplete="off" />
          <input aria-label={t('content.article.termValues')} placeholder={t('content.article.termValues')} value={row.values} onChange={e => update(index, { values: e.target.value })} className={INPUT} autoComplete="off" />
          <button type="button" aria-label={t('content.article.termRemove')} className={BUTTON} onClick={() => onChange(rows.filter((_, i) => i !== index))}>✕</button>
        </div>
      ))}
      <button type="button" className={BUTTON} onClick={() => onChange([...rows, { key: '', values: '' }])}>{t('content.article.termAdd')}</button>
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
