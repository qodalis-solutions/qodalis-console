import { useState } from 'react';
import { EmptyState, ErrorState, FormField, SubmitButton, maxLength, required, useApi, useAsync, useConfirm, useConsole, useForm, useServerEvents } from '@qodalis/console-kit';
import { addComment, deleteComment, editComment, errorMessage, listComments } from './api';
import { useI18n } from './i18n';
import { MarkdownEditor, MarkdownView } from './markdown';
import { Avatar, PersonName } from './parts';
import { BUTTON } from './ui';
import type { Comment, Task } from './types';

const SIZE = 50;

/** The comments of a task: the list, a composer with `@` mentions, edit (your own) and delete (your own; any as a project admin). */
export default function Comments({ task, canWrite, canManage, onActivity }: { task: Task; canWrite: boolean; canManage: boolean; onActivity: () => void }) {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const { notify, user } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [pages, setPages] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const list = useAsync(async () => {
    const items: Comment[] = [];
    let total = 0;
    for (let page = 1; page <= pages; page++) {
      const answer = await listComments(api, task.ref, { page, size: SIZE });
      items.push(...answer.items);
      total = answer.total;
      if (items.length >= total) break;
    }
    return { items, total };
  }, [api, task.ref, pages]);
  const items = list.data?.items ?? null;
  const total = list.data?.total ?? 0;
  useServerEvents('task:commented', () => { if (editing === null) void list.refresh(); }, 500);

  const form = useForm({ initial: { body: '' }, rules: { body: [required(), maxLength(50_000)] } });
  const post = form.handleSubmit(async v => {
    try {
      await addComment(api, task.ref, v.body);
      form.reset();
      await list.refresh();
      onActivity();
    } catch (e) {
      notify(errorMessage(e), 'error');
    }
  });

  const remove = (comment: Comment) =>
    void confirm({
      title: t('tasks.comment.deleteTitle'),
      message: t('tasks.comment.deleteMessage'),
      confirmLabel: t('tasks.delete.confirm'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteComment(api, task.ref, comment.id);
          await list.refresh();
          onActivity();
        } catch (e) {
          notify(errorMessage(e), 'error');
        }
      },
    });

  if (list.error && !items) return <ErrorState title={t('tasks.comment.loadFailed')} error={list.error} onRetry={list.refetch} />;
  if (!items) return <p className="text-sm text-subtle">{t('tasks.loading')}</p>;

  return (
    <div className="space-y-4">
      {dialog}
      {items.length === 0 && <EmptyState message={t('tasks.comment.empty')} detail={canWrite ? t('tasks.comment.emptyHint') : undefined} />}
      <ul className="space-y-4">
        {items.filter(c => !c.deletedAt).map(c => (
          <li key={c.id} className="flex gap-3">
            <Avatar person={c.author} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
                <PersonName person={c.author} className="font-medium text-heading" />
                <time dateTime={c.createdAt} title={formatDate(c.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}>{formatRelative(c.createdAt)}</time>
                {c.editedAt && <span>({t('tasks.comment.edited')})</span>}
              </div>
              {editing === c.id ? (
                <CommentEditor
                  project={task.projectKey}
                  initial={c.body}
                  onCancel={() => setEditing(null)}
                  onSave={async body => {
                    try {
                      await editComment(api, task.ref, c.id, body);
                      setEditing(null);
                      await list.refresh();
                      onActivity();
                    } catch (e) {
                      notify(errorMessage(e), 'error');
                    }
                  }}
                />
              ) : (
                <>
                  <div className="mt-1"><MarkdownView text={c.body} /></div>
                  {canWrite && (c.author.id === user?.id || canManage) && (
                    <div className="mt-1 flex gap-2 text-xs">
                      {c.author.id === user?.id && <button type="button" className="text-muted underline hover:text-text" onClick={() => setEditing(c.id)}>{t('tasks.edit')}</button>}
                      <button type="button" className="text-muted underline hover:text-error" onClick={() => remove(c)}>{t('tasks.delete.button')}</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {items.length < total && <button type="button" className={BUTTON} onClick={() => setPages(p => p + 1)}>{t('tasks.loadMore')}</button>}
      {canWrite && (
        <form id={form.formId} noValidate onSubmit={post} className="space-y-2 border-t border-border pt-4">
          <FormField form={form} name="body" label={t('tasks.comment.add')}>
            {p => <MarkdownEditor id={p.id} value={String(p.value)} onChange={p.onChange} label={t('tasks.comment.add')} project={task.projectKey} rows={3} placeholder={t('tasks.comment.placeholder')} onSubmit={() => void post()} invalid={p['aria-invalid']} describedBy={p['aria-describedby']} />}
          </FormField>
          <SubmitButton form={form} requireDirty labels={{ body: t('tasks.comment.add') }}>{t('tasks.comment.post')}</SubmitButton>
        </form>
      )}
    </div>
  );
}

function CommentEditor({ initial, project, onSave, onCancel }: { initial: string; project: string; onSave: (body: string) => Promise<void>; onCancel: () => void }) {
  const { t } = useI18n();
  const form = useForm({ initial: { body: initial }, rules: { body: [required(), maxLength(50_000)] } });
  return (
    <form id={form.formId} noValidate onSubmit={form.handleSubmit(v => onSave(v.body))} className="mt-1 space-y-2">
      <FormField form={form} name="body" label={t('tasks.comment.add')}>
        {p => <MarkdownEditor id={p.id} value={String(p.value)} onChange={p.onChange} label={t('tasks.comment.add')} project={project} rows={3} autoFocus invalid={p['aria-invalid']} describedBy={p['aria-describedby']} />}
      </FormField>
      <div className="flex gap-2">
        <SubmitButton form={form} requireDirty labels={{ body: t('tasks.comment.add') }}>{t('tasks.save')}</SubmitButton>
        <button type="button" className={BUTTON} onClick={onCancel}>{t('tasks.cancel')}</button>
      </div>
    </form>
  );
}
