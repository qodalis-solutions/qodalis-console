import { Badge } from '@qodalis/console-kit';
import { STATUS_VARIANT, TRIGGER_ICON, stateOf, triggerKind } from './flowsView';
import { useI18n, type Translate } from './i18n';
import type { FlowListItem, FlowTriggerSummary } from './types';

export const NONE = '—';

/** The trigger as the list shows it: an icon and a short text ("Run by hand", "On store:order.created", the cron text). */
export function triggerText(trigger: FlowTriggerSummary | undefined, t: Translate): { icon: string; text: string; zone?: string; title?: string } {
  const kind = triggerKind(trigger);
  switch (kind) {
    case 'manual':
      return { icon: TRIGGER_ICON.manual, text: t('flows.trigger.manual') };
    case 'event':
      return { icon: TRIGGER_ICON.event, text: trigger?.event ? t('flows.trigger.event', { event: trigger.event }) : t('flows.trigger.eventAny') };
    case 'schedule':
      return { icon: TRIGGER_ICON.schedule, text: trigger?.cron ?? t('flows.trigger.schedule'), zone: trigger?.timeZone, title: trigger?.timeZone ? t('flows.trigger.zone', { zone: trigger.timeZone }) : undefined };
    default:
      return { icon: TRIGGER_ICON.other, text: trigger?.type ?? NONE };
  }
}

export function TriggerCell({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  const { icon, text, zone, title } = triggerText(flow.trigger, t);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" title={title}>
      <span aria-hidden>{icon}</span>
      <span className="font-mono">{text}</span>
      {zone && <span className="text-subtle">{zone}</span>}
    </span>
  );
}

export function StateBadge({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  const state = stateOf(flow);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={state === 'enabled' ? 'success' : state === 'missing' ? 'error' : 'neutral'} dot>{t(`flows.state.${state}`)}</Badge>
      {flow.hasDraftChanges && (flow.publishedVersion ?? 0) > 0 && <Badge variant="warning">{t('flows.state.changes')}</Badge>}
    </span>
  );
}

/** The origin of a flow: "From <source>" for a flow a source defines (its detail as the tooltip), else "Console". */
export function OriginBadge({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  if (flow.origin === 'code') {
    const source = flow.originTitle ?? flow.originSource;
    return <span title={flow.originDetail}><Badge variant="info">{source ? t('flows.origin.from', { source }) : t('flows.origin.code')}</Badge></span>;
  }
  return <Badge variant="neutral">{t('flows.origin.console')}</Badge>;
}

export function LastRun({ flow }: { flow: FlowListItem }) {
  const { t, formatRelative, formatDate } = useI18n();
  const run = flow.lastRun;
  if (!run) return <span className="text-xs text-subtle">{NONE}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={STATUS_VARIANT[run.status] ?? 'neutral'}>{t(`flows.run.status.${run.status}`)}</Badge>
      {run.startedAt && <span className="text-xs text-muted whitespace-nowrap" title={formatDate(run.startedAt)}>{formatRelative(run.startedAt)}</span>}
    </span>
  );
}
