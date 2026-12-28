/* eslint-disable @typescript-eslint/no-explicit-any -- request bodies of the fake server are read loosely by the tests */
import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { ActionDefinition, ActionDetail, FlowDefinition, FlowTask, FlowSource, FlowDetail, FlowListItem, FlowRun, FlowRunDetail, FlowRunStep, FlowVersionDetail, StepCatalogEntry } from '../types';
import { CATALOG } from './catalog';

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

/** trigger → check (if) → true: tell (command); every setting filled in. */
export function sampleDefinition(): FlowDefinition {
  return {
    schema: 1,
    nodes: [
      { id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
      { id: 'check', type: 'control.if', name: 'Big order?', config: { condition: 'trigger.input.total > 100' }, position: { x: 0, y: 176 } },
      { id: 'tell', type: 'action.command', config: { command: 'echo hi' }, position: { x: 0, y: 352 } },
    ],
    edges: [{ id: 'e1', from: 'trigger', to: 'check', port: 'out' }, { id: 'e2', from: 'check', to: 'tell', port: 'true' }],
  };
}

export const detailOf = (f: FlowListItem, extra: Partial<FlowDetail> = {}): FlowDetail => ({ ...f, definition: sampleDefinition(), draftRevision: 3, issues: [], ...extra });

/**
 * A stand-in for the YAML reader (it does not parse YAML): reads `name:`, `title:` and `command:` lines, documents split by
 * `---`, and answers canned errors for the words BAD (yaml_syntax at its line, column 3) and UNKNOWN (unknown_key `foo` at its line).
 * NOLAYOUT leaves the `tell` node without a position, LAYOUT gives every node one.
 */
export function yamlResult(text: string): { flows: any[]; errors: any[] } {
  const errors: any[] = [];
  const flows: any[] = [];
  let line = 1;
  for (const doc of text.split(/^---\s*$/m)) {
    const start = line;
    line += doc.split('\n').length;
    if (doc.trim() === '') continue;
    const lineWith = (word: string) => start + Math.max(0, doc.split('\n').findIndex(l => l.includes(word)));
    if (/BAD/.test(doc)) errors.push({ line: lineWith('BAD'), column: 3, code: 'yaml_syntax', message: 'did not find expected key' });
    if (/UNKNOWN/.test(doc)) errors.push({ line: lineWith('UNKNOWN'), column: 1, code: 'unknown_key', field: 'foo', message: 'unknown key foo' });
    const unquote = (v?: string) => v?.replace(/^"(.*)"$/, '$1');
    const name = unquote(/^name:\s*(\S+)/m.exec(doc)?.[1]);
    if (!name) errors.push({ line: start, column: 1, code: 'missing_field', field: 'name', message: 'name is required' });
    if (!name) continue;
    const definition = sampleDefinition();
    definition.nodes[2].config = { command: /^command:\s*(.+)$/m.exec(doc)?.[1] ?? 'echo hi' };
    if (/NOLAYOUT/.test(doc)) delete definition.nodes[2].position;
    if (/LAYOUT/.test(doc) && !/NOLAYOUT/.test(doc)) definition.nodes.forEach((n, i) => (n.position = { x: 40 + i, y: 40 * i }));
    const title = unquote(/^title:\s*(.+)$/m.exec(doc)?.[1]);
    const description = /^description:\s*(.+)$/m.exec(doc)?.[1];
    flows.push({ name, title: title ?? name, ...(description ? { description } : {}), definition, line: start, issues: [] });
  }
  return { flows, errors: errors.length > 0 ? errors : [] };
}

/** The text the stand-in writer makes of a definition. */
export const yamlOf = (name: string, title: string | undefined, definition: FlowDefinition) =>
  `name: ${name}\n${title ? `title: ${title}\n` : ''}command: ${(definition.nodes.find(n => n.id === 'tell')?.config as { command?: string } | undefined)?.command ?? ''}\n`;

/** A version of a flow: its command says which one it is (`echo v<version>`). */
export function versionOf(version: number, extra: Partial<FlowVersionDetail> = {}): FlowVersionDetail {
  const definition = sampleDefinition();
  definition.nodes[2].config = { command: `echo v${version}` };
  return { version, note: `Note ${version}`, publishedAt: `2026-12-${String(10 + version).padStart(2, '0')}T10:00:00Z`, publishedBy: 'alice', definition, ...extra };
}

/** A run of the sample flow (id `run-<n>`). */
export function runOf(id: string, extra: Partial<FlowRun> = {}): FlowRun {
  return {
    id, flowId: 'id-big-orders', flowName: 'big-orders', flowVersion: 1, status: 'completed', correlationId: `corr-${id}`,
    startedBy: { userId: 'u1', userName: 'alice' }, createdAt: '2026-12-24T09:00:00Z', startedAt: '2026-12-24T09:00:01Z', completedAt: '2026-12-24T09:00:03.500Z', ...extra,
  };
}

/** A step row (the node's id is the key; `seq` counts from 1). */
export function stepOf(runId: string, seq: number, nodeId: string, extra: Partial<FlowRunStep> = {}): FlowRunStep {
  return { runId, seq, nodeId, type: nodeId === 'check' ? 'control.if' : 'action.command', status: 'completed', visit: 1, attempt: 1, port: 'out', input: { nodeId }, output: { ok: true }, startedAt: '2026-12-24T09:00:01Z', completedAt: '2026-12-24T09:00:02Z', ...extra };
}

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
  /** `GET /steps` as a response (default: `catalog`). */
  steps?: Response;
  /** The step catalog (default: the built-in types). */
  catalog?: StepCatalogEntry[];
  /** `GET /{id}` by id (default: the list item with the sample definition). */
  details?: Record<string, FlowDetail>;
  /** `PUT /{id}` (default: the detail with the body's definition and the next revision). */
  onPut?: (id: string, body: Record<string, any>) => Response;
  /** `POST /{id}/publish` (default: version 2). */
  onPublish?: (id: string, body: Record<string, any>) => Response;
  /** `POST /{id}/validate` (default: valid). */
  onValidate?: (id: string, body: Record<string, any>) => Response;
  /** `POST /{id}/run` (default: 202 `{ runId: 'run-77' }`). */
  run?: Response;
  /** `GET /` (e.g. a 500). */
  list?: Response;
  /** `GET /{id}/versions` newest first, by flow id (default: every published flow has versions `publishedVersion` … 1). */
  versions?: Record<string, FlowVersionDetail[]>;
  /** `POST /{id}/versions/{n}/restore` (default: the detail with that version's definition and the next revision). */
  onRestore?: (id: string, version: number) => Response;
  /** `GET /sources` (default: none) and `POST /sources/{id}/reload` (default: 200). */
  sources?: FlowSource[];
  onReload?: (id: string) => Response;
  /** `GET /runs` (all flows; filtered by `flow` and `status`, newest first). */
  runs?: FlowRun[];
  /** `GET /runs/{id}` (default: the run of `runs` with the sample definition). */
  runDetails?: Record<string, FlowRunDetail>;
  /** `GET /runs/{id}/steps` by run id. */
  runSteps?: Record<string, FlowRunStep[]>;
  /** `POST /runs/{id}/cancel` and `/retry` (default: 200). */
  onCancel?: (id: string) => Response;
  /** `POST /runs/{id}/debug` (default: 200). */
  onDebug?: (id: string, body: Record<string, any>) => Response;
  onRetry?: (id: string) => Response;
  /** `POST /{id}/run` (default: `run`, else `{ runId: 'run-77' }`). */
  onRun?: (id: string, body: Record<string, any>) => Response;
  /** `GET /api/v1/qcli/events/catalog` items (default: none). */
  events?: { type: string; description?: string; sample?: unknown }[];
  /** Plugin lists the block pickers load (spec 7d); a plugin not given answers 404: `GET /reports`, `/databases`, `/docker/containers`. */
  reports?: { id: string; title: string }[];
  /** `GET /databases` answers `{ databases }`, as the Node server does. */
  databases?: { name: string; dialect: string }[];
  /** The server's choice providers: `GET /api/v1/qcli/choices/{provider}?q=` answers these items (`q` filters on value and label); a provider not given answers 404 `unknown_choice_provider`. */
  choices?: Record<string, { value: string; label?: string; description?: string }[]>;
  containers?: { name: string; image: string }[];
  /** The tasks plugin's lists the step pickers load: `GET /tasks/projects` (`q`), `/tasks/projects/{key}/statuses` and `/labels`, `/tasks/people?project=`; absent: 404. */
  taskProjects?: { key: string; name: string }[];
  taskStatuses?: Record<string, { name: string; category: string }[]>;
  taskLabels?: Record<string, { name: string }[]>;
  taskPeople?: { id: string; name: string }[];
  /** Every tasks route answers 403 (no `tasks:use`). */
  taskDenied?: boolean;
  /** `GET /flows/{id}/webhook` answer, and the one `POST .../webhook/rotate` gives. */
  webhook?: { url: string };
  webhookRotated?: { url: string };
  /** `GET /api/v1/qcli/jobs` items (default: the jobs plugin is absent, 404); `q` searches id and name. */
  jobs?: { id: string; name: string; title?: string; params?: { name: string; type: string; title?: string; required?: boolean; default?: unknown; options?: string[] }[] }[];
  /** Custom actions (spec 7a): `GET/POST /actions`, `GET/PUT/DELETE /actions/{idOrName}`, `POST /actions/{id}/test`, `POST /actions/validate`. */
  actions?: ActionDetail[];
  /** `DELETE /actions/{id}` answers 409 `in_use` naming these flows (by action name) unless `?force=true`. */
  actionUsedBy?: Record<string, string[]>;
  /** `POST /actions/{id}/test` (default: completed with the input echoed). */
  onActionTest?: (id: string, body: Record<string, any>) => Response;
  /** `POST /actions/validate` (default: no issues). */
  onActionValidate?: (definition: ActionDefinition) => Response;
  /** `POST /actions` (default: created as revision 1, origin `ui`) and `PUT /actions/{id}` (default: next revision, 409 `conflict` unless `expectedRevision` is the current one). */
  onActionCreate?: (definition: ActionDefinition) => Response | undefined;
  /** Tasks for people (spec 7c): `GET /tasks` (`status`, `flow`, `run`, `scope`), `/tasks/count`, `/tasks/{id}` and its claim, release, complete, reassign and cancel. */
  tasks?: FlowTask[];
  /** `POST /tasks/{id}/complete` answers 409 `conflict` (somebody was first). */
  taskConflict?: boolean | 'task_closed';
  /** `GET /schema` (default: `{ type: 'object' }`). */
  schema?: Record<string, unknown>;
  /** `POST /yaml/check`: answers instead of `yamlResult` (and can wait; it gets the request's abort signal). */
  onCheck?: (yaml: string, signal?: AbortSignal | null) => Response | Promise<Response> | undefined;
  /** `POST /import` (default: creates every flow of the text with `yamlResult`). */
  onImport?: (body: Record<string, any>) => Response;
}

/** An in-memory flows plugin (the routes the list uses); the calls it got are in `calls`. */
export function flowsServer(options: Options = {}) {
  const flows = [...(options.flows ?? FLOWS)];
  const actions = [...(options.actions ?? [])];
  const tasks = (options.tasks ?? []).map(t => ({ ...t }));
  const calls: Call[] = [];
  const server: FakeServer = (path, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const [pathname, query = ''] = path.split('?');
    const q = new URLSearchParams(query);
    calls.push({ method, path, body });
    const route = pathname.replace('/api/v1/qcli/flows', '');
    const taskRoute = /^\/tasks(?:\/([^/]+))?(?:\/(claim|release|complete|reassign|cancel))?$/.exec(route);
    if (taskRoute) {
      const id = taskRoute[1] ? decodeURIComponent(taskRoute[1]) : undefined;
      if (id === 'count' && method === 'GET') return json({ open: tasks.filter(t => t.status === 'open').length, claimedByMe: tasks.filter(t => t.status === 'open' && t.claimedBy).length });
      if (!id) {
        let list = tasks;
        if (q.get('status')) list = list.filter(t => t.status === q.get('status'));
        if (q.get('flow')) list = list.filter(t => t.flowName.includes(q.get('flow')!) || t.flowId === q.get('flow'));
        if (q.get('run')) list = list.filter(t => t.runId === q.get('run'));
        return json(pageOf(list, q));
      }
      const task = tasks.find(t => t.id === id);
      if (!task) return json({ error: 'not_found', message: 'No such task' }, 404);
      const verb = taskRoute[2];
      if (!verb) return json(task);
      if (verb === 'claim') { task.claimedBy = { id: '1', name: 'root' }; return json(task); }
      if (verb === 'release') { delete task.claimedBy; return json(task); }
      if (verb === 'reassign') { task.actors = body?.actors; return json(task); }
      if (verb === 'cancel') { task.status = 'cancelled'; return json({}); }
      if (options.taskConflict) return json({ error: options.taskConflict === 'task_closed' ? 'task_closed' : 'conflict', message: 'Somebody completed it first' }, 409);
      task.status = 'completed'; task.outcome = body?.outcome; task.values = body?.values; task.comment = body?.comment; task.completedBy = { id: '1', name: 'root' };
      return json(task);
    }
    const actionRoute = /^\/actions(?:\/([^/]+))?(?:\/(test))?$/.exec(route);
    if (actionRoute) {
      const idOrName = actionRoute[1] ? decodeURIComponent(actionRoute[1]) : undefined;
      if (idOrName === 'validate' && method === 'POST') return options.onActionValidate ? options.onActionValidate(body?.definition) : json({ issues: [] });
      const rowOf = (a: ActionDetail) => ({ ...a, type: `custom.${a.name}`, title: a.definition.title, group: a.definition.group, issues: [] });
      if (!idOrName && method === 'GET') {
        const text = (q.get('q') ?? '').toLowerCase();
        const found = actions.filter(a => !text || a.name.includes(text) || (a.definition.title ?? '').toLowerCase().includes(text));
        return json(pageOf(found.map(rowOf), q));
      }
      if (!idOrName && method === 'POST') {
        const definition = body?.definition as ActionDefinition;
        if (actions.some(a => a.name === definition.name)) return json({ error: 'name_taken', message: `An action named ${definition.name} exists` }, 409);
        const custom = options.onActionCreate?.(definition);
        if (custom) return custom;
        const created: ActionDetail = { id: `act-${definition.name}`, name: definition.name, origin: 'ui', revision: 1, definition, updatedAt: '2026-12-25T10:00:00Z' };
        actions.push(created);
        return json(created, 201);
      }
      const found = actions.find(a => a.id === idOrName || a.name === idOrName);
      if (!found) return json({ error: 'not_found', message: 'No such action' }, 404);
      if (actionRoute[2] === 'test' && method === 'POST') return options.onActionTest ? options.onActionTest(found.id, body!) : json({ status: 'completed', output: { echoed: body?.input }, durationMs: 12 });
      if (method === 'GET') return json(found);
      if (method === 'PUT') {
        if (found.origin === 'code') return json({ error: 'code_action', message: 'A code action cannot be changed' }, 409);
        if (body?.expectedRevision !== found.revision) return json({ error: 'conflict', message: 'The action changed', revision: found.revision }, 409);
        found.definition = body?.definition;
        found.revision += 1;
        return json(found);
      }
      if (method === 'DELETE') {
        const users = options.actionUsedBy?.[found.name];
        if (users && users.length > 0 && q.get('force') !== 'true') return json({ error: 'in_use', message: `Used by ${users.join(', ')}`, flows: users }, 409);
        actions.splice(actions.indexOf(found), 1);
        return new Response(null, { status: 204 });
      }
    }
    if (pathname === '/api/v1/qcli/permissions') return json([{ name: 'commands:execute', description: 'Run commands', group: 'Commands', surface: 'cli' }]);
    if (route === '/steps') return options.steps ?? json(options.catalog ?? CATALOG);
    if (route === '' && method === 'GET') {
      if (options.list) return options.list;
      let list = flows;
      const text = q.get('q')?.toLowerCase();
      if (text) list = list.filter(f => f.name.includes(text) || (f.title ?? '').toLowerCase().includes(text));
      if (q.get('enabled')) list = list.filter(f => String(f.enabled) === q.get('enabled'));
      return json(pageOf(list, q));
    }
    if (route === '' && method === 'POST') {
      if (options.takenNames?.includes(body?.name)) return json({ error: 'name_taken', message: `A flow named ${body?.name} exists` }, 409);
      const created = { ...flow(body?.name), id: `id-${body?.name}`, title: body?.title, publishedVersion: 0 };
      flows.push(created);
      return json(created, 201);
    }
    if (route === '/schema') return json(options.schema ?? { type: 'object' });
    if (route === '/yaml/check' && method === 'POST') return options.onCheck?.(body?.yaml, init?.signal) ?? json(yamlResult(body?.yaml ?? ''));
    if (route === '/import' && method === 'POST') {
      if (options.onImport) return options.onImport(body!);
      const result = yamlResult(body?.yaml ?? '');
      if (result.errors.length > 0) return json({ error: 'invalid_yaml', message: 'The text has errors', errors: result.errors }, 400);
      return json({ flows: result.flows.map(f => ({ id: `id-${f.name}`, name: f.name, created: !flows.some(x => x.name === f.name) })) });
    }
    if (route === '/yaml' && method === 'POST') {
      if (body?.definition) return json({ yaml: yamlOf(body.name, body.title, body.definition) });
      return json({ yaml: `name: ${flows.find(f => f.id === body?.ids?.[0])?.name}\nsteps: []\n` });
    }
    if (pathname.startsWith('/api/v1/qcli/tasks/')) {
      if (options.taskDenied) return json({ error: 'forbidden', message: 'tasks:use is required' }, 403);
      if (!options.taskProjects) return json({ error: 'not_found' }, 404);
      const needle = (q.get('q') ?? '').toLowerCase();
      if (pathname === '/api/v1/qcli/tasks/projects') {
        const items = options.taskProjects.filter(p => !needle || `${p.key} ${p.name}`.toLowerCase().includes(needle));
        return json({ items, total: items.length });
      }
      const sub = /^\/api\/v1\/qcli\/tasks\/projects\/([^/]+)\/(statuses|labels)$/.exec(pathname);
      if (sub) {
        const rows = (sub[2] === 'statuses' ? options.taskStatuses?.[sub[1]] : options.taskLabels?.[sub[1]]);
        return rows ? json({ items: rows, total: rows.length }) : json({ error: 'not_found' }, 404);
      }
      if (pathname === '/api/v1/qcli/tasks/people') {
        const items = (options.taskPeople ?? []).filter(p => !needle || p.name.toLowerCase().includes(needle));
        return json({ items, total: items.length });
      }
    }
    const choice = /^\/api\/v1\/qcli\/choices\/([^/]+)$/.exec(pathname);
    if (choice) {
      const rows = options.choices?.[decodeURIComponent(choice[1])];
      if (!rows) return json({ error: 'unknown provider', code: 'unknown_choice_provider' }, 404);
      const needle = (q.get('q') ?? '').toLowerCase();
      const items = rows.filter(r => !needle || `${r.value} ${r.label ?? ''}`.toLowerCase().includes(needle));
      return json({ items, total: items.length });
    }
    if (pathname === '/api/v1/qcli/reports') return options.reports ? json({ items: options.reports, total: options.reports.length }) : json({ error: 'not_found' }, 404);
    if (pathname === '/api/v1/qcli/databases') return options.databases ? json({ databases: options.databases }) : json({ error: 'not_found' }, 404);
    if (pathname === '/api/v1/qcli/docker/containers') return options.containers ? json({ containers: options.containers }) : json({ error: 'not_found' }, 404);
    const hook = /^\/webhook(\/rotate)?$/.exec(route.replace(/^\/[^/]+/, ''));
    if (hook) return hook[1] ? json(options.webhookRotated ?? { url: 'https://x.test/hooks/new' }) : options.webhook ? json(options.webhook) : json({ error: 'not_found' }, 404);
    const jobOne = /^\/api\/v1\/qcli\/jobs\/([^/]+)$/.exec(pathname);
    if (jobOne) {
      const found = options.jobs?.find(j => j.id === decodeURIComponent(jobOne[1]));
      return found ? json(found) : json({ error: 'not_found', message: 'No such job' }, 404);
    }
    if (pathname === '/api/v1/qcli/jobs') {
      if (!options.jobs) return json({ error: 'not_found' }, 404);
      const text = (q.get('q') ?? '').toLowerCase();
      const items = options.jobs.filter(j => j.id.toLowerCase().includes(text) || j.name.toLowerCase().includes(text));
      return json(pageOf(items, q));
    }
    if (pathname === '/api/v1/qcli/events/catalog') {
      const text = q.get('q') ?? '';
      const items = (options.events ?? []).filter(e => e.type.includes(text));
      return json({ items, total: items.length });
    }
    if (route === '/sources' && method === 'GET') return json(options.sources ?? []);
    const reload = /^\/sources\/([^/]+)\/reload$/.exec(route);
    if (reload && method === 'POST') return options.onReload ? options.onReload(decodeURIComponent(reload[1])) : json({});
    if (route === '/runs' && method === 'GET') {
      let list = [...(options.runs ?? [])];
      const flowFilter = q.get('flow');
      if (flowFilter) list = list.filter(r => r.flowId === flowFilter || r.flowName === flowFilter);
      if (q.get('status')) list = list.filter(r => r.status === q.get('status'));
      if (q.get('from')) list = list.filter(r => r.createdAt >= q.get('from')!);
      if (q.get('waitingFor')) list = list.filter(r => q.get('waitingFor')!.split(',').includes(r.waitingFor?.kind ?? ''));
      if (q.get('debug')) list = list.filter(r => !!r.debug === (q.get('debug') === 'true'));
      return json(pageOf(list, q));
    }
    const runRoute = /^\/runs\/([^/]+)(?:\/(steps|cancel|retry|debug))?$/.exec(route);
    if (runRoute) {
      const runId = decodeURIComponent(runRoute[1]);
      const sub = runRoute[2];
      if (sub === 'cancel' && method === 'POST') return options.onCancel ? options.onCancel(runId) : json({});
      if (sub === 'debug' && method === 'POST') return options.onDebug ? options.onDebug(runId, body ?? {}) : json({});
      if (sub === 'retry' && method === 'POST') return options.onRetry ? options.onRetry(runId) : json({});
      if (sub === 'steps') return json(pageOf(options.runSteps?.[runId] ?? [], q));
      const run = options.runDetails?.[runId] ?? (options.runs?.find(r => r.id === runId) ? { ...options.runs.find(r => r.id === runId)!, definition: sampleDefinition() } : undefined);
      return run ? json(run) : json({ error: 'not_found', message: 'No such run' }, 404);
    }
    const versionRoute = /^\/([^/]+)\/versions(?:\/(\d+)(\/restore)?)?$/.exec(route);
    if (versionRoute) {
      const id = decodeURIComponent(versionRoute[1]);
      const target = flows.find(f => f.id === id);
      const all = options.versions?.[id] ?? Array.from({ length: target?.publishedVersion ?? 0 }, (_, i) => versionOf((target?.publishedVersion ?? 0) - i));
      if (!versionRoute[2]) return json(pageOf(all.map(v => ({ version: v.version, note: v.note, publishedAt: v.publishedAt, publishedBy: v.publishedBy })), q));
      const found = all.find(v => v.version === Number(versionRoute[2]));
      if (!found) return json({ error: 'not_found', message: 'No such version' }, 404);
      if (versionRoute[3]) return options.onRestore ? options.onRestore(id, found.version) : json({ ...detailOf(target ?? flow('x')), definition: found.definition, draftRevision: 4 });
      return json(found);
    }
    const one = /^\/([^/]+)$/.exec(route);
    if (one && (method === 'GET' || method === 'PUT')) {
      const id = decodeURIComponent(one[1]);
      const target = flows.find(f => f.id === id);
      const detail = options.details?.[id] ?? (target ? detailOf(target) : undefined);
      if (!detail) return json({ error: 'not_found', message: 'No such flow' }, 404);
      if (method === 'GET') return json(detail);
      if (options.onPut) return options.onPut(id, body!);
      return json({ ...detail, title: body?.title, description: body?.description, definition: body?.definition, hasDraftChanges: true, draftRevision: (body?.expectedRevision ?? 0) + 1 });
    }
    const action = /^\/([^/]+)\/(publish|validate)$/.exec(route);
    if (action && method === 'POST') {
      const id = decodeURIComponent(action[1]);
      if (action[2] === 'publish') return options.onPublish ? options.onPublish(id, body!) : json({ version: 2 });
      return options.onValidate ? options.onValidate(id, body!) : json({ valid: true, issues: [] });
    }
    if (one && method === 'DELETE') {
      if (options.activeRuns && q.get('force') !== 'true') return json({ error: 'has_active_runs', message: '2 runs are active: run-1, run-2' }, 409);
      return new Response(null, { status: 204 });
    }
    const sub = /^\/([^/]+)\/(run|enable|disable|duplicate)$/.exec(route);
    if (sub && method === 'POST') {
      const target = flows.find(f => f.id === decodeURIComponent(sub[1]));
      if (sub[2] === 'run') return options.onRun ? options.onRun(decodeURIComponent(sub[1]), body ?? {}) : options.run ?? json({ runId: 'run-77' }, 202);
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
