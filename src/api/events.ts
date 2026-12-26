import { pageOrSlice, type PagedAnswer } from '@qodalis/console-kit';
import { ApiError, apiFetch } from './client';
import type { WsClientInfo, WsClientsResponse } from '../types';

/** The connected event clients. Node and Python send the list; .NET sends `{ clients, total }`. */
export function wsClientsOf(response: WsClientsResponse | { clients?: WsClientInfo[] } | null | undefined): WsClientInfo[] {
  if (Array.isArray(response)) return response;
  return Array.isArray(response?.clients) ? response.clients : [];
}

/** A client matches a search when its id, address or type contains the text (what the server compares). */
function matchesClient(client: WsClientInfo, q: string): boolean {
  const text = q.trim().toLowerCase();
  return !text || [client.id, client.remoteAddress, client.type].some(v => String(v ?? '').toLowerCase().includes(text));
}

/**
 * One page of the connected event clients, newest connection first (`page` 1-based, `size` 1..100, `q` searches id,
 * address and type). A server that does not page yet answers every client: filtered and cut here.
 */
export async function getWsClientsPage({ page, size, q = '' }: { page: number; size: number; q?: string }): Promise<PagedAnswer<WsClientInfo>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (q.trim()) query.set('q', q.trim());
  const answer = await apiFetch<unknown>(`/api/v1/qcli/ws/clients?${query}`);
  const paged = answer as { items?: unknown; total?: unknown } | null;
  if (paged && !Array.isArray(paged) && Array.isArray(paged.items) && typeof paged.total === 'number') return answer as PagedAnswer<WsClientInfo>;
  const all = wsClientsOf(answer as WsClientsResponse).filter(c => matchesClient(c, q)).sort((a, b) => Date.parse(b.connectedAt) - Date.parse(a.connectedAt));
  return pageOrSlice<WsClientInfo>(all, page, size);
}

// --- Catalog, transport and dead letters (events transport contract, sections 4.4, 9 and 10) ---

/** Who may receive an event (events transport contract, section 3A.1). */
export type EventAudience = 'internal' | 'authenticated' | { permission?: string; user?: boolean };

export interface EventCatalogItem {
  type: string;
  description?: string;
  group?: string;
  source?: string;
  /** Absent on a server from before the redesign. */
  audience?: EventAudience;
  /** JSON Schema of `data`; left out for a caller who is not in the audience. */
  schema?: { type?: string; properties?: Record<string, { type?: string; description?: string; title?: string }>; required?: string[] } & Record<string, unknown>;
  sample?: unknown;
  local?: boolean;
  publishable?: boolean;
  /** Whether the type may start or resume automation (default true). */
  triggers?: boolean;
  /** `false`: the history keeps no event of this type. */
  history?: boolean;
  custom?: boolean;
}

/** One page of the event catalog (`page` 1-based, `size` 1..100, `q` searches type and description, `source` one plugin). */
export function getEventCatalog({ page, size, q = '', source }: { page: number; size: number; q?: string; source?: string }): Promise<PagedAnswer<EventCatalogItem>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (q.trim()) query.set('q', q.trim());
  if (source) query.set('source', source);
  return apiFetch<PagedAnswer<EventCatalogItem>>(`/api/v1/qcli/events/catalog?${query}`);
}

/** An event as `GET /history` lists it. */
export interface HistoryEvent {
  id: string;
  type: string;
  timestamp: string;
  source: string;
  correlationId?: string;
  causationId?: string;
  hops?: number;
  data?: Record<string, unknown>;
}

export function getEventHistory({ page, size, type, q, correlationId, subscriber }: { page: number; size: number; type?: string; q?: string; correlationId?: string; subscriber?: string }): Promise<PagedAnswer<HistoryEvent> & { recorded?: boolean }> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (subscriber?.trim()) query.set('subscriber', subscriber.trim());
  if (type?.trim()) query.set('type', type.trim());
  if (q?.trim()) query.set('q', q.trim());
  if (correlationId?.trim()) query.set('correlationId', correlationId.trim());
  return apiFetch<PagedAnswer<HistoryEvent> & { recorded?: boolean }>(`/api/v1/qcli/events/history?${query}`);
}

/** When to deliver an event later: a delay in seconds, or a moment (ISO, with a zone). At most 7 days ahead (the server refuses more). */
export interface PublishDelay { delaySeconds?: number; notBefore?: string }

/** The longest delay the server accepts (contract 28.1): 7 days. */
export const MAX_DELAY_SECONDS = 7 * 24 * 3600;

/** `POST /publish` (`events:publish`): 403 `reserved_event_type`, 400 `invalid_data` with the issues; with a delay also 409 `delay_needs_database`, 429 `too_many_scheduled`. */
export const publishEvent = (type: string, data?: Record<string, unknown>, delay?: PublishDelay) =>
  apiFetch<{ id?: string; type?: string; notBefore?: string }>('/api/v1/qcli/events/publish', { method: 'POST', body: JSON.stringify({ type, ...(data === undefined ? {} : { data }), ...(delay?.delaySeconds !== undefined ? { delaySeconds: delay.delaySeconds } : {}), ...(delay?.notBefore ? { notBefore: delay.notBefore } : {}) }) });

/** The machine code and the words of a refused request (`{ error, code }`), or the plain message. */
export function errorParts(err: unknown): { code?: string; text: string; status?: number } {
  const text = err instanceof Error ? err.message : String(err);
  if (!(err instanceof ApiError)) return { text };
  try {
    const body = JSON.parse(err.body) as { error?: unknown; code?: unknown; message?: unknown };
    const words = typeof body.error === 'string' ? body.error : typeof body.message === 'string' ? body.message : undefined;
    return { code: typeof body.code === 'string' ? body.code : typeof body.error === 'string' && /^[a-z_]+$/.test(body.error) ? body.error : undefined, text: words ?? text, status: err.status };
  } catch {
    return { text, status: err.status };
  }
}

/** A custom event type (section 3A.2). */
export interface CustomEventType {
  type: string;
  description: string;
  audience: 'internal' | 'authenticated' | { permission: string };
  schema?: Record<string, unknown>;
  sample?: unknown;
}

export const listCustomTypes = () => apiFetch<{ items: CustomEventType[] } | CustomEventType[]>('/api/v1/qcli/events/types').then(a => (Array.isArray(a) ? a : a?.items ?? []));
export const createCustomType = (definition: CustomEventType) => apiFetch<unknown>('/api/v1/qcli/events/types', { method: 'POST', body: JSON.stringify(definition) });
export const updateCustomType = (definition: CustomEventType) => apiFetch<unknown>(`/api/v1/qcli/events/types/${encodeURIComponent(definition.type)}`, { method: 'PUT', body: JSON.stringify(definition) });
export const deleteCustomType = (type: string) => apiFetch<unknown>(`/api/v1/qcli/events/types/${encodeURIComponent(type)}`, { method: 'DELETE' });

export interface EventConnection {
  id: string;
  connectedAt: string;
  protocol?: 1 | 2;
  userId?: string;
  userName?: string;
  address?: string;
  subscriptions?: number;
  sent?: number;
  dropped?: number;
}

/** The events sockets (`events:admin`). A server from before the redesign answers 404: the caller falls back to `getWsClientsPage`. */
export const getEventConnections = ({ page, size }: { page: number; size: number }) =>
  apiFetch<PagedAnswer<EventConnection>>(`/api/v1/qcli/events/connections?${new URLSearchParams({ page: String(page), size: String(size) })}`);

export interface EventGroupStats {
  group: string;
  pattern: string;
  source: string;
  pending: number;
  inFlight: number;
  dead: number;
  lastDeliveredAt?: string;
  /** `paused` on a transport that can pause the group (contract 28.1). */
  state?: GroupState;
  /** One of the server's own groups: acting on it needs its name typed. */
  system?: boolean;
}

export interface EventTransportInfo {
  name: string;
  durable: boolean;
  instanceId: string;
  instances?: number;
  groups: EventGroupStats[];
}

/** The transport, or null on a server that does not have the route (404, an older one) or when the user may not read it (403). */
/** An older server has no such route (404), or the person may not use it (403). */
export const isMissing = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 403);

export const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

export const getEventTransport = () =>
  apiFetch<EventTransportInfo>('/api/v1/qcli/events/transport').catch((error: unknown) => {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  });

export interface DeadLetter {
  id: string;
  group: string;
  event: { id?: string; type?: string; timestamp?: string; data?: unknown } & Record<string, unknown>;
  attempts: number;
  error: string;
  failedAt: string;
}

export function getDeadLetters({ group, page, size }: { group: string; page: number; size: number }): Promise<PagedAnswer<DeadLetter>> {
  const query = new URLSearchParams({ group, page: String(page), size: String(size) });
  return apiFetch<PagedAnswer<DeadLetter>>(`/api/v1/qcli/events/dead-letters?${query}`);
}

/**
 * `ids` omitted: every dead letter of the group. Needs `events:operate`; a system group needs `confirm` (the Console sends
 * `confirm=<group>` once the person typed the name; 409 `confirm_required` without it).
 */
export const replayDeadLetters = (group: string, ids?: string[], confirm = false) =>
  apiFetch<{ replayed: number }>(`/api/v1/qcli/events/dead-letters/replay${confirmQuery(group, confirm)}`, { method: 'POST', body: JSON.stringify(ids ? { group, ids } : { group }) });
export const discardDeadLetters = (group: string, ids?: string[], confirm = false) =>
  apiFetch<{ discarded: number }>(`/api/v1/qcli/events/dead-letters/discard${confirmQuery(group, confirm)}`, { method: 'POST', body: JSON.stringify(ids ? { group, ids } : { group }) });

// --- Subscribers (events transport contract, section 26) ---

export type SubscriberKind = 'flow' | 'flow-wait' | 'job' | 'handler' | 'socket';
/** The kinds in the order the server lists them. */
export const SUBSCRIBER_KINDS: readonly SubscriberKind[] = ['flow', 'flow-wait', 'job', 'handler', 'socket'];

/** One thing that reacts to events (section 26.1). */
export interface EventSubscriber {
  kind: SubscriberKind;
  /** An event type or a pattern (`user:*`, `*`), as the subscriber gave it. */
  pattern: string;
  /** The plugin that owns the subscriber. */
  source: string;
  /** The flow or job; left out for a caller who may not read it. */
  id?: string;
  title?: string;
  /** A Console path that opens the flow or job (`/flows/<id>`, `/jobs/<id>`). */
  link?: string;
  /** The consumer group of a handler that has one. */
  group?: string;
  /** `flow-wait`: the waiting runs; `socket`: the connections that hold the pattern. */
  count?: number;
  /** One of the server's own subscriptions (cache, sign-in cache, custom types, …); its `title` says what it does. */
  system?: boolean;
  /** Stable identity of the subscriber. */
  key?: string;
}

export interface SubscribersAnswer extends PagedAnswer<EventSubscriber> {
  /** A plugin did not answer in time: the list may lack some of its subscribers. */
  incomplete?: boolean;
}

/** `GET /subscribers` (`events:admin`; `size` up to 500). 404 on a server from before it, 403 without the permission: see `isMissing`. */
export function getEventSubscribers({ type, kind, q, page = 1, size = 100 }: { type?: string; kind?: SubscriberKind; q?: string; page?: number; size?: number } = {}): Promise<SubscribersAnswer> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (type) query.set('type', type);
  if (kind) query.set('kind', kind);
  if (q?.trim()) query.set('q', q.trim());
  return apiFetch<SubscribersAnswer>(`/api/v1/qcli/events/subscribers?${query}`);
}

/** At most this many types and subscribers are loaded for the map. */
export const MAP_LIMIT = 500;

/** The catalog in pages of 100, up to `limit` types; `total` is what the server has. */
export async function getEventCatalogUpTo(limit = MAP_LIMIT): Promise<{ items: EventCatalogItem[]; total: number }> {
  const items: EventCatalogItem[] = [];
  let total = 0;
  for (let page = 1; items.length < limit; page++) {
    const answer = await getEventCatalog({ page, size: 100 });
    total = answer.total;
    items.push(...answer.items);
    if (answer.items.length === 0 || items.length >= total) break;
  }
  return { items: items.slice(0, limit), total };
}

// --- Numbers (events transport contract, section 27) ---

/** What a stats route answers when the server keeps no numbers (`eventStats: false`). */
export interface StatsOff { enabled: false }

export interface StatsTotals {
  published: number;
  delivered: number;
  failed: number;
  pending: number;
  inFlight: number;
  dead: number;
  socketsSent: number;
  socketsDropped: number;
  connections: number;
  /** Per second, over the last minute. */
  rates: { published: number; delivered: number; failed: number };
  /** Events waiting for their time (a server with delayed events). */
  scheduled?: number;
}

export interface TypeStatsRow {
  type: string;
  published: number;
  delivered: number;
  /** Published per second. */
  rate: number;
  lastPublishedAt?: string;
  /** The type is declared with an internal audience (a system type: `cache:invalidated`, `server:heartbeat`, ...). */
  internal?: boolean;
}

export interface SubscriberStatsRow {
  key: string;
  kind: SubscriberKind;
  source: string;
  group?: string;
  id?: string;
  title?: string;
  delivered: number;
  failed: number;
  retried: number;
  deadLettered: number;
  pending: number;
  inFlight: number;
  dead: number;
  /** Delivered per second. */
  rate: number;
  lastDeliveredAt?: string;
  lastFailedAt?: string;
  lastError?: string;
}

export interface EventStats {
  enabled: true;
  /** With `?copy=`: that copy's id. */
  instanceId: string;
  instances: number;
  /** Copies whose heartbeat is counted (1 with `?copy=`); absent on a server from before the copies (29.1). */
  copies?: number;
  since: string;
  totals: StatsTotals;
  types: TypeStatsRow[];
  subscribers: SubscriberStatsRow[];
}

/** One point of a history: `published`, `delivered` and `failed` count what happened in the interval that ends at `t` (epoch seconds), the rest are gauges. */
export interface StatsPoint { t: number; published: number; delivered: number; failed: number; pending: number; inFlight: number; dead: number }

export interface StatsHistory { enabled: true; step: number; points: StatsPoint[] }
export type TypeStats = TypeStatsRow & { enabled: true; step: number; points: StatsPoint[] };
export type SubscriberStats = SubscriberStatsRow & { enabled: true; step: number; points: StatsPoint[] };

/** `GET /stats` (`events:admin`): the totals, the busiest types (`types`, 1..100) and the subscribers that need a look first (`subscribers`, 1..100). */
export const getEventStats = ({ types = 10, subscribers = 100, copy, internal }: { types?: number; subscribers?: number; copy?: string; /** `false`: the rows of `types` leave out the internal types (`internal=0`; the totals do not change). */ internal?: boolean } = {}) => {
  const query = new URLSearchParams({ types: String(types), subscribers: String(subscribers) });
  if (internal === false) query.set('internal', '0');
  // Summed over the copies by default; `copy` (an instance id) asks for one copy's own numbers (404 `unknown_copy`)
  if (copy) query.set('copy', copy);
  return apiFetch<EventStats | StatsOff>(`/api/v1/qcli/events/stats?${query}`);
};

/** `GET /stats/history`: the totals, or one type or subscriber (404 `no_history` when it was never among the busiest). `from` and `to` are epoch seconds. */
export function getEventStatsHistory({ from, to, step, type, subscriber }: { from?: number; to?: number; step?: number; type?: string; subscriber?: string } = {}) {
  const query = new URLSearchParams();
  if (from !== undefined) query.set('from', String(from));
  if (to !== undefined) query.set('to', String(to));
  if (step !== undefined) query.set('step', String(step));
  if (type) query.set('type', type);
  if (subscriber) query.set('subscriber', subscriber);
  return apiFetch<StatsHistory | StatsOff>(`/api/v1/qcli/events/stats/history?${query}`);
}

/** `GET /types/<type>/stats`; 404 `unknown_type` for a type nobody declared or published. */
export const getTypeStats = (type: string) => apiFetch<TypeStats | StatsOff>(`/api/v1/qcli/events/types/${encodeURIComponent(type)}/stats`);

/** `GET /subscribers/<key>/stats`; 404 `unknown_subscriber`. */
export const getSubscriberStats = (key: string) => apiFetch<SubscriberStats | StatsOff>(`/api/v1/qcli/events/subscribers/${encodeURIComponent(key)}/stats`);

/** The answer of a stats route, or `null` when the server has no such route (404) or numbers are off. */
export async function statsOrNull<T extends { enabled: boolean }>(request: Promise<T | StatsOff>): Promise<Exclude<T, StatsOff> | null> {
  try {
    const answer = await request;
    return answer.enabled ? (answer as Exclude<T, StatsOff>) : null;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** The Console path of a type's page, and of a subscriber's (`from`: the Events tab the person came from, for the way back). */
export const typePath = (type: string, from?: string) => `/events/types/${encodeURIComponent(type)}${from ? `?from=${from}` : ''}`;
export const subscriberPath = (key: string, from?: string) => `/events/subscribers/${encodeURIComponent(key)}${from ? `?from=${from}` : ''}`;


// --- Queues: groups, their actions and delayed events (events transport contract, section 28) ---

export type GroupState = 'running' | 'paused';

/** One consumer group as `GET /groups` lists it. */
export interface EventGroup {
  group: string;
  pattern: string;
  source: string;
  title?: string;
  /** One of the server's own groups: its actions need its name typed. */
  system?: boolean;
  /** `false`: the group may not be purged. */
  purge: boolean;
  /** What a pause does to the server (a sentence), for a group that has one. */
  pauseEffect?: string;
  state: GroupState;
  /** `false`: the pause is lost when the server restarts. */
  durable: boolean;
  parallel: number;
  ratePerSecond?: number;
  maxAttempts: number;
  pending: number;
  inFlight: number;
  dead: number;
  /** The copies of the server that consume the group (this copy only: 1 or 0). */
  consumers: number;
}

/** `GET /groups` (`events:admin`): 404 on a server from before the queues; see `isNotFound`. */
export function getEventGroups({ page, size, q }: { page: number; size: number; q?: string }): Promise<PagedAnswer<EventGroup>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (q?.trim()) query.set('q', q.trim());
  return apiFetch<PagedAnswer<EventGroup>>(`/api/v1/qcli/events/groups?${query}`);
}

/** One group by its name (null where the server has no queues, or no such group). */
export async function getEventGroup(name: string): Promise<EventGroup | null> {
  try {
    const answer = await getEventGroups({ page: 1, size: 100, q: name });
    return answer.items.find(g => g.group === name) ?? null;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

const groupUrl = (group: string, action: string) => `/api/v1/qcli/events/groups/${encodeURIComponent(group)}/${action}`;
/** A system group needs `confirm=<group>` (the Console sends it in the query once the person typed the name). */
const confirmQuery = (group: string, confirm: boolean) => (confirm ? `?${new URLSearchParams({ confirm: group })}` : '');
/** The query of a Replay all / Discard all call: `confirm` for a system group, `before` on the repeats of one run. */
const batchQuery = (group: string, confirm: boolean, before?: string) => {
  const query = new URLSearchParams();
  if (confirm) query.set('confirm', group);
  if (before) query.set('before', before);
  const text = query.toString();
  return text ? `?${text}` : '';
};

export interface GroupStateChange { group: string; state: GroupState; previous: GroupState; durable: boolean; pauseEffect?: string }
export const pauseGroup = (group: string, confirm = false) => apiFetch<GroupStateChange>(groupUrl(group, 'pause') + confirmQuery(group, confirm), { method: 'POST' });
export const resumeGroup = (group: string, confirm = false) => apiFetch<GroupStateChange>(groupUrl(group, 'resume') + confirmQuery(group, confirm), { method: 'POST' });
export const purgeGroup = (group: string, confirm = false) => apiFetch<{ group: string; purged: number }>(groupUrl(group, 'purge') + confirmQuery(group, confirm), { method: 'POST' });

/**
 * One call of Replay all or Discard all (the server does 500 at a time): `more` says to call again. `before` is the time the run began,
 * which the server answers from the first call on; the repeats send it back so they only handle dead letters that existed then.
 * An older server answers no `before` and is called as before.
 */
export interface DeadBatch { group: string; count: number; more: boolean; before?: string }
export const replayAllDead = (group: string, confirm = false, before?: string) => apiFetch<DeadBatch>(groupUrl(group, 'dead-letters/replay-all') + batchQuery(group, confirm, before), { method: 'POST' });
export const discardAllDead = (group: string, confirm = false, before?: string) => apiFetch<DeadBatch>(groupUrl(group, 'dead-letters/discard-all') + batchQuery(group, confirm, before), { method: 'POST' });

/** An event that waits for its time (`GET /scheduled`). */
export interface ScheduledEvent {
  id: string;
  type: string;
  source: string;
  notBefore: string;
  requestedAt: string;
  correlationId?: string;
  causationId?: string;
  hops: number;
  /** Only for `events:admin` or a caller inside the type's audience. */
  data?: unknown;
}

/** `GET /scheduled` (`events:admin`; `type` is a pattern). 404 or 409 `not_supported` on a server or transport without delayed events. */
export function getScheduledEvents({ page, size, type }: { page: number; size: number; type?: string }): Promise<PagedAnswer<ScheduledEvent>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (type) query.set('type', type);
  return apiFetch<PagedAnswer<ScheduledEvent>>(`/api/v1/qcli/events/scheduled?${query}`);
}

/** The scheduled events (`events:admin`), or `null` where the server has no such route or the transport cannot delay (404, 409 `not_supported`); a 403 is thrown, so the page can show the server's words. */
export async function getScheduledOrNull(params: { page: number; size: number; type?: string }): Promise<PagedAnswer<ScheduledEvent> | null> {
  try {
    return await getScheduledEvents(params);
  } catch (error) {
    if (isNotFound(error) || (error instanceof ApiError && error.status === 409 && errorParts(error).code === 'not_supported')) return null;
    throw error;
  }
}

/** `DELETE /scheduled/<id>` (`events:operate`): 404 `unknown_scheduled` when it was released meanwhile. */
export const cancelScheduled = (id: string) => apiFetch<void>(`/api/v1/qcli/events/scheduled/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** The Console path of a group's page: the subscriber page of the group key. */
export const groupPath = (group: string, from = 'queues') => subscriberPath(group, from);
