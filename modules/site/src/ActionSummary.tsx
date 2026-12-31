import { useState } from 'react';
import { useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getAction, testAction, type SiteAction } from './actionsApi';
import { refusedKey } from './actionsView';
import { useErrorText } from './errors';
import { flowEditorLink, goTo, runState } from './flowsView';
import { useI18n } from './i18n';
import { RelTime } from './layout';
import MaskedMark from './MaskedMark';
import { BUTTON } from './ui';
import { Badge } from '@qodalis/console-kit';

/**
 * What a button with an action does, in the inspector: the action's name, what it starts, the last press and, when the last run failed, why (with a link to the run); "Try it" runs it as a test;
 * "Change what happens" opens the choice again.
 */
export default function ActionSummary({ siteId, actionId, editable, onEdit, onChange, children }: { siteId: string; actionId: string; editable: boolean; onEdit?: (action: SiteAction) => void; onChange: () => void; /** Extra controls under the summary, given the action (the values a data list row sends). */ children?: (action: SiteAction) => React.ReactNode }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const action = useAsync(() => getAction(api, siteId, actionId), [api, siteId, actionId]);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ status: string; error?: string | null; runId: string } | null>(null);
  const a = action.data;
  const run = a?.stats?.lastRun ?? a?.lastRun ?? null;
  const pressed = a?.stats?.lastPressedAt ?? a?.stats?.lastAt ?? null;
  const refusedCount = a?.stats?.refused ?? 0;
  const refusedWhy = refusedCount > 0 ? refusedKey(a?.stats?.lastRefused?.reason ?? a?.stats?.lastRefusedReason) : null;

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await testAction(api, siteId, actionId));
      void action.refresh();
    } catch (err) {
      notify(`${t('site.actions.testFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setTesting(false);
    }
  };

  if (action.loading && !a) return <div role="status" aria-label={t('site.actions.loading')} className="h-14 animate-pulse rounded-lg bg-control" />;
  if (!a) return <p role="alert" className="text-xs text-error">{t('site.actions.actionGone')}</p>;
  const state = run ? runState(run.status) : null;
  const flowId = a.flow?.id ?? a.flowId;
  // Without flows:read the server gives a sentence instead of the values: shown as it is; no Try it, no editor
  const masked = !!a.recipe?.masked;
  return (
    <div data-testid="action-summary" className="space-y-2 rounded-lg border border-border p-2.5 text-xs">
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-heading"><span aria-hidden>⚡</span>{a.name}{!a.enabled && <Badge variant="neutral">{t('site.actions.off')}</Badge>}</p>
      {masked && <p data-testid="action-masked" className="flex items-center gap-1.5 text-muted">{a.flow?.title ?? a.flow?.name}<MaskedMark /></p>}
      <p className="text-muted">{pressed ? <>{t('site.actions.lastPressed')} <RelTime iso={pressed} /></> : t('site.actions.neverPressed')}</p>
      {refusedCount > 0 && <p data-testid="action-refused" className="text-warning">{t('site.actions.refusedCount', { count: refusedCount })}{refusedWhy && <> · {t(refusedWhy)}</>}</p>}
      {state && run && (
        <p className="flex flex-wrap items-center gap-2 text-muted">
          <Badge variant={state.tone} dot>{t(state.key)}</Badge>
          {run.status === 'failed' && run.error && <span className="text-error" data-testid="action-failure">{run.error}</span>}
          {flowId && <button type="button" className="text-primary underline" onClick={() => goTo(flowEditorLink(window.location.pathname, flowId).replace(/\/edit$/, `/runs/${encodeURIComponent(run.id)}`))}>{t('site.actions.seeRun')}</button>}
        </p>
      )}
      {result && <p role="status" data-testid="action-test-result" className={result.status === 'failed' ? 'text-error' : 'text-success'}>{result.status === 'failed' ? t('site.actions.testFailedRun', { reason: result.error ?? '' }) : t('site.actions.testOk')}</p>}
      {children?.(a)}
      <div className="flex flex-wrap gap-2">
        {editable && !masked && <button type="button" className={BUTTON} disabled={testing || !a.enabled} title={a.enabled ? t('site.actions.tryHint') : t('site.actions.tryOff')} onClick={() => void test()}>{testing ? t('site.actions.trying') : t('site.actions.try')}</button>}
        {editable && !masked && onEdit && a.recipe && <button type="button" className={BUTTON} onClick={() => onEdit(a)}>{t('site.actions.editShort')}</button>}
        {editable && !masked && !a.recipe && flowId && <button type="button" className={BUTTON} onClick={() => goTo(flowEditorLink(window.location.pathname, flowId))}>{t('site.actions.openFlow')}</button>}
        {editable && <button type="button" className={BUTTON} onClick={onChange}>{t('site.actions.change')}</button>}
      </div>
    </div>
  );
}
