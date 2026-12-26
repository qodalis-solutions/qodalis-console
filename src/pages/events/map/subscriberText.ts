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

// One `/`, then not another `/` or a `\` (a scheme-relative URL)
const INSIDE = /^\/(?![/\\])/;

/** Control characters (also C1), a backslash and, unless `allowSpace`, whitespace: none belongs in a path of the Console. */
function unsafe(path: string, allowSpace: boolean): boolean {
  for (const char of path) {
    const code = char.charCodeAt(0);
    if (code < 0x20 ? true : code === 0x20 ? !allowSpace : code >= 0x7f && code <= 0x9f) return true;
    if (char === '\\') return true;
  }
  return false;
}

// After decoding a space is only an encoded id (`/jobs/a%20b`)
const inside = (path: string, allowSpace = false) => INSIDE.test(path) && !unsafe(path, allowSpace);

/**
 * A server-provided `link` as a path of this Console, or null when it is anything else (the page then shows plain text).
 * Accepted: a path that starts with exactly one `/` (not `//` or `/\`), without a scheme, whitespace or control characters,
 * also after one round of percent-decoding. The server names the page of a flow or job as `/flows/<id>` or `/jobs/<id>`;
 * those pages live under `/x/` (the modules' pages).
 */
export function consolePath(link: unknown): string | null {
  if (typeof link !== 'string' || !inside(link)) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(link); } catch { return null; }
  if (!inside(decoded, true)) return null;
  return /^\/(flows|jobs)(\/|$|\?|#)/.test(link) ? `/x${link}` : link;
}

/** The Catalog opened on one type (the Catalog opens the entry named by `ctype`). */
export const catalogPath = (type: string) => `/events?${new URLSearchParams({ tab: 'catalog', cq: type, ctype: type })}`;
