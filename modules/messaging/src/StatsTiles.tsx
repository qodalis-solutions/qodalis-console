import { useState } from 'react';
import { Select, StatCard, useApi, useAsync, useLiveReload } from '@qodalis/console-kit';
import { STATUS_EVENT, getStats, type MessageStatus } from './api';
import { RANGES, rangeSince, type Range } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import { LIVE_DELAY } from './ui';

const sum = (by: Partial<Record<MessageStatus, number>>, ...statuses: MessageStatus[]) => statuses.reduce((n, s) => n + (by[s] ?? 0), 0);

/** Delivery statistics of a range as tiles, and the outcome per provider; follows the message status events. */
export default function StatsTiles() {
  const { t, formatNumber } = useI18n();
  const api = useApi();
  const [range, setRange] = useState<Range>('24h');
  const stats = useAsync(() => getStats(api, rangeSince(range)), [api, range]);
  useLiveReload(STATUS_EVENT, stats.refresh, { delay: LIVE_DELAY });
  const by = stats.data?.byStatus ?? {};
  const total = Object.values(by).reduce((n, v) => n + (v ?? 0), 0);
  const delivered = sum(by, 'delivered', 'sent');
  const problems = sum(by, 'failed', 'bounced', 'complained');
  const n = (v: number) => (stats.data ? formatNumber(v) : '–');

  return (
    <section aria-label={t('messaging.stats.title')} className="space-y-3" data-testid="stats">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-heading">{t('messaging.stats.title')}</h3>
        <Select<Range> label={t('messaging.stats.range')} value={range} onChange={setRange} options={RANGES.map(r => ({ value: r, label: t(`messaging.stats.range.${r}` as MessageKey) }))} width="auto" />
        {stats.error && <span role="alert" className="text-xs text-error">{t('messaging.stats.failed')}</span>}
      </div>
      <div className="flex flex-wrap gap-3">
        <StatCard label={t('messaging.stats.total')} value={n(total)} />
        <StatCard label={t('messaging.stats.delivered')} value={n(delivered)} sub={stats.data && total ? `${Math.round((delivered / total) * 100)} %` : undefined} />
        <StatCard label={t('messaging.stats.problems')} value={n(problems)} subColor={problems ? 'text-error' : undefined} sub={problems ? t('messaging.stats.problemsSub') : undefined} />
        <StatCard label={t('messaging.stats.waiting')} value={n(sum(by, 'queued', 'sending'))} />
        <StatCard label={t('messaging.stats.held')} value={n(sum(by, 'suppressed', 'rate_limited'))} />
      </div>
      {(stats.data?.byProvider.length ?? 0) > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-subtle">
                {['provider', 'sent', 'delivered', 'failed', 'bounced'].map(c => <th key={c} className="py-1 pr-4 font-normal">{t(`messaging.stats.col.${c}` as MessageKey)}</th>)}
              </tr>
            </thead>
            <tbody>
              {stats.data!.byProvider.map(p => (
                <tr key={p.provider} className="border-t border-border/60 text-text">
                  <td className="py-1 pr-4 font-medium">{p.provider}</td>
                  <td className="pr-4">{formatNumber(p.sent)}</td>
                  <td className="pr-4">{formatNumber(p.delivered)}</td>
                  <td className="pr-4">{formatNumber(p.failed)}</td>
                  <td className="pr-4">{formatNumber(p.bounced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
