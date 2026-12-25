import type { EventCatalogItem, EventSubscriber } from '../../../api/events';

export const CATALOG: EventCatalogItem[] = [
  { type: 'job:completed', source: 'jobs', description: 'A job run ended' },
  { type: 'job:started', source: 'jobs' },
  { type: 'user:created', source: 'users' },
  { type: 'user:deleted', source: 'users' },
  { type: 'store:order.created', source: 'store', description: 'An order was placed' },
  { type: 'cache:invalidated', source: 'cache' },
  { type: 'payroll:run', source: 'payroll' },
];

export const SUBSCRIBERS: EventSubscriber[] = [
  { kind: 'flow', pattern: 'store:order.created', source: 'flows', id: 'f1', title: 'Notify on order', link: '/flows/f1' },
  { kind: 'flow-wait', pattern: 'job:completed', source: 'flows', id: 'f2', title: 'Report flow', link: '/flows/f2', count: 2 },
  { kind: 'job', pattern: 'job:*', source: 'jobs', id: 'j1', title: 'Nightly cleanup', link: '/jobs/j1' },
  { kind: 'handler', pattern: 'user:*', source: 'core', group: 'audit.users' },
  { kind: 'handler', pattern: '*', source: 'audit', group: 'audit.sink' },
  { kind: 'socket', pattern: '*', source: 'core', count: 3 },
  { kind: 'flow', pattern: 'ghost:thing', source: 'flows', id: 'f9', title: 'Ghost flow', link: '/flows/f9' },
];
