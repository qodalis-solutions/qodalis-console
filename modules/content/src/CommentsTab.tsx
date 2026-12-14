import { useState } from 'react';
import { Badge, EmptyState, ErrorState, Pagination, Select, SkeletonTable, errorText, useApi, useAsync, useConfirm, useConsole, useClampPage, useQueryPaging } from '@qodalis/console-kit';
import { COMMENT_STATUSES, bulkComments, getComments, type AdminComment, type BulkCommentAction, type CommentStatus } from './api';
import { type Abilities } from './contentView';
import { useI18n, type MessageKey } from './i18n';
import { BUTTON, CARD, SelectCheckbox, Toolbar } from './ui';
import { ExtensionLink } from '@qodalis/console-kit';
import type { Go } from './ArticlesTab';

const STATUS_VARIANT: Record<CommentStatus, 'success' | 'warning' | 'error' | 'neutral'> = { pending: 'warning', approved: 'success', spam: 'error', deleted: 'neutral' };

/**
 * The moderation queue (`comments:moderate`): pending comments first (`?status=`, `all` shows every status), reported
 * ones above the rest, bulk and per-comment approve, spam, delete and back to pending, a link to the article, and
 * `?for=<articleId>` for one article's comments.
 */
export default function CommentsTab({ params, go, onChanged }: { params: URLSearchParams; go: Go; can: Abilities; onChanged?: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const status = params.get('status') || 'pending';
  const forArticle = params.get('for') || '';
  const paging = useQueryPaging();
  const list = useAsync(
    () => getComments(api, { status: status === 'all' ? undefined : status, articleId: forArticle || undefined, sort: 'reported', page: paging.page + 1, size: paging.pageSize }),
    [api, status, forArticle, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // The server orders the queue: reported comments first, then the oldest

  const pickKey = `${status}\n${forArticle}\n${paging.page}`;
  const [pickedFor, setPickedFor] = useState(pickKey);
  if (pickedFor !== pickKey) {
    setPickedFor(pickKey);
    setPicked(new Set());
  }

  const apply = async (ids: string[], action: BulkCommentAction) => {
    setBusy(true);
    try {
      const { updated } = await bulkComments(api, ids, action);
      notify(t('content.bulk.done', { count: updated }), 'success');
      setPicked(new Set());
      list.refresh();
      onChanged?.();
    } catch (err) {
      notify(errorText(err), 'error');
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const act = (ids: string[], action: BulkCommentAction) => {
    if (action !== 'delete') return void apply(ids, action).catch(() => {});
    void confirm({
      title: t('content.comments.deleteTitle', { count: ids.length }),
      message: t('content.comments.deleteMessage'),
      confirmLabel: t('content.comments.delete'),
      tone: 'danger',
      onConfirm: () => apply(ids, action),
    });
  };

  const actions: BulkCommentAction[] = ['approve', 'spam', 'delete', 'pending'];
  const rows = list.data?.items ?? [];
  const allPicked = rows.length > 0 && rows.every(r => picked.has(r.id));

  return (
    <div className="space-y-3">
      <Toolbar>
        <Select<string>
          label={t('content.comments.statusFilter')}
          value={status}
          onChange={v => go({ status: v === 'pending' ? undefined : v })}
          options={[...COMMENT_STATUSES, 'all'].map(s => ({ value: s, label: t(`content.comments.status.${s}` as MessageKey) }))}
        />
        {forArticle && <button type="button" className={BUTTON} onClick={() => go({ for: undefined })}>{t('content.comments.allArticles')} ✕</button>}
        {rows.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-muted">
            <SelectCheckbox label={t('content.bulk.selectAll')} checked={allPicked} indeterminate={picked.size > 0} onChange={on => setPicked(on ? new Set(rows.map(r => r.id)) : new Set())} />
            {t('content.bulk.selectAll')}
          </label>
        )}
      </Toolbar>

      {picked.size > 0 && (
        <div role="toolbar" aria-label={t('content.bulk.label')} className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-control border border-border">
          <span className="text-xs text-heading font-medium">{t('content.bulk.selected', { count: picked.size })}</span>
          {actions.map(a => <button key={a} type="button" className={BUTTON} disabled={busy} onClick={() => act([...picked], a)}>{t(`content.comments.${a}` as MessageKey)}</button>)}
          <button type="button" className={`${BUTTON} ml-auto`} onClick={() => setPicked(new Set())}>{t('content.bulk.clear')}</button>
        </div>
      )}

      {list.loading && !list.data ? (
        <SkeletonTable rows={4} columns={3} label={t('content.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('content.comments.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : rows.length === 0 ? (
        <EmptyState message={status === 'pending' ? t('content.comments.queueEmpty') : t('content.comments.empty')} />
      ) : (
        <>
          <ul className="space-y-2">
            {rows.map(c => (
              <CommentRow key={c.id} comment={c} checked={picked.has(c.id)} onCheck={on => setPicked(prev => {
                const next = new Set(prev);
                if (on) next.add(c.id);
                else next.delete(c.id);
                return next;
              })} busy={busy} onAct={action => act([c.id], action)} t={t} formatDate={formatDate} />
            ))}
          </ul>
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {dialog}
    </div>
  );
}

function CommentRow({ comment: c, checked, onCheck, busy, onAct, t, formatDate }: {
  comment: AdminComment; checked: boolean; onCheck: (on: boolean) => void; busy: boolean; onAct: (a: BulkCommentAction) => void;
  t: ReturnType<typeof useI18n>['t']; formatDate: ReturnType<typeof useI18n>['formatDate'];
}) {
  const next: BulkCommentAction[] = (['approve', 'spam', 'delete', 'pending'] as BulkCommentAction[]).filter(a => (a === 'approve' ? c.status !== 'approved' : a === 'spam' ? c.status !== 'spam' : a === 'pending' ? c.status !== 'pending' : c.status !== 'deleted'));
  return (
    <li className={`${CARD} p-3 space-y-2 ${c.reportCount > 0 ? 'border-warning/40' : ''}`} data-testid="comment">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <SelectCheckbox label={t('content.comments.select', { author: c.authorName })} checked={checked} onChange={onCheck} />
        <span className="text-sm font-medium text-heading">{c.authorName}</span>
        {c.authorEmail && <span className="text-xs text-subtle break-all">{c.authorEmail}</span>}
        {!c.authorUserId && <Badge variant="neutral">{t('content.comments.guest')}</Badge>}
        <Badge variant={STATUS_VARIANT[c.status] ?? 'neutral'}>{t(`content.comments.status.${c.status}` as MessageKey)}</Badge>
        {c.parentId && <Badge variant="info">{t('content.comments.reply')}</Badge>}
        {c.reportCount > 0 && <Badge variant="warning">{t('content.comments.reports', { count: c.reportCount })}</Badge>}
        <span className="text-xs text-muted ml-auto">{c.createdAt ? formatDate(c.createdAt) : ''}</span>
      </div>
      <p className="text-sm text-text whitespace-pre-wrap break-words">{c.body}</p>
      {c.reports.length > 0 && (
        <ul className="text-xs text-muted list-disc pl-5">
          {c.reports.map((r, i) => <li key={i}>{r.reason}{r.createdAt ? ` · ${formatDate(r.createdAt)}` : ''}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <ExtensionLink to={`/?article=${encodeURIComponent(c.articleId)}`} className="text-xs text-accent hover:underline">
          {t('content.comments.onArticle', { title: c.articleTitle || c.articleId })}
        </ExtensionLink>
        <span className="ml-auto flex flex-wrap gap-2">
          {next.map(a => <button key={a} type="button" className={BUTTON} disabled={busy} onClick={() => onAct(a)}>{t(`content.comments.${a}` as MessageKey)}</button>)}
        </span>
      </div>
    </li>
  );
}
