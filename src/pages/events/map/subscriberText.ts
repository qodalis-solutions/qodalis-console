import type { EventSubscriber, SubscriberKind } from '../../../api/events';
import type { MessageKey } from '../../../i18n';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

const KIND_KEYS: Record<SubscriberKind, 'kindFlow' | 'kindFlowWait' | 'kindJob' | 'kindHandler' | 'kindSocket'> = {
  flow: 'kindFlow', 'flow-wait': 'kindFlowWait', job: 'kindJob', handler: 'kindHandler', socket: 'kindSocket',
};

export const kindLabel = (kind: SubscriberKind, t: T) => t(`eventsAdmin.${KIND_KEYS[kind]}`);

/** The small badge of a subscriber: its kind, with the waiting runs or connections it counts, and a handler's group. */
export function chipOf(s: EventSubscriber, t: T): string {
  if (s.kind === 'flow-wait') return t('eventsAdmin.mapWaiting', { count: s.count ?? 0 });
  if (s.kind === 'socket') return t('eventsAdmin.mapSockets', { count: s.count ?? 0 });
  // Several subscriptions can share one key (a group): "×2"
  const times = s.kind === 'handler' && (s.count ?? 1) > 1 ? ` ×${s.count}` : '';
  if (s.kind === 'handler' && s.group) return `${kindLabel('handler', t)} · ${s.group}${times}`;
  return `${kindLabel(s.kind, t)}${times}`;
}

/** What names a subscriber: the flow or job's title, its id, else the pattern it listens to. */
export const titleOf = (s: EventSubscriber) => s.title ?? s.id ?? s.pattern;

/**
 * A subscriber's `link` as a path of this Console: the server names the page of a flow or job (`/flows/<id>`,
 * `/jobs/<id>`), and those pages live under `/x/` (the modules' pages).
 */
export function consolePath(link: string): string {
  return /^\/(flows|jobs)(\/|$)/.test(link) ? `/x${link}` : link;
}

/** The Catalog opened on one type (the Catalog opens the entry named by `ctype`). */
export const catalogPath = (type: string) => `/events?${new URLSearchParams({ tab: 'catalog', cq: type, ctype: type })}`;
