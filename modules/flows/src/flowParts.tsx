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

/** A warning mark for a flow whose trigger failed to start it; the message is its tooltip. Nothing without the field. */
export function TriggerErrorMark({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  if (!flow.lastTriggerError) return null;
  const text = t('flows.trigger.error.title', { message: flow.lastTriggerError.message });
  return <span role="img" aria-label={text} title={text} className="text-warning cursor-help">▲</span>;
}

/** The quiet panel on a flow's page: what the trigger said, when, and the two usual causes. */
export function TriggerErrorPanel({ flow }: { flow: FlowListItem }) {
  const { t, formatDate } = useI18n();
  const error = flow.lastTriggerError;
  if (!error) return null;
  return (
    <section role="note" aria-label={t('flows.trigger.error.label')} className="mx-4 sm:mx-6 mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs space-y-1">
      <p className="text-text break-words">
        {t('flows.trigger.error.title', { message: error.message })}{' '}
        <time dateTime={error.at} className="text-muted">({formatDate(error.at, { dateStyle: 'medium', timeStyle: 'short' })})</time>
      </p>
      <p className="text-muted">{t('flows.trigger.error.help')}</p>
      <ul className="list-disc pl-5 text-muted">
        <li>{t('flows.trigger.error.helpUse')}</li>
        <li>{t('flows.trigger.error.helpMember')}</li>
      </ul>
    </section>
  );
}

export function StateBadge({ flow, mark = true }: { flow: FlowListItem; mark?: boolean }) {
  const { t } = useI18n();
  const state = stateOf(flow);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={state === 'enabled' ? 'success' : state === 'missing' ? 'error' : 'neutral'} dot>{t(`flows.state.${state}`)}</Badge>
      {flow.hasDraftChanges && (flow.publishedVersion ?? 0) > 0 && <Badge variant="warning">{t('flows.state.changes')}</Badge>}
      {mark && <TriggerErrorMark flow={flow} />}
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
