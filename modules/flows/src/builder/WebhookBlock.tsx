import { useState } from 'react';
import { useApi, useConfirm, useConsole } from '@qodalis/console-kit';
import { errorMessage, getWebhook, rotateWebhook } from '../api';
import { useI18n } from '../i18n';
import { BUTTON, INPUT } from '../ui';

/**
 * The webhook trigger's address (spec 7d): the full address with its token, shown on request (the token is the only
 * credential), copied with one click, and replaced by a new one. Needs the flow saved (`flowId`) and `flows:edit`.
 */
export default function WebhookBlock({ flowId, saved, readOnly }: { flowId: string; saved: boolean; readOnly: boolean }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify, hasPermission } = useConsole();
  // The address needs flows:edit on the server, so a viewer is not offered it
  const canShow = hasPermission('flows:edit');
  const { confirm, dialog } = useConfirm();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<{ url?: string } | null | undefined>, done?: string) => {
    setBusy(true);
    try {
      const answer = await work();
      if (!answer?.url) throw new Error(t('flows.builder.webhook.loadFailed'));
      setUrl(answer.url);
      if (done) notify(done, 'success');
    } catch (err) {
      notify(errorMessage(err) || t('flows.builder.webhook.loadFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url ?? '');
      notify(t('flows.builder.webhook.copied'), 'success');
    } catch {
      notify(t('flows.builder.webhook.copyFailed'), 'error');
    }
  };
  const rotate = async () => {
    const ok = await confirm({ title: t('flows.builder.webhook.rotate.title'), message: t('flows.builder.webhook.rotate.message'), confirmLabel: t('flows.builder.webhook.rotate'), cancelLabel: t('flows.builder.webhook.rotate.keep'), tone: 'danger' });
    if (ok) await run(() => rotateWebhook(api, flowId), t('flows.builder.webhook.rotate.done'));
  };

  return (
    <div className="space-y-2" role="group" aria-label={t('flows.builder.webhook.title')}>
      <div className="text-xs font-medium text-heading">{t('flows.builder.webhook.title')}</div>
      <p className="text-xs text-subtle">{saved ? t('flows.builder.webhook.hint') : t('flows.builder.webhook.saveFirst')}</p>
      {saved && canShow && url === null && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(() => getWebhook(api, flowId))}>{t('flows.builder.webhook.show')}</button>}
      {url !== null && (
        <>
          <div className="flex items-center gap-2">
            <input type="text" readOnly aria-label={t('flows.builder.webhook.url')} value={url} className={`${INPUT} font-mono`} onFocus={e => e.currentTarget.select()} />
            <button type="button" className={BUTTON} onClick={() => void copy()}>{t('flows.builder.webhook.copy')}</button>
          </div>
          {!readOnly && <button type="button" className={`${BUTTON} text-error`} disabled={busy} onClick={() => void rotate()}>{t('flows.builder.webhook.rotate')}</button>}
        </>
      )}
      {dialog}
    </div>
  );
}
