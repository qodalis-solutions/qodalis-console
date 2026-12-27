import { Badge, Spinner, shortcutLabel } from '@qodalis/console-kit';
import type { DataExplorerRefusalCode } from '../api';
import { useI18n } from '../i18n';
import { useElapsedText } from '../run/useElapsedText';
import type { RunState } from '../run/useRun';
import { isLegacyCode, isNewCode } from './refusals';

/** The query as the server ran it, when it differs from the one sent, with the way to edit it. */
export function ExecutedQuery({ query, onUse }: { query: string; onUse: (query: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-start gap-x-2 gap-y-1 px-3 py-2 rounded-lg bg-control border border-border text-xs" title={t('dataExplorer.ranAsHint')}>
      <span className="text-subtle shrink-0">{t('dataExplorer.ranAs')}</span>
      <code className="font-mono text-muted break-all min-w-0 flex-1 whitespace-pre-wrap">{query}</code>
      <button type="button" onClick={() => onUse(query)} className="text-accent hover:underline shrink-0">
        {t('dataExplorer.editExecuted')}
      </button>
    </div>
  );
}

/** Nothing has run in this tab yet. */
export function IdleState() {
  const { t } = useI18n();
  return (
    <div role="status" className="p-3 space-y-1">
      <p className="text-sm text-muted">{t('dataExplorer.noResult')}</p>
      <p className="text-xs text-subtle">{t('editor.hintRun', { keys: shortcutLabel('Mod+Enter').join('+') })}</p>
    </div>
  );
}

/** The run is on its way: the seconds it has taken (the Cancel button is in the editor's bar). */
export function RunningState({ run }: { run: RunState }) {
  const { t } = useI18n();
  const elapsed = useElapsedText(run);
  return (
    <div role="status" className="p-3 flex items-center gap-2 text-sm text-muted">
      <Spinner size={14} />
      <span>{t('dataExplorer.running')}</span>
      <span className="tabular-nums">{elapsed}</span>
    </div>
  );
}

/** Cancelled here or by the server: the source stopped the query, or only the wait ended. */
export function CancelledState({ cancel }: { cancel: 'database' | 'request' }) {
  const { t } = useI18n();
  return <p role="status" className="p-3 text-sm text-muted">{cancel === 'database' ? t('editor.cancelledDatabase') : t('editor.cancelledRequest')}</p>;
}

/** A refusal of the mask and allowed-objects checks, or one that says the checks cannot follow the query. */
export const restrictsRead = (code: string | undefined, message: string): boolean =>
  code === 'masked_column' || code === 'object_not_allowed' || /checks cannot follow/i.test(message);

function RestrictsHint({ code, message }: { code?: string; message: string }) {
  const { t } = useI18n();
  return restrictsRead(code, message) ? <div className="mt-1 text-xs text-muted">{t('dataExplorer.restrictsHint')}</div> : null;
}

function Refusal({ code, title, hint, message }: { code: string; title: string; hint: string; message: string }) {
  return (
    <div role="alert" className="p-4 rounded-xl border border-warning/40 bg-warning/10">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <Badge variant="warning">{code}</Badge>
        <span className="text-sm font-medium text-heading">{title}</span>
      </div>
      <div className="text-xs text-muted">{hint}</div>
      <RestrictsHint code={code} message={message} />
      {message && <div className="mt-2 text-xs font-mono text-text break-words">{message}</div>}
    </div>
  );
}

/** The source did not answer in time. */
export function TimedOutState({ message }: { message: string }) {
  const { t } = useI18n();
  return <Refusal code="timeout" title={t('editor.refused_timeout')} hint={t('editor.refusedHint_timeout')} message={message} />;
}

/** The server refused the query: why, and what to do about it. */
export function RefusedState({ code, message }: { code: DataExplorerRefusalCode; message: string }) {
  const { t } = useI18n();
  if (code === 'timeout') return <TimedOutState message={message} />;
  if (isLegacyCode(code)) return <Refusal code={code} title={t(`dataExplorer.refused_${code}`)} hint={t(`dataExplorer.refusedHint_${code}`)} message={message} />;
  if (isNewCode(code)) return <Refusal code={code} title={t(`editor.refused_${code}`)} hint={t(`editor.refusedHint_${code}`)} message={message} />;
  return <FailedState message={message} />;
}

/** The query failed: the server's message as it came. */
export function FailedState({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="p-4 rounded-xl border border-error/40 bg-error/10">
      <div className="text-sm font-medium text-error mb-1">{t('dataExplorer.failed')}</div>
      <div className="text-xs font-mono text-text break-words whitespace-pre-wrap">{message || '—'}</div>
      <RestrictsHint message={message} />
    </div>
  );
}

/** A result set without rows: "No rows", and the columns it has. */
export function NoRowsState({ columns }: { columns: readonly string[] }) {
  const { t } = useI18n();
  return (
    <div role="status" className="px-4 py-6 text-center space-y-2">
      <p className="text-sm text-muted">{t('results.noRows')}</p>
      {columns.length > 0 && (
        <ul aria-label={t('results.columns')} className="flex flex-wrap justify-center gap-1">
          {columns.map((name, i) => <li key={i} className="px-2 py-0.5 rounded-md bg-control border border-border font-mono text-xs text-text">{name}</li>)}
        </ul>
      )}
    </div>
  );
}

/** A write: how many rows it changed. */
export function AffectedState({ count }: { count: number }) {
  const { t } = useI18n();
  return <p role="status" className="p-3 text-sm text-text">{t('results.affected', { count })}</p>;
}
