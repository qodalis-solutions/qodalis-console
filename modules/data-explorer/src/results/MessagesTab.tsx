import { useState } from 'react';
import type { DataExplorerResultSet } from '../api';
import { useI18n } from '../i18n';
import type { RunState } from '../run/useRun';
import { ExecutedQuery } from './states';

/** A statement's text cut to three lines, with a button to see all of it. */
function StatementText({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const long = text.split('\n').length > 3 || text.length > 240;
  return (
    <div className="min-w-0">
      <code className={`block font-mono text-xs text-text break-words whitespace-pre-wrap ${long && !open ? 'line-clamp-3' : ''}`}>{text}</code>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="mt-0.5 text-xs text-accent hover:underline">
          {open ? t('results.msgLess') : t('results.msgMore')}
        </button>
      )}
    </div>
  );
}

export interface MessagesTabProps {
  run: RunState | undefined;
  /** The result sets of the run, in order. */
  sets: readonly DataExplorerResultSet[];
  /** The server's notices. */
  messages: readonly string[];
  /** The failure's message, when the run failed. */
  failure?: string;
  /** The query as the server ran it, when it differs from the one sent. */
  executedQuery?: string;
  onUseQuery: (query: string) => void;
}

/** Per statement: its text, the rows or rows affected and its time; then the server's notices, the total time and the query as it ran. */
export default function MessagesTab({ run, sets, messages, failure, executedQuery, onUseQuery }: MessagesTabProps) {
  const { t, formatNumber } = useI18n();
  const nothing = sets.length === 0 && messages.length === 0 && !failure && !executedQuery;
  return (
    <div className="p-3 space-y-3 min-w-0 overflow-auto h-full">
      {nothing && <p className="text-sm text-muted">{t('results.msgNone')}</p>}
      {sets.length > 0 && (
        <ol className="space-y-2">
          {sets.map((set, i) => (
            <li key={i} className="p-3 rounded-lg bg-control border border-border space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-medium text-heading">{t('results.msgStatement', { n: i + 1 })}</span>
                <span className="text-muted">
                  {set.affectedRows !== undefined && !set.columns?.length ? t('results.affected', { count: set.affectedRows }) : t('dataExplorer.rows', { count: set.rowCount })}
                </span>
                <span className="text-subtle" aria-hidden>·</span>
                <span className="text-muted tabular-nums">{t('dataExplorer.time', { ms: formatNumber(set.executionTime ?? 0) })}</span>
              </div>
              {set.statement && <StatementText text={set.statement} />}
            </li>
          ))}
        </ol>
      )}
      {failure && <p className="text-xs font-mono text-error break-words whitespace-pre-wrap">{failure}</p>}
      {messages.length > 0 && (
        <ul aria-label={t('results.msgServer')} className="text-xs text-text space-y-0.5 font-mono">
          {messages.map((message, i) => <li key={i} className="break-words whitespace-pre-wrap">{message}</li>)}
        </ul>
      )}
      {run && run.status === 'done' && (
        <p className="text-xs text-muted tabular-nums">
          {t('results.msgTotal')}: {t('dataExplorer.time', { ms: formatNumber(run.elapsedMs) })}
        </p>
      )}
      {executedQuery && <ExecutedQuery query={executedQuery} onUse={onUseQuery} />}
    </div>
  );
}
