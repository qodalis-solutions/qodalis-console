import { describe, expect, it } from 'vitest';
import { buildMap, liveOn, sourcesOf, EVERY_ID, type MapFilters } from './mapModel';
import { CATALOG, SUBSCRIBERS } from './fixtures';

const NONE: MapFilters = { q: '', source: '', kind: '', live: false };
const edgeIds = (m: ReturnType<typeof buildMap>) => m.edges.map(e => e.id);

describe('buildMap', () => {
  const model = buildMap(CATALOG, SUBSCRIBERS, NONE);

  it('has one publisher per source and the types grouped under them, sorted', () => {
    expect(model.publishers.map(p => [p.source, p.types])).toEqual([['cache', 1], ['core', 1], ['jobs', 2], ['payroll', 1], ['store', 1], ['users', 2]]);
    expect(model.types.map(x => x.item.type)).toEqual(['cache:invalidated', 'events:types-changed', 'job:completed', 'job:started', 'payroll:run', 'store:order.created', 'user:created', 'user:deleted']);
  });

  it('joins a publisher to each of its types', () => {
    expect(edgeIds(model)).toContain('p:jobs>t:job:completed');
    expect(edgeIds(model)).toContain('p:jobs>t:job:started');
    expect(edgeIds(model)).not.toContain('p:jobs>t:user:created');
  });

  it('joins an exact subscriber to its type, and a pattern one to every type it matches', () => {
    expect(edgeIds(model)).toContain('t:store:order.created>s:0');
    const job = model.subscribers.find(s => s.subscriber.id === 'j1')!;
    expect(model.edges.filter(e => e.to === job.id).map(e => e.from).sort()).toEqual(['t:job:completed', 't:job:started']);
    const users = model.subscribers.find(s => s.subscriber.group === 'audit.users')!;
    expect(model.edges.filter(e => e.to === users.id)).toHaveLength(2);
  });

  it('draws a `*` subscriber once, joined to the "every event" mark and to no type', () => {
    expect(model.every).toBe(true);
    const star = model.subscribers.filter(s => s.every);
    expect(star).toHaveLength(2);
    for (const s of star) expect(model.edges.filter(e => e.to === s.id).map(e => e.from)).toEqual([EVERY_ID]);
    expect(model.edges.some(e => e.from.startsWith('t:') && star.some(s => s.id === e.to))).toBe(false);
  });

  it('flags the types nobody reacts to (a `*` subscriber does not count) and the subscribers that match no type', () => {
    expect(model.types.filter(x => x.orphan).map(x => x.item.type).sort()).toEqual(['payroll:run']);
    expect(model.types.find(x => x.item.type === 'job:completed')!.reactions).toBe(2);
    const orphans = model.subscribers.filter(s => s.orphan);
    expect(orphans.map(s => s.subscriber.id)).toEqual(['f9']);
    // joined to nothing
    expect(model.edges.some(e => e.to === orphans[0].id)).toBe(false);
    expect(model.subscribers.find(s => s.every)!.orphan).toBe(false);
  });

  it('orders subscribers by the types they join, `*` after them and orphans last', () => {
    const order = model.subscribers.map(s => s.subscriber.id ?? s.subscriber.group ?? s.subscriber.pattern);
    expect(order.indexOf('f9')).toBe(order.length - 1);
    expect(order.indexOf('j1')).toBeLessThan(order.indexOf('f1'));
    expect(order.indexOf('f1')).toBeLessThan(order.indexOf('audit.users'));
    expect(order.indexOf('audit.users')).toBeLessThan(order.indexOf('audit.sink'));
  });

  it('records the nodes at the other end of every line', () => {
    expect(model.neighbors.get('t:job:completed')).toEqual(new Set(['p:jobs', 's:1', 's:2']));
  });

  it('has no "every event" mark without a `*` subscriber', () => {
    expect(buildMap(CATALOG, SUBSCRIBERS.filter(s => s.pattern !== '*'), NONE).every).toBe(false);
  });
});

describe('filters', () => {
  it('kind keeps the subscribers of one kind, and the types stay', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, kind: 'job' });
    expect(m.subscribers.map(s => s.subscriber.id)).toEqual(['j1']);
    expect(m.types).toHaveLength(8);
    expect(m.every).toBe(false);
    // a type is orphan against all subscribers, not the filtered ones
    expect(m.types.find(x => x.item.type === 'user:created')!.orphan).toBe(false);
  });

  it('publisher keeps its types and the subscribers that join them (and `*`), not the others', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, source: 'users' });
    expect(m.types.map(x => x.item.type)).toEqual(['user:created', 'user:deleted']);
    expect(m.publishers.map(p => p.source)).toEqual(['users']);
    expect(m.subscribers.map(s => s.subscriber.group ?? s.subscriber.pattern)).toEqual(['audit.users', 'audit.sink', '*']);
  });

  it('search finds types by name, source and description and keeps what is joined to them', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, q: 'placed' });
    expect(m.types.map(x => x.item.type)).toEqual(['store:order.created']);
    expect(m.subscribers.map(s => s.subscriber.id).filter(Boolean)).toEqual(['f1']);
    expect(m.subscribers.some(s => s.every)).toBe(true);
  });

  it('search finds subscribers by title, group and id and keeps the types they join', () => {
    const byTitle = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, q: 'nightly' });
    expect(byTitle.subscribers.map(s => s.subscriber.id)).toEqual(['j1']);
    expect(byTitle.types.map(x => x.item.type)).toEqual(['job:completed', 'job:started']);
    expect(buildMap(CATALOG, SUBSCRIBERS, { ...NONE, q: 'AUDIT.USERS' }).types.map(x => x.item.type)).toEqual(['user:created', 'user:deleted']);
    expect(buildMap(CATALOG, SUBSCRIBERS, { ...NONE, q: 'f9' }).subscribers.map(s => s.subscriber.id)).toEqual(['f9']);
  });

  it('search that matches nothing leaves nothing', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, q: 'zzz' });
    expect(m.types).toEqual([]);
    expect(m.subscribers).toEqual([]);
  });

  it('"only types somebody reacts to" drops the types nobody reacts to, `*` aside', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, live: true });
    expect(m.types.map(x => x.item.type)).not.toContain('payroll:run');
    expect(m.types).toHaveLength(7);
    expect(m.publishers.map(p => p.source)).toEqual(['cache', 'core', 'jobs', 'store', 'users']);
  });

  it('combines the filters', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { q: 'job', source: 'jobs', kind: 'flow-wait', live: true });
    expect(m.types.map(x => x.item.type)).toEqual(['job:completed']);
    expect(m.subscribers.map(s => s.subscriber.id)).toEqual(['f2']);
  });
});

describe('system subscribers', () => {
  it('are part of the picture by default, joined to the types they react to', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, NONE);
    const sys = m.subscribers.filter(s => s.subscriber.system);
    expect(sys.map(s => s.subscriber.title)).toEqual(expect.arrayContaining(['Reloads custom event types', 'Drops the entries another copy invalidated']));
    expect(edgeIds(m)).toContain('t:cache:invalidated>s:7');
  });
  it('are left out, with the internal types, when system is false', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, { ...NONE, system: false });
    expect(m.subscribers.some(s => s.subscriber.system)).toBe(false);
    expect(m.types.map(x => x.item.type)).not.toContain('events:types-changed');
    expect(m.types.map(x => x.item.type)).toContain('cache:invalidated');
  });
  it('use the subscriber\'s key as the node id when there is one', () => {
    const m = buildMap(CATALOG, SUBSCRIBERS, NONE);
    expect(m.subscribers.some(s => s.id === 's:core:types')).toBe(true);
  });
});

describe('liveOn', () => {
  it('follows the URL, and is on by default only above 40 types', () => {
    expect(liveOn('1', 3)).toBe(true);
    expect(liveOn('0', 500)).toBe(false);
    expect(liveOn(null, 40)).toBe(false);
    expect(liveOn(null, 41)).toBe(true);
  });
});

describe('sourcesOf', () => {
  it('lists each publisher once, sorted', () => {
    expect(sourcesOf(CATALOG)).toEqual(['cache', 'core', 'jobs', 'payroll', 'store', 'users']);
  });
});
