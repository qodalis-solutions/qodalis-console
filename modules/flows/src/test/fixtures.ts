/* eslint-disable @typescript-eslint/no-explicit-any -- request bodies of the fake server are read loosely by the tests */
import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { FlowListItem } from '../types';

/** A flow of the list; every field can be overridden. */
export function flow(name: string, extra: Partial<FlowListItem> = {}): FlowListItem {
  return {
    id: `id-${name}`,
    name,
    title: `Flow ${name}`,
    enabled: true,
    publishedVersion: 1,
    hasDraftChanges: false,
    trigger: { type: 'manual' },
    origin: 'ui',
    updatedAt: '2026-12-20T10:00:00Z',
    ...extra,
  };
}

export const FLOWS: FlowListItem[] = [
  flow('big-orders', { title: 'Tell sales about big orders', description: 'Messages sales when an order is large', trigger: { type: 'event', event: 'store:order.created' }, lastRun: { id: 'r1', status: 'completed', startedAt: '2026-12-24T09:00:00Z' } }),
  flow('nightly-report', { title: 'Nightly report', enabled: false, trigger: { type: 'schedule', cron: '0 2 * * *', timeZone: 'Europe/Berlin' }, lastRun: { id: 'r2', status: 'failed', startedAt: '2026-12-24T02:00:00Z' } }),
  flow('draft-only', { title: 'Not published yet', enabled: false, publishedVersion: 0, trigger: { type: 'manual' } }),
  flow('from-file', { title: 'From a file', origin: 'code', originSource: 'files', originTitle: 'Files', originDetail: 'flows/from-file.flow.yaml', trigger: { type: 'manual' } }),
  flow('gone', { title: 'Gone', origin: 'code', originSource: 'files', originTitle: 'Files', enabled: false, missing: true }),
  flow('edited', { title: 'Edited since publishing', hasDraftChanges: true }),
];

export function pageOf<T>(items: T[], query: URLSearchParams) {
  const size = Number(query.get('size') ?? 20);
  const page = Number(query.get('page') ?? 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length };
}

export interface Call { method: string; path: string; body?: Record<string, any> }

export interface Options {
  flows?: FlowListItem[];
  /** `POST /{id}/duplicate` answers 409 `name_taken` for these names. */
  takenNames?: string[];
  /** `DELETE /{id}` answers 409 `has_active_runs` unless `?force=true`. */
  activeRuns?: boolean;
  /** `GET /steps` (the page's probe; default: an empty catalog). */
  steps?: Response;
  /** `POST /{id}/run` (default: 200 `{ runId: 'run-77' }`). */
  run?: Response;
  /** `GET /` (e.g. a 500). */
  list?: Response;
}

/** An in-memory flows plugin (the routes the list uses); the calls it got are in `calls`. */
export function flowsServer(options: Options = {}) {
  const flows = [...(options.flows ?? FLOWS)];
  const calls: Call[] = [];
  const server: FakeServer = (path, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const [pathname, query = ''] = path.split('?');
    const q = new URLSearchParams(query);
    calls.push({ method, path, body });
    const route = pathname.replace('/api/v1/qcli/flows', '');
    if (route === '/steps') return options.steps ?? json([]);
    if (route === '' && method === 'GET') {
      if (options.list) return options.list;
      let list = flows;
      const text = q.get('q')?.toLowerCase();
      if (text) list = list.filter(f => f.name.includes(text) || (f.title ?? '').toLowerCase().includes(text));
      if (q.get('enabled')) list = list.filter(f => String(f.enabled) === q.get('enabled'));
      return json(pageOf(list, q));
    }
    if (route === '/yaml' && method === 'POST') return json({ yaml: `name: ${flows.find(f => f.id === body?.ids?.[0])?.name}\nsteps: []\n` });
    const one = /^\/([^/]+)$/.exec(route);
    if (one && method === 'DELETE') {
      if (options.activeRuns && q.get('force') !== 'true') return json({ error: 'has_active_runs', message: '2 runs are active: run-1, run-2' }, 409);
      return new Response(null, { status: 204 });
    }
    const sub = /^\/([^/]+)\/(run|enable|disable|duplicate)$/.exec(route);
    if (sub && method === 'POST') {
      const target = flows.find(f => f.id === decodeURIComponent(sub[1]));
      if (sub[2] === 'run') return options.run ?? json({ runId: 'run-77' });
      if (sub[2] === 'duplicate') {
        if (options.takenNames?.includes(body?.name)) return json({ error: 'name_taken', message: `A flow named ${body?.name} exists` }, 409);
        return json({ ...target, id: `id-${body?.name}`, name: body?.name, title: body?.title }, 201);
      }
      return json({ ...target, enabled: sub[2] === 'enable' });
    }
    return json({ error: 'not found' }, 404);
  };
  return { server, calls, flows };
}
