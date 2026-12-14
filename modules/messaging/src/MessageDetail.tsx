import { useState } from 'react';
import { Badge, ErrorState, SkeletonPage, errorText, useApi, useAsync, useConfirm, useConsole, useLiveReload } from '@qodalis/console-kit';
import { STATUS_EVENT, cancelMessage, getMessage, retryMessage, type Message } from './api';
import { STATUS_VARIANT, canCancel, canRetry, type Abilities } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import HtmlFrame from './HtmlFrame';
import { BUTTON, CARD, LIVE_DELAY, PRIMARY_BUTTON } from './ui';

/** One message: its fields, the status timeline, the content as sent (HTML in a sandboxed frame), Retry and Cancel. */
export default function MessageDetail({ id, can, onClose }: { id: string; can: Abilities; onClose: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const message = useAsync(() => getMessage(api, id), [api, id]);
  // Retry and Cancel answer with the updated message: shown until a newer load replaces it (no second GET)
  const [updated, setUpdated] = useState<{ base: Message | null; message: Message } | null>(null);
  useLiveReload(STATUS_EVENT, message.refresh, { delay: LIVE_DELAY, filter: e => e.id === id });
  const [view, setView] = useState<'html' | 'text'>('html');
  const [busy, setBusy] = useState(false);

  if (message.loading && !message.data) return <SkeletonPage label={t('messaging.loading')} />;
  const m = updated && updated.base === message.data ? updated.message : message.data;
  if (!m) return <ErrorState title={t('messaging.detail.loadFailed')} error={message.error} onRetry={message.refetch} />;

  const content = m.rendered ?? { subject: m.subject, text: m.text ?? null, html: m.html ?? null };
  const hidden = content.html === undefined && content.text === undefined;
  const hasContent = !!(content.html || content.text);
  const shown = view === 'html' && content.html ? 'html' : content.text ? 'text' : content.html ? 'html' : null;

  const act = async (kind: 'retry' | 'cancel') => {
    setBusy(true);
    try {
      const next = await (kind === 'retry' ? retryMessage(api, m.id) : cancelMessage(api, m.id));
      notify(t(kind === 'retry' ? 'messaging.detail.retried' : 'messaging.detail.cancelled'), 'success');
      if (next && typeof next === 'object' && Array.isArray(next.events)) setUpdated({ base: message.data, message: next });
      else message.refresh();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const fields: [string, React.ReactNode][] = [
    [t('messaging.col.to'), m.to.join(', ')],
    [t('messaging.col.channel'), t(`messaging.channel.${m.channel}` as MessageKey)],
    [t('messaging.col.template'), m.template ? <span className="font-mono">{m.template}{m.language ? ` (${m.language})` : ''}</span> : null],
    [t('messaging.col.provider'), m.provider ? `${m.provider}${m.providerMessageId ? ` · ${m.providerMessageId}` : ''}` : null],
    [t('messaging.detail.category'), `${m.category} · ${m.priority}`],
    [t('messaging.detail.tags'), m.tags?.length ? m.tags.join(', ') : null],
    [t('messaging.col.attempts'), String(m.attempts)],
    [t('messaging.detail.sendAt'), m.sendAt ? formatDate(m.sendAt) : null],
    [t('messaging.detail.nextAttempt'), m.nextAttemptAt ? formatDate(m.nextAttemptAt) : null],
    [t('messaging.col.created'), m.createdAt ? formatDate(m.createdAt) : null],
  ];

  return (
    <div className="space-y-4" data-testid="message-detail">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={onClose}>← {t('messaging.back')}</button>
        <h3 className="text-base font-semibold text-heading min-w-0 truncate">{content.subject || m.template || m.id}</h3>
        <Badge variant={STATUS_VARIANT[m.status] ?? 'neutral'}>{t(`messaging.status.${m.status}` as MessageKey)}</Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          {can.manage && canRetry(m.status) && <button type="button" className={PRIMARY_BUTTON} disabled={busy} onClick={() => void act('retry')}>{t('messaging.detail.retry')}</button>}
          {can.manage && canCancel(m.status) && (
            <button type="button" className={BUTTON} disabled={busy} onClick={() => void confirm({ title: t('messaging.detail.cancelTitle'), message: t('messaging.detail.cancelMessage'), confirmLabel: t('messaging.detail.cancel'), tone: 'danger', onConfirm: () => act('cancel') })}>
              {t('messaging.detail.cancel')}
            </button>
          )}
        </div>
      </div>

      {m.error && <p role="alert" className="text-sm text-error break-words">{m.error}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className={`${CARD} p-4 space-y-3 min-w-0`} aria-label={t('messaging.detail.content')}>
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-medium text-heading">{t('messaging.detail.content')}</h4>
            {content.html && content.text && (
              <div role="group" aria-label={t('messaging.detail.view')} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
                {(['html', 'text'] as const).map(v => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-3 py-1.5 ${view === v ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}>{t(`messaging.view.${v}` as MessageKey)}</button>
                ))}
              </div>
            )}
          </div>
          {hidden || !hasContent ? (
            <p className="text-sm text-subtle">{t('messaging.detail.contentHidden')}</p>
          ) : shown === 'html' ? (
            <HtmlFrame html={content.html!} title={t('messaging.detail.htmlTitle')} />
          ) : (
            <pre className="text-sm text-text whitespace-pre-wrap break-words font-sans">{content.text}</pre>
          )}
          {m.data && Object.keys(m.data).length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs text-muted">{t('messaging.detail.data')}</summary>
              <pre className="mt-2 text-xs text-text bg-control rounded-lg p-3 overflow-x-auto">{JSON.stringify(m.data, null, 2)}</pre>
            </details>
          )}
        </section>

        <div className="space-y-4 min-w-0">
          <section className={`${CARD} p-4`} aria-label={t('messaging.detail.timeline')}>
            <h4 className="text-sm font-medium text-heading mb-3">{t('messaging.detail.timeline')}</h4>
            <ol className="space-y-3 border-l border-border pl-4" data-testid="timeline">
              {m.events.map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[1.4rem] top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STATUS_VARIANT[e.status] ?? 'neutral'}>{t(`messaging.status.${e.status}` as MessageKey)}</Badge>
                    <span className="text-xs text-muted">{formatDate(e.at)}</span>
                  </div>
                  {e.detail && <p className="text-xs text-subtle mt-0.5 break-words">{e.detail}</p>}
                </li>
              ))}
            </ol>
          </section>
          <dl className={`${CARD} p-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm`}>
            {fields.filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-subtle">{k}</dt>
                <dd className="text-text break-all min-w-0">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {dialog}
    </div>
  );
}
