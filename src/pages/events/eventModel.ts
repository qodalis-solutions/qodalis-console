import type { EventAudience, HistoryEvent } from '../../api/events';
import type { MessageKey } from '../../i18n';

/** The audience of an event type in words ("Signed-in users", "People with jobs:read", …). A server from before audiences says nothing. */
export function audienceText(audience: EventAudience | undefined, t: (key: MessageKey, params?: Record<string, string>) => string): string | null {
  if (audience === undefined) return null;
  if (audience === 'internal') return t('eventsAdmin.audienceInternal');
  if (audience === 'authenticated') return t('eventsAdmin.audienceAuthenticated');
  if (audience.permission && audience.user) return t('eventsAdmin.audiencePermissionUser', { permission: audience.permission });
  if (audience.permission) return t('eventsAdmin.audiencePermission', { permission: audience.permission });
  if (audience.user) return t('eventsAdmin.audienceUser');
  return t('eventsAdmin.audienceInternal');
}

/** An event as the detail view shows it: the envelope of protocol v2. */
export interface DetailEvent {
  id: string;
  type: string;
  time: string;
  source: string;
  correlationId?: string;
  causationId?: string;
  data?: Record<string, unknown>;
}

export const fromHistory = (e: HistoryEvent): DetailEvent => ({ id: e.id, type: e.type, time: e.timestamp, source: e.source, correlationId: e.correlationId, causationId: e.causationId, data: e.data });

/** The events of a chain in time order, each with its depth by causation (an event whose cause is not in the list is a root). */
export function chainOf(events: readonly HistoryEvent[]): { event: HistoryEvent; depth: number }[] {
  const byId = new Map(events.map(e => [e.id, e]));
  const depthOf = (e: HistoryEvent, seen = new Set<string>()): number => {
    const cause = e.causationId ? byId.get(e.causationId) : undefined;
    if (!cause || seen.has(e.id)) return 0;
    seen.add(e.id);
    return 1 + depthOf(cause, seen);
  };
  return [...events].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).map(event => ({ event, depth: depthOf(event) }));
}

/** The flow run or job the related events belong to, as a path in the Console, when they name one. */
export function ownerLink(events: readonly HistoryEvent[]): { kind: 'run' | 'job'; path: string } | null {
  for (const e of events) {
    const d = e.data ?? {};
    if (e.type.startsWith('flow:run-') && typeof d.runId === 'string') return { kind: 'run', path: `/x/flows/runs?run=${encodeURIComponent(d.runId)}` };
  }
  for (const e of events) {
    const d = e.data ?? {};
    if (e.type.startsWith('job:') && typeof d.jobId === 'string') return { kind: 'job', path: `/x/jobs/${encodeURIComponent(d.jobId)}` };
  }
  return null;
}

