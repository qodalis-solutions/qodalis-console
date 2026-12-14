import { useState } from 'react';
import { EmptyState, ErrorState, Pagination, SkeletonTable, errorText, useApi, useAsync, useClampPage, useConfirm, useConsole, useLiveReload, useQueryPaging } from '@qodalis/console-kit';
import { STATUS_EVENT, clearCapture, getCapture, type CaptureItem } from './api';
import { useI18n, type MessageKey } from './i18n';
import HtmlFrame from './HtmlFrame';
import { BUTTON, CARD, LIVE_DELAY } from './ui';
import type { Abilities } from './messagingView';

/**
 * The capture inbox: what the `capture` provider kept (for development and tests). An email's HTML is shown in a
 * sandboxed frame with scripts and remote content blocked.
 */
export default function CaptureTab({ can }: { can: Abilities }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getCapture(api, { page: paging.page + 1, size: paging.pageSize }), [api, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  useLiveReload(STATUS_EVENT, list.refresh, { delay: LIVE_DELAY });
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<'html' | 'text'>('html');

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={2} label={t('messaging.loading')} />;
  if (!list.data) return <ErrorState title={t('messaging.capture.loadFailed')} error={list.error} onRetry={list.refetch} />;
  const items = list.data.items;
  const current: CaptureItem | undefined = items.find(i => i.id === picked);
  const shown = current ? (view === 'html' && current.html ? 'html' : current.text ? 'text' : current.html ? 'html' : null) : null;

  const clear = () =>
    void confirm({
      title: t('messaging.capture.clearTitle'),
      message: t('messaging.capture.clearMessage'),
      confirmLabel: t('messaging.capture.clear'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await clearCapture(api);
          setPicked(null);
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-subtle">{t('messaging.capture.hint')}</p>
        {can.manage && items.length > 0 && <button type="button" className={`${BUTTON} ml-auto`} onClick={clear}>{t('messaging.capture.clear')}</button>}
      </div>
      {items.length === 0 && list.data.total === 0 ? (
        <EmptyState message={t('messaging.capture.empty')} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <div className={`min-w-0 ${current ? 'hidden lg:block' : ''}`}>
          <ul className={`${CARD} divide-y divide-border/60 max-h-[70vh] overflow-y-auto`} aria-label={t('messaging.capture.title')}>
            {items.map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => setPicked(item.id)} aria-current={item.id === picked} className={`w-full text-left px-3 py-2 hover:bg-control-hover ${item.id === picked ? 'bg-control' : ''}`}>
                  <div className="text-sm font-medium text-heading truncate">{item.subject || item.text?.slice(0, 60) || t('messaging.capture.noSubject')}</div>
                  <div className="text-xs text-subtle truncate">{item.to.join(', ')} · {t(`messaging.channel.${item.channel}` as MessageKey)}</div>
                  <div className="text-xs text-muted">{item.createdAt ? formatDate(item.createdAt) : ''}</div>
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </div>
          {current ? (
            <section className={`${CARD} p-4 space-y-3 min-w-0`} data-testid="capture-view">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={`${BUTTON} lg:hidden`} onClick={() => setPicked(null)}>← {t('messaging.back')}</button>
                <h4 className="text-sm font-medium text-heading min-w-0 truncate">{current.subject || t('messaging.capture.noSubject')}</h4>
                {current.html && current.text && (
                  <div role="group" aria-label={t('messaging.detail.view')} className="ml-auto inline-flex rounded-lg border border-border overflow-hidden text-xs">
                    {(['html', 'text'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-3 py-1.5 ${view === v ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}>{t(`messaging.view.${v}` as MessageKey)}</button>)}
                  </div>
                )}
              </div>
              <p className="text-xs text-subtle break-all">{t('messaging.col.to')}: {current.to.join(', ')}</p>
              {shown === 'html' ? <HtmlFrame html={current.html!} title={t('messaging.detail.htmlTitle')} /> : shown === 'text' ? <pre className="text-sm text-text whitespace-pre-wrap break-words font-sans">{current.text}</pre> : <p className="text-sm text-subtle">{t('messaging.detail.contentHidden')}</p>}
            </section>
          ) : (
            <p className="hidden lg:block text-sm text-subtle self-center">{t('messaging.capture.pick')}</p>
          )}
        </div>
      )}
      {dialog}
    </div>
  );
}
