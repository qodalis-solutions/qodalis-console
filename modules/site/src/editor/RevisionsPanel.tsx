import { useState } from 'react';
import { EmptyState, ErrorState, Pagination, SidePanel, SkeletonText, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { getRevision, getRevisions, restoreRevision, type Page, type RevisionInfo, type RevisionSnapshot } from '../api';
import { useI18n } from '../i18n';
import { useErrorText } from '../errors';
import { BUTTON, PRIMARY_BUTTON } from '../ui';
import { countBlocks } from './model';

export interface RevisionsPanelProps {
  pageId: string;
  /** The revision the editor works on top of. */
  currentRevision: number;
  /** The draft has unsaved changes (restoring discards them). */
  dirty: boolean;
  canEdit: boolean;
  onClose: () => void;
  /** Puts the snapshot into the draft (undoable). */
  onLoad: (snapshot: RevisionSnapshot['snapshot']) => void;
  /** The server restored a revision: the page as it is now. */
  onRestored: (page: Page) => void;
}

/** The page's saved revisions: view one, load it into the draft, or restore it on the server. */
export default function RevisionsPanel({ pageId, currentRevision, dirty, canEdit, onClose, onLoad, onRestored }: RevisionsPanelProps) {
  const { t, formatDate } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'rev' });
  const list = useAsync(() => getRevisions(api, pageId, { page: paging.page + 1, size: paging.pageSize }), [api, pageId, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [viewing, setViewing] = useState<RevisionSnapshot | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const view = async (revision: number) => {
    setBusy(revision);
    try {
      setViewing(await getRevision(api, pageId, revision));
    } catch (err) {
      notify(`${t('site.revisions.viewFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  const restore = async (revision: number) => {
    const ok = !dirty || await confirm({ title: t('site.revisions.restoreTitle', { revision }), message: t('site.revisions.restoreDirty'), confirmLabel: t('site.revisions.restore'), tone: 'danger' });
    if (!ok) return;
    setBusy(revision);
    try {
      const page = await restoreRevision(api, pageId, revision);
      notify(t('site.revisions.restored', { revision }), 'success');
      onRestored(page);
    } catch (err) {
      notify(`${t('site.revisions.restoreFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const row = (info: RevisionInfo) => (
    <li key={info.revision} className="flex flex-wrap items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-sm text-heading">
          {t('site.revisions.revision', { revision: info.revision })}
          {info.revision === currentRevision && <span className="ml-2 text-xs text-muted">{t('site.revisions.current')}</span>}
        </div>
        <div className="text-xs text-muted">{formatDate(info.createdAt)}{info.createdBy ? ` · ${info.createdBy}` : ''}</div>
      </div>
      <button type="button" className={BUTTON} disabled={busy !== null} aria-label={t('site.revisions.viewAria', { revision: info.revision })} onClick={() => void view(info.revision)}>{t('site.revisions.view')}</button>
      {canEdit && info.revision !== currentRevision && (
        <button type="button" className={BUTTON} disabled={busy !== null} aria-label={t('site.revisions.restoreAria', { revision: info.revision })} onClick={() => void restore(info.revision)}>{t('site.revisions.restore')}</button>
      )}
    </li>
  );

  return (
    <SidePanel open onClose={onClose} title={t('site.revisions.title')} width="lg">
      {viewing ? (
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-heading">{t('site.revisions.revision', { revision: viewing.revision })}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">{t('site.revisions.saved')}</dt>
            <dd>{formatDate(viewing.createdAt)}</dd>
            <dt className="text-muted">{t('site.pageform.name')}</dt>
            <dd className="break-words">{viewing.snapshot.title}</dd>
            <dt className="text-muted">{t('site.pageform.layout')}</dt>
            <dd>{t(`site.pageform.layout.${viewing.snapshot.layout}`)}</dd>
            <dt className="text-muted">{t('site.revisions.blocks')}</dt>
            <dd>{countBlocks(viewing.snapshot.document)}</dd>
          </dl>
          <p className="text-xs text-subtle">{t('site.revisions.loadHint')}</p>
          <div className="flex flex-wrap gap-2">
            {canEdit && <button type="button" className={PRIMARY_BUTTON} onClick={() => { onLoad(viewing.snapshot); setViewing(null); onClose(); }}>{t('site.revisions.load')}</button>}
            <button type="button" className={BUTTON} onClick={() => setViewing(null)}>{t('site.revisions.backToList')}</button>
          </div>
        </div>
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.refetch} />
      ) : !list.data ? (
        <SkeletonText lines={5} label={t('site.revisions.loading')} />
      ) : list.data.items.length === 0 ? (
        <EmptyState message={t('site.revisions.empty')} detail={t('site.revisions.emptyHint')} />
      ) : (
        <>
          <ul aria-label={t('site.revisions.title')} className="divide-y divide-border">{list.data.items.map(row)}</ul>
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {dialog}
    </SidePanel>
  );
}
