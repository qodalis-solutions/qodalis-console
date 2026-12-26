import type { EventCatalogItem, EventSubscriber, SubscriberKind } from '../../../api/events';
import { matchesServerPattern } from '../../../context/WebSocketContext';

export interface MapFilters {
  /** Search text: matches types (name, source, description) and subscribers (pattern, title, id, source, group). */
  q: string;
  /** One publisher (the catalog's `source`); empty: all. */
  source: string;
  /** One subscriber kind; empty: all. */
  kind: SubscriberKind | '';
  /** Only the types somebody reacts to. */
  live: boolean;
  /** `false`: the server's own subscribers and internal event types are left out (`msystem=0`). Default: shown. */
  system?: boolean;
  /** The map of one type (its page): a `*` subscriber is joined to the type itself, not to the "every event" mark. */
  single?: boolean;
}

/** More types than this and "only types somebody reacts to" is on unless the person turned it off. */
export const LIVE_DEFAULT_ABOVE = 40;

export const EVERY_ID = 'every';
export const publisherId = (source: string) => `p:${source}`;
export const typeId = (type: string) => `t:${type}`;
export const subscriberId = (index: number, key?: string) => `s:${key ?? index}`;

export interface PublisherNode { id: string; source: string; types: number }
export interface TypeNode { id: string; item: EventCatalogItem; /** Subscribers (not counting `*`) whose pattern matches it, among all of them. */ reactions: number; /** Nobody (but a `*` subscriber) reacts to it. */ orphan: boolean }
export interface SubscriberNode {
  id: string;
  subscriber: EventSubscriber;
  /** The pattern of the subscriber is `*`: it is joined to the "every event" mark, not to each type. */
  every: boolean;
  /** Its pattern matches no declared type. */
  orphan: boolean;
}
export interface MapEdge { id: string; from: string; to: string }

export interface MapModel {
  publishers: PublisherNode[];
  types: TypeNode[];
  subscribers: SubscriberNode[];
  /** Whether the "every event" mark is drawn (a `*` subscriber is visible). */
  every: boolean;
  edges: MapEdge[];
  /** Node id → the nodes at the other end of its lines. */
  neighbors: Map<string, Set<string>>;
}

const lower = (s: string | undefined) => (s ?? '').toLowerCase();
const typeMatchesText = (t: EventCatalogItem, q: string) => [t.type, t.source, t.description].some(v => lower(v).includes(q));
const subMatchesText = (s: EventSubscriber, q: string) => [s.pattern, s.title, s.id, s.source, s.group].some(v => lower(v).includes(q));

/** Whether the "only types somebody reacts to" switch is on: the URL's choice, or on by default for a big catalog. */
export const liveOn = (param: string | null, typeCount: number) => (param === '1' ? true : param === '0' ? false : typeCount > LIVE_DEFAULT_ABOVE);

/**
 * What the map shows: types (grouped by publisher), subscribers and the lines between them, after the filters.
 * Order of the filters: kind, publisher, search, then "only types somebody reacts to". A type is orphan, and a
 * subscriber is orphan, against the whole catalog and every subscriber, never against what the filters left.
 */
export function buildMap(catalog: readonly EventCatalogItem[], all: readonly EventSubscriber[], filters: MapFilters): MapModel {
  const reacting = new Map<string, number>();
  for (const t of catalog) reacting.set(t.type, all.filter(s => s.pattern !== '*' && matchesServerPattern(s.pattern, t.type)).length);
  const declared = (s: EventSubscriber) => catalog.some(t => matchesServerPattern(s.pattern, t.type));

  const hideSystem = filters.system === false;
  let types = catalog.filter(t => (!filters.source || (t.source ?? '') === filters.source) && !(hideSystem && t.audience === 'internal'));
  let subs = all.map((subscriber, i) => ({ subscriber, i })).filter(({ subscriber }) => (!filters.kind || subscriber.kind === filters.kind) && !(hideSystem && subscriber.system));
  // A publisher keeps the subscribers that match one of its types (and the `*` ones); the others are not about it
  if (filters.source) subs = subs.filter(({ subscriber: s }) => s.pattern === '*' || types.some(t => matchesServerPattern(s.pattern, t.type)));

  const q = filters.q.trim().toLowerCase();
  if (q) {
    const textTypes = new Set(types.filter(t => typeMatchesText(t, q)).map(t => t.type));
    const textSubs = new Set(subs.filter(({ subscriber }) => subMatchesText(subscriber, q)).map(({ i }) => i));
    const keptTypes = types.filter(t => textTypes.has(t.type) || subs.some(({ subscriber, i }) => textSubs.has(i) && matchesServerPattern(subscriber.pattern, t.type)));
    subs = subs.filter(({ subscriber, i }) => textSubs.has(i) || keptTypes.some(t => textTypes.has(t.type) && matchesServerPattern(subscriber.pattern, t.type)));
    types = keptTypes;
  }
  if (filters.live) types = types.filter(t => subs.some(({ subscriber }) => subscriber.pattern !== '*' && matchesServerPattern(subscriber.pattern, t.type)));

  types = [...types].sort((a, b) => (a.source ?? '').localeCompare(b.source ?? '') || a.type.localeCompare(b.type));
  const typeIndex = new Map(types.map((t, i) => [t.type, i]));

  // Subscribers in the order of the types they join (so lines cross little); `*` last, orphans after the rest
  const rank = (s: EventSubscriber): number => {
    if (s.pattern === '*') return Number.MAX_SAFE_INTEGER - 1;
    const hits = types.filter(t => matchesServerPattern(s.pattern, t.type)).map(t => typeIndex.get(t.type)!);
    return hits.length === 0 ? Number.MAX_SAFE_INTEGER : hits.reduce((a, b) => a + b, 0) / hits.length;
  };
  const subscribers: SubscriberNode[] = subs
    .map(({ subscriber, i }) => ({ node: { id: subscriberId(i, subscriber.key), subscriber, every: subscriber.pattern === '*' && !filters.single, orphan: subscriber.pattern !== '*' && !declared(subscriber) }, rank: rank(subscriber), i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(x => x.node);

  const typeNodes: TypeNode[] = types.map(item => { const n = reacting.get(item.type) ?? 0; return { id: typeId(item.type), item, reactions: n, orphan: n === 0 }; });
  const sources = [...new Set(types.map(t => t.source ?? ''))];
  const publishers: PublisherNode[] = sources.map(source => ({ id: publisherId(source), source, types: types.filter(t => (t.source ?? '') === source).length }));
  const every = subscribers.some(s => s.every);

  const edges: MapEdge[] = [];
  for (const t of types) edges.push({ id: `${publisherId(t.source ?? '')}>${typeId(t.type)}`, from: publisherId(t.source ?? ''), to: typeId(t.type) });
  for (const s of subscribers) {
    if (s.every) edges.push({ id: `${EVERY_ID}>${s.id}`, from: EVERY_ID, to: s.id });
    else for (const t of types) if (matchesServerPattern(s.subscriber.pattern, t.type)) edges.push({ id: `${typeId(t.type)}>${s.id}`, from: typeId(t.type), to: s.id });
  }
  const neighbors = new Map<string, Set<string>>();
  const link = (a: string, b: string) => { (neighbors.get(a) ?? neighbors.set(a, new Set()).get(a)!).add(b); };
  for (const e of edges) { link(e.from, e.to); link(e.to, e.from); }
  return { publishers, types: typeNodes, subscribers, every, edges, neighbors };
}

/** The distinct publishers (`source`) of a catalog, sorted. */
export const sourcesOf = (catalog: readonly EventCatalogItem[]) => [...new Set(catalog.map(t => t.source ?? ''))].sort((a, b) => a.localeCompare(b));
