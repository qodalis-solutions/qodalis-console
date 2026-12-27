import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { Activity, Comment, Label, Member, MyWork, Person, Project, Role, Status, Task } from '../types';

export const STATUSES: Status[] = [
  { id: 's-backlog', name: 'Backlog', category: 'todo', position: 0, color: '#94a3b8' },
  { id: 's-todo', name: 'To do', category: 'todo', position: 1, color: '#64748b' },
  { id: 's-doing', name: 'In progress', category: 'active', position: 2, color: '#3b82f6' },
  { id: 's-done', name: 'Done', category: 'done', position: 3, color: '#22c55e' },
];
export const LABELS: Label[] = [{ id: 'l-bug', name: 'bug', color: null }, { id: 'l-docs', name: 'docs', color: null }];
export const PEOPLE: Person[] = [{ id: 'u-ann', name: 'ann' }, { id: 'u-bob', name: 'bob' }, { id: 'u-root', name: 'root' }];

export const task = (n: number, extra: Partial<Task> = {}): Task => {
  const status = extra.status ?? { id: 's-todo', name: 'To do', category: 'todo', color: '#64748b' };
  return {
    id: `t${n}`, ref: `DEMO-${n}`, projectId: 'p1', projectKey: 'DEMO', number: n, title: `Task number ${n}`, status, priority: 'none', reporter: PEOPLE[2], assignees: [], labels: [],
    parentId: null, parentRef: null, subtaskCount: 0, dueAt: null, startAt: null, rank: String.fromCharCode(65 + n), completedAt: null, version: 1, source: null, sourceRef: null,
    createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z', ...extra,
  };
};

export const project = (role: Role = 'admin', extra: Partial<Project> = {}): Project => ({
  id: 'p1', key: 'DEMO', name: 'Demo project', description: 'A demo', private: false, archived: false, archivedAt: null, version: 1, role,
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', taskCount: 4, openCount: 3, ...extra,
});

export interface Options {
  role?: Role;
  archived?: boolean;
  tasks?: Task[];
  projects?: Project[];
  members?: Member[];
  comments?: Comment[];
  activity?: Activity[];
  myWork?: MyWork;
  /** The move route answers with this status and error. */
  moveError?: { status: number; error: string; message?: string };
  /** Refs the bulk route refuses, with the error. */
  bulkFail?: Record<string, { error: string; message: string }>;
  /** PUT /tasks/:ref answers 409 (with the task as someone else changed it). */
  conflict?: Partial<Task>;
  /** The flows plugin's list (`GET /api/v1/qcli/flows?q=`, which the members editor's Flow picker reads); absent: 404 as without the plugin. */
  flows?: { id: string; name: string; title?: string }[];
  /** A route this server does not have answers 404 as Express would. */
  without?: string[];
}

export interface Call {
  method: string;
  path: string;
  body?: unknown;
}

const notFound = () => json({ error: 'not_found', message: 'not found' }, 404);

/** A stateful fake of the tasks plugin's routes (`/api/v1/qcli/tasks`): enough to drive the page. */
export function tasksServer(options: Options = {}) {
  const role = options.role ?? 'admin';
  const state = {
    tasks: (options.tasks ?? [
      task(1, { title: 'Write the welcome page', priority: 'high', rank: 'A', assignees: [PEOPLE[0]], labels: [LABELS[0]], dueAt: '2026-12-31T00:00:00.000Z' }),
      task(2, { title: 'Fix the redirect', rank: 'B' }),
      task(3, { title: 'Plan the release', rank: 'C', status: { id: 's-doing', name: 'In progress', category: 'active', color: '#3b82f6' } }),
      task(4, { title: 'Ship it', rank: 'D', status: { id: 's-done', name: 'Done', category: 'done', color: '#22c55e' }, completedAt: '2026-12-22T10:00:00.000Z' }),
    ]).map(t => ({ ...t, description: t.description ?? `About ${t.title}`, watching: false })),
    projects: options.projects ?? [project(role, { archived: options.archived ?? false })],
    comments: options.comments ?? [],
    members: options.members ?? [{ kind: 'user', subjectId: 'u-ann', name: 'ann', role: 'member' }, { kind: 'user', subjectId: 'u-root', name: 'root', role: 'admin' }],
  };
  const calls: Call[] = [];
  const ref = (path: string) => decodeURIComponent(path.split('/')[2] ?? '');
  const find = (r: string) => state.tasks.find(t => t.ref === r || t.id === r);
  const page = <T,>(items: T[], params: URLSearchParams) => {
    const size = Number(params.get('size') ?? 20);
    const at = Number(params.get('page') ?? 1);
    return { total: items.length, items: items.slice((at - 1) * size, at * size) };
  };

  const server: FakeServer = (full, init) => {
    if (full.startsWith('/api/v1/qcli/flows')) {
      calls.push({ method: init?.method ?? 'GET', path: full });
      if (!options.flows) return notFound();
      const q = (new URLSearchParams(full.split('?')[1] ?? '').get('q') ?? '').toLowerCase();
      const items = options.flows.filter(f => !q || `${f.name} ${f.title ?? ''}`.toLowerCase().includes(q));
      return json({ items, total: items.length });
    }
    const [path, query = ''] = full.replace('/api/v1/qcli/tasks', '').split('?');
    const params = new URLSearchParams(query);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: full, ...(body ? { body } : {}) });
    if (options.without?.some(w => path.startsWith(w))) return new Response('<html><body>Cannot ' + method + ' ' + path + '</body></html>', { status: 404, headers: { 'Content-Type': 'text/html' } });

    if (path === '/projects' && method === 'GET') return json(page(state.projects, params));
    if (path === '/projects' && method === 'POST') return json({ ...project('admin'), key: body.key, name: body.name }, 201);
    if (/^\/projects\/DEMO$/.test(path) && method === 'GET') return json({ ...state.projects[0], statuses: STATUSES, labels: LABELS });
    if (/^\/projects\/DEMO$/.test(path) && method === 'PUT') return json({ ...state.projects[0], ...body, version: state.projects[0].version + 1 });
    if (/^\/projects\/DEMO\/members$/.test(path)) return method === 'GET' ? json({ items: state.members, total: state.members.length }) : json({ items: body.members, total: body.members.length });
    if (/^\/projects\/DEMO\/statuses$/.test(path)) return json({ items: STATUSES, total: STATUSES.length });
    if (/^\/projects\/DEMO\/statuses\/order$/.test(path)) return json({ items: body.ids.map((id: string, i: number) => ({ ...STATUSES.find(s => s.id === id)!, position: i })), total: body.ids.length });
    if (/^\/projects\/DEMO\/labels$/.test(path)) return json({ items: LABELS, total: LABELS.length });
    if (/^\/projects\/DEMO\/board$/.test(path)) {
      return json({
        project: { id: 'p1', key: 'DEMO', name: 'Demo project', archived: state.projects[0].archived, version: 1 },
        statuses: STATUSES.map(s => {
          const items = state.tasks.filter(t => t.status.id === s.id).sort((a, b) => (a.rank < b.rank ? -1 : 1));
          return { ...s, total: items.length, items };
        }),
      });
    }
    if (/^\/projects\/DEMO\/board\/[^/]+$/.test(path)) {
      const id = path.split('/')[4];
      return json(page(state.tasks.filter(t => t.status.id === id).sort((a, b) => (a.rank < b.rank ? -1 : 1)), params));
    }
    if (path === '/people') {
      const q = (params.get('q') ?? '').toLowerCase();
      return json(page(PEOPLE.filter(p => p.name.includes(q)), params));
    }
    if (path === '/my-work') {
      if (options.myWork) {
        const kind = params.get('kind');
        return json({ ...options.myWork, items: kind ? options.myWork.items.filter(i => i.kind === kind) : options.myWork.items });
      }
      return json({ total: 0, totals: { assigned: 0, due: 0, mentioned: 0, watching: 0 }, unavailable: [], items: [] });
    }
    if (path === '/my-work/count') {
      const { totals = {}, unavailable = [] } = options.myWork ?? {};
      return json({ total: Object.values(totals).reduce((sum, n) => sum + n, 0), totals, unavailable });
    }
    if (path === '/my-work/mentions/read') return json({ ok: true });
    if (path === '/tasks' && method === 'GET') {
      let rows = [...state.tasks];
      const q = params.get('q');
      if (q) rows = rows.filter(t => t.title.toLowerCase().includes(q.toLowerCase()) || t.ref === q);
      const priority = params.get('priority');
      if (priority) rows = rows.filter(t => t.priority === priority);
      const parent = params.get('parent');
      if (parent) rows = rows.filter(t => t.parentRef === parent);
      return json(page(rows, params));
    }
    if (path === '/tasks' && method === 'POST') {
      const created = { ...task(state.tasks.length + 1, { title: body.title }), description: body.description ?? '', watching: false };
      state.tasks.push(created);
      return json(created, 201);
    }
    if (path === '/tasks/bulk') {
      const results = (body.refs as string[]).map(r => {
        const fail = options.bulkFail?.[r];
        if (fail) return { ref: r, ok: false, ...fail };
        const t = find(r)!;
        if (body.set.priority) t.priority = body.set.priority;
        return { ref: r, ok: true, task: t };
      });
      return json({ results, succeeded: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length });
    }
    if (/^\/tasks\/[^/]+$/.test(path)) {
      const t = find(ref(path));
      if (!t) return notFound();
      if (method === 'GET') return json(t);
      if (method === 'PUT') {
        if (options.conflict || body.expectedVersion !== t.version) return json({ error: 'conflict', message: 'it was changed by someone else', task: { ...t, ...(options.conflict ?? {}), version: t.version + 1 } }, 409);
        const patch = { ...body };
        delete patch.expectedVersion;
        Object.assign(t, patch, { version: t.version + 1 });
        if (patch.statusId) t.status = STATUSES.find(s => s.id === patch.statusId)!;
        return json(t);
      }
      if (method === 'DELETE') {
        state.tasks.splice(state.tasks.indexOf(t), 1);
        return new Response(null, { status: 204 });
      }
    }
    if (/^\/tasks\/[^/]+\/move$/.test(path)) {
      const t = find(ref(path));
      if (!t) return notFound();
      if (options.moveError) return json({ error: options.moveError.error, message: options.moveError.message ?? options.moveError.error }, options.moveError.status);
      const to = STATUSES.find(s => s.id === body.statusId)!;
      t.status = to;
      t.version += 1;
      t.rank = body.before ? `${find(body.before)?.rank ?? 'M'}-` : body.after ? `${find(body.after)?.rank ?? 'M'}+` : 'Z';
      return json(t);
    }
    if (/^\/tasks\/[^/]+\/comments$/.test(path)) {
      if (method === 'GET') return json({ items: state.comments, total: state.comments.length });
      const c: Comment = { id: `c${state.comments.length + 1}`, taskId: 't1', author: PEOPLE[2], body: body.body, editedAt: null, deletedAt: null, createdAt: '2026-12-26T10:00:00.000Z', updatedAt: '2026-12-26T10:00:00.000Z' };
      state.comments.push(c);
      return json(c, 201);
    }
    if (/^\/tasks\/[^/]+\/activity$/.test(path)) return json({ items: options.activity ?? [], total: (options.activity ?? []).length });
    if (/^\/tasks\/[^/]+\/watch$/.test(path)) return json({ watching: method === 'PUT' });
    return notFound();
  };
  return { server, calls, state };
}
