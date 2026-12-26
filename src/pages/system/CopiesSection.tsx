import { useState } from 'react';
import { Pagination } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import type { CopiesAnswer, CopyInfo } from '../../api/copies';
import { useI18n } from '../../i18n';
import ProblemList from '../copies/ProblemList';
import { copyNames, roleKey } from '../copies/model';
import { formatMemorySize } from '../overview/systemMemory';
import { cpuText } from './cpuText';

const PAGE_SIZES = [10, 25, 50];

function Runs({ copy }: { copy: CopyInfo }) {
  const { t } = useI18n();
  const flag = (label: string, value: boolean | null) => (value === null ? null : <Badge key={label} variant={value ? 'success' : 'neutral'}>{label}{value ? '' : ` · ${t('copies.off')}`}</Badge>);
  const groups = copy.runs?.groups ?? [];
  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      {flag(t('copies.runsJobs'), copy.runs?.jobs ?? null)}
      {flag(t('copies.runsFlows'), copy.runs?.flows ?? null)}
      {flag(t('copies.runsOutbox'), copy.runs?.outbox ?? null)}
      <span className="text-[11px] text-subtle" title={groups.join(', ')}>{groups.length > 0 ? t('copies.consumesGroups', { groups: groups.length }) : t('copies.consumesNone')}</span>
    </div>
  );
}

/**
 * The copies of the server (contract 29.1), on the Server tab: each with its role, version, host, start, last heartbeat, what it runs, CPU
 * and memory, and below them the problems the copies report. One copy says so in a sentence.
 */
export default function CopiesSection({ answer }: { answer: CopiesAnswer }) {
  const { t, formatNumber, formatDate, formatRelative } = useI18n();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const names = copyNames(answer.items);
  const single = answer.items.length <= 1;
  const last = Math.max(0, Math.ceil(answer.items.length / pageSize) - 1);
  const shown = answer.items.slice(Math.min(page, last) * pageSize, Math.min(page, last) * pageSize + pageSize);
  return (
    <section aria-label={t('copies.title')} className="bg-surface border border-border rounded-xl p-5 space-y-3" data-testid="system-copies">
      <h3 className="text-sm font-semibold text-heading">{t('copies.title')}</h3>
      {single && <p className="text-xs text-muted" role="note">{t('copies.single')}</p>}
      {answer.problems.length > 0 && (
        <div className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3" data-testid="copies-problems"><ProblemList problems={answer.problems} linkToSystem={false} /></div>
      )}
      <ul className="divide-y divide-border" aria-label={t('copies.list')}>
        {shown.map(c => {
          const stale = !c.self && c.heartbeatAge > Math.max(answer.heartbeatSeconds * 2, 30);
          return (
            <li key={c.instanceId} className="py-3 space-y-1.5 text-sm" data-copy={c.instanceId}>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-text font-medium break-all">{names.get(c.instanceId)}</span>
                {c.self && <Badge variant="info">{t('copies.thisCopy')}</Badge>}
                <Badge variant="neutral">{t(`copies.${roleKey(c.role)}`)}</Badge>
                <span className="font-mono text-xs text-muted">{c.version}</span>
                {stale && <Badge variant="warning">{t('copies.silent')}</Badge>}
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-0.5 text-xs">
                <div className="flex gap-2"><dt className="text-subtle shrink-0">{t('copies.host')}</dt><dd className="text-text break-all">{c.host || '—'}</dd></div>
                <div className="flex gap-2"><dt className="text-subtle shrink-0">{t('copies.id')}</dt><dd className="text-text font-mono break-all">{c.instanceId}</dd></div>
                <div className="flex gap-2"><dt className="text-subtle shrink-0">{t('copies.started')}</dt><dd className="text-text" title={formatDate(c.startedAt, { dateStyle: 'medium', timeStyle: 'medium' })}>{formatRelative(c.startedAt)}</dd></div>
                <div className="flex gap-2"><dt className="text-subtle shrink-0">{t('copies.heartbeat')}</dt><dd className="text-text">{c.self ? t('copies.heartbeatSelf') : t('copies.heartbeatAge', { seconds: formatNumber(c.heartbeatAge) })}</dd></div>
                <div className="flex gap-2"><dt className="text-subtle shrink-0">{t('system.cpu')}</dt><dd className="text-text tabular-nums">{typeof c.status?.cpu === 'number' ? cpuText(c.status.cpu, c.status.cores, t, formatNumber) : '—'}</dd></div>
                <div className="flex gap-2"><dt className="text-subtle shrink-0">{t('system.memory')}</dt><dd className="text-text tabular-nums">{typeof c.status?.memory === 'number' ? formatMemorySize(c.status.memory, formatNumber) : '—'}</dd></div>
              </dl>
              <Runs copy={c} />
              {(c.health ?? []).length > 0 && <p className="text-xs text-error">{t('copies.failing', { entries: (c.health ?? []).map(h => h.name).join(', ') })}</p>}
            </li>
          );
        })}
      </ul>
      {answer.items.length > PAGE_SIZES[0] && <Pagination page={Math.min(page, last)} pageSize={pageSize} total={answer.items.length} onPage={setPage} onPageSize={s => { setPageSize(s); setPage(0); }} sizes={PAGE_SIZES} />}
    </section>
  );
}
