/* eslint-disable @typescript-eslint/no-explicit-any -- request bodies of the fake server are read loosely by the tests */
import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { ReportChartData } from '@qodalis/console-kit';
import type { DefinitionSource, ReportDefinition, ReportRun, ReportsCapabilities, ReportSummary, RunSummary, Schedule } from '../api';

export const CAPS: ReportsCapabilities = {
  queuedFormats: [],
  timeoutSeconds: 60,
  formats: [{ format: 'csv', title: 'CSV', contentType: 'text/csv' }, { format: 'xlsx', title: 'Excel' }, { format: 'pdf', title: 'PDF' }],
  schedules: true,
  delivery: ['messaging', 'hook'],
  builder: true,
  attachments: true,
};

export const SALES: ReportDefinition = {
  id: 'sales',
  title: 'Sales',
  description: 'Revenue and sign-ups',
  category: 'Sales',
  icon: '💶',
  origin: 'ui',
  version: 3,
  favorite: false,
  parameters: [
    { key: 'range', label: 'Period', type: 'dateRange', default: 'last-30-days', required: true },
    { key: 'plan', label: 'Plan', type: 'enum', options: [{ value: 'free', label: 'Free' }, { value: 'pro', label: 'Pro' }] },
    { key: 'countries', label: 'Countries', type: 'multiEnum', options: [{ value: 'MD', label: 'Moldova' }, { value: 'RO', label: 'Romania' }] },
    { key: 'limit', label: 'Limit', type: 'integer', min: 1, max: 100 },
    { key: 'vat', label: 'Include VAT', type: 'boolean' },
  ],
  datasets: [
    { id: 'daily', source: { provider: 'data-explorer', source: 'main', query: 'SELECT day, revenue, signups FROM daily WHERE day >= @range_from AND day < @range_to' } },
    { id: 'plans', source: { provider: 'code', source: 'sales.plans' } },
  ],
  blocks: [
    { id: 'revenue', type: 'stat', width: 3, title: 'Revenue', dataset: 'daily', value: 'revenue', aggregate: 'sum', compare: 'previous-period', format: 'currency' },
    { id: 'signups', type: 'chart', width: 6, title: 'Sign-ups per day', dataset: 'daily', chart: { kind: 'line', x: 'day', series: [{ column: 'signups', aggregate: 'sum' }], bucket: 'day' } },
    { id: 'mix', type: 'chart', width: 3, title: 'Plan mix', dataset: 'plans', chart: { kind: 'donut', x: 'plan', series: [{ column: 'n' }] } },
    { id: 'rows', type: 'table', width: 12, title: 'Daily numbers', dataset: 'daily', totals: ['revenue'] },
    { id: 'note', type: 'text', width: 12, markdown: 'Period: {{ params.range }}' },
  ],
};

export const CODE_REPORT: ReportDefinition = { ...SALES, id: 'ratebell.users', title: 'Users', origin: 'code', version: 1, category: 'RateBell', blocks: SALES.blocks.slice(0, 1), datasets: SALES.datasets.slice(0, 1) };

export const PROVIDERS = [{ id: 'data-explorer', title: 'Data explorer' }, { id: 'code', title: 'Code' }, { id: 'http', title: 'HTTP' }];

const caps = (query: boolean, builder: boolean, extra: Record<string, unknown> = {}) => ({ query, builder, schema: query, parameters: false, ...extra });

/** `GET /reports/sources` of a current server: items of every provider. */
export const SOURCES = [
  { provider: 'data-explorer', id: 'main', title: 'main', description: 'Main database', language: 'sql', dialect: 'postgres', capabilities: caps(true, true) },
  { provider: 'data-explorer', id: 'legacy', title: 'legacy', language: 'sql', capabilities: caps(true, false) },
  { provider: 'http', id: 'rates', title: 'Rates API', description: 'Exchange rates', language: 'jsonpath', capabilities: caps(true, false, { schema: false }) },
  {
    provider: 'code', id: 'sales.plans', title: 'Plan mix', description: 'Users per plan, computed in code',
    capabilities: { query: false, builder: false, schema: false, parameters: true, params: [{ key: 'range', label: 'Period', type: 'dateRange' }, { key: 'region', label: 'Region', type: 'string' }] },
  },
];

const LINE: ReportChartData = { kind: 'line', xType: 'date', categories: ['2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z', '2026-03-03T00:00:00Z'], series: [{ key: 'signups', label: 'Sign-ups', values: [4, 9, 6] }] };
const DONUT: ReportChartData = { kind: 'donut', xType: 'category', categories: ['free', 'pro'], series: [{ key: 'n', label: 'Users', values: [70, 30] }], total: 100 };

export function runOf(def: ReportDefinition, params: Record<string, unknown>, failDatasets: string[] = [], id = 'run-1'): ReportRun {
  const failed = (d: string) => failDatasets.includes(d);
  return {
    id, reportId: def.id, reportVersion: def.version ?? 1, reportTitle: def.title, params, timeZone: 'UTC', status: failDatasets.length ? 'partial' : 'completed',
    startedAt: '2026-03-04T10:00:00Z', duration: 120, user: 'root', trigger: 'manual',
    datasets: Object.fromEntries(def.datasets.map(d => [d.id, failed(d.id)
      ? { columns: [], rows: [], rowCount: 0, truncated: false, error: { code: 'timeout', message: `${d.id} timed out` } }
      : d.id === 'daily'
        ? {
            columns: [{ key: 'day', label: 'Day', type: 'date' }, { key: 'revenue', label: 'Revenue', type: 'number', format: 'currency', currency: 'EUR' }, { key: 'signups', label: 'Sign-ups', type: 'integer' }],
            rows: [['2026-03-01', 100, 4], ['2026-03-02', 250.5, 9], ['2026-03-03', 80, 6]], rowCount: 3, truncated: false,
          }
        : { columns: [{ key: 'plan', type: 'string' }, { key: 'n', type: 'integer' }], rows: [['free', 70], ['pro', 30]], rowCount: 2, truncated: false }])),
    charts: { ...(failed('daily') ? {} : { signups: LINE }), ...(failed('plans') ? {} : { mix: DONUT }) },
    stats: failed('daily') ? {} : { revenue: { value: 430.5, previous: 350, change: 0.23, sparkline: [100, 250.5, 80] } },
    texts: { note: 'Period: last 30 days' },
    files: [],
  };
}

export function summary(id: string, extra: Partial<ReportSummary> = {}): ReportSummary {
  return { id, title: `Report ${id}`, description: `About ${id}`, category: 'Ops', origin: 'ui', version: 1, updatedAt: '2026-03-01T10:00:00Z', favorite: false, ...extra };
}

export const SCHEDULE: Schedule = {
  id: 's1', reportId: 'sales', name: 'Weekly sales', cron: '0 8 * * 1', timeZone: 'Europe/Chisinau', params: { range: 'last-7-days' }, formats: ['pdf'],
  delivery: { kind: 'messaging', channel: 'email', to: ['owner@example.com'], attach: true }, enabled: true, lastRunAt: '2026-03-02T08:00:00Z', lastRunId: 'run-9', lastStatus: 'completed',
};

export function pageOf<T>(items: T[], query: URLSearchParams) {
  const size = Number(query.get('size') ?? 25);
  const page = Number(query.get('page') ?? 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length };
}

export interface Call { method: string; path: string; body?: Record<string, any> }

export interface Options {
  caps?: Partial<ReportsCapabilities>;
  reports?: ReportSummary[];
  definitions?: ReportDefinition[];
  failDatasets?: string[];
  runs?: RunSummary[];
  schedules?: Schedule[];
  onPut?: (id: string, body: Record<string, any>) => Response;
  onPost?: (body: Record<string, any>) => Response;
  onImport?: (body: Record<string, any>) => Response;
  preview?: (body: Record<string, any>) => Response;
  /** `GET /reports/sources` (default: the new shape, `{ provider, ...info }`). */
  sources?: unknown;
  /** `GET /reports/definition-sources` (absent: a 404 of an older server). */
  definitionSources?: DefinitionSource[];
  /** `GET /reports/providers` (a Response, e.g. a 404 of an older server). */
  providers?: unknown;
  schema?: unknown;
  /** The server's choice providers (`GET /api/v1/qcli/choices/{provider}?q=`); one not given answers 404. */
  choices?: Record<string, { value: string; label?: string }[]>;
  compile?: { query?: string; sql?: string; language?: string; parameters: unknown } | Response;
  export?: Response | (() => Response);
  /** `POST .../run-now` (default: 200 `{ started: true }`). */
  runNow?: Response;
  /** `GET /reports/runs/{runId}`: the status for the n-th poll of that run (1-based). */
  runStatus?: (runId: string, poll: number) => Response;
  /** Changes the run served by `POST /run` (e.g. the columns or rows of a dataset). */
  runEdit?: (run: ReportRun) => ReportRun;
}

/** An in-memory reports plugin: the calls it got are in `calls`. */
export function reportsServer(options: Options = {}) {
  const definitions = options.definitions ?? [SALES, CODE_REPORT];
  const reports = options.reports ?? definitions.map(d => summary(d.id, { title: d.title, origin: d.origin, category: d.category }));
  const calls: Call[] = [];
  const polls: Record<string, number> = {};
  const schedules = [...(options.schedules ?? [SCHEDULE])];
  const server: FakeServer = (path, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const [pathname, query = ''] = path.split('?');
    const q = new URLSearchParams(query);
    calls.push({ method, path, body });
    const choice = /^\/api\/v1\/qcli\/choices\/([^/]+)$/.exec(pathname);
    if (choice) {
      const rows = options.choices?.[decodeURIComponent(choice[1])];
      if (!rows) return json({ error: 'unknown provider', code: 'unknown_choice_provider' }, 404);
      return json({ items: rows, total: rows.length });
    }
    if (pathname === '/api/v1/qcli/capabilities') return json({ reports: { ...CAPS, ...options.caps } });
    const route = pathname.replace('/api/v1/qcli/reports', '');
    if (pathname.startsWith('/files/')) return new Response('%PDF', { headers: { 'Content-Disposition': `attachment; filename="${pathname.slice(7)}"` } });
    const status = /^\/runs\/([^/]+)$/.exec(route);
    if (status && options.runStatus) {
      const runId = decodeURIComponent(status[1]);
      polls[runId] = (polls[runId] ?? 0) + 1;
      return options.runStatus(runId, polls[runId]);
    }
    if (route === '/definition-sources' && options.definitionSources) return json(options.definitionSources);
    const reload = /^\/definition-sources\/([^/]+)\/reload$/.exec(route);
    if (reload && options.definitionSources) return json({ id: decodeURIComponent(reload[1]) });
    if (route === '/categories') return json(['Ops', 'Sales']);
    if (route === '/providers') return options.providers instanceof Response ? options.providers : json(options.providers ?? PROVIDERS);
    if (route === '/sources') return json(options.sources ?? SOURCES);
    const schema = /^\/sources\/([^/]+)\/([^/]+)\/schema$/.exec(route);
    if (schema) return json(options.schema ?? { source: schema[2], tables: [{ name: 'users', type: 'table', columns: [{ name: 'id', type: 'integer' }, { name: 'created_at', type: 'timestamp' }, { name: 'plan', type: 'text' }] }, { name: 'orders', type: 'table', columns: [{ name: 'id', type: 'integer' }, { name: 'user_id', type: 'integer' }, { name: 'total', type: 'numeric' }] }] });
    if (route === '/compile') return options.compile instanceof Response ? options.compile : json(options.compile ?? { query: 'SELECT "t0"."plan", COUNT(*) AS "count" FROM "users" AS "t0" WHERE "t0"."plan" = @p0 GROUP BY "t0"."plan"', language: 'sql', parameters: { p0: 'pro' } });
    if (route === '/preview') {
      if (options.preview) return options.preview(body!);
      const def = body!.definition as ReportDefinition;
      return json(runOf(def, body!.params, options.failDatasets, 'preview'));
    }
    if (route === '/import') return options.onImport ? options.onImport(body!) : json(body!.definition, 201);
    if (route === '' && method === 'GET') {
      let list = reports;
      const text = q.get('q')?.toLowerCase();
      if (text) list = list.filter(r => r.title.toLowerCase().includes(text));
      if (q.get('category')) list = list.filter(r => r.category === q.get('category'));
      if (q.get('origin')) list = list.filter(r => r.origin === q.get('origin') || r.originSource === q.get('origin'));
      if (q.get('favorite') === 'true') list = list.filter(r => r.favorite);
      return json(pageOf(list, q));
    }
    if (route === '' && method === 'POST') return options.onPost ? options.onPost(body!) : json({ ...body, version: 1, origin: 'ui' }, 201);
    const one = /^\/([^/]+)$/.exec(route);
    if (one) {
      const id = decodeURIComponent(one[1]);
      const def = definitions.find(d => d.id === id);
      if (method === 'GET') return def ? json(def) : json({ error: 'not found', code: 'not_found' }, 404);
      if (method === 'PUT') return options.onPut ? options.onPut(id, body!) : json({ ...body, version: (body!.version ?? 1) + 1 });
      if (method === 'DELETE') return new Response(null, { status: 204 });
    }
    const sub = /^\/([^/]+)\/(.+)$/.exec(route);
    if (sub) {
      const id = decodeURIComponent(sub[1]);
      const def = definitions.find(d => d.id === id);
      const rest = sub[2];
      if (rest === 'run') return json(options.runEdit ? options.runEdit(runOf(def!, body!.params, options.failDatasets)) : runOf(def!, body!.params, options.failDatasets));
      if (rest === 'export') return (typeof options.export === 'function' ? options.export() : options.export) ?? new Response('a,b\n1,2', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="${id}-2026-03-04-1000.csv"; filename*=UTF-8''${id}-2026-03-04-1000.csv` } });
      if (rest === 'duplicate') return json({ ...def, id: `${id}-copy`, title: `${def!.title} (copy)`, origin: 'ui', version: 1 }, 201);
      if (rest === 'favorite') return new Response(null, { status: 204 });
      if (rest === 'runs') return json(pageOf(options.runs ?? [{ ...runOf(def!, {}, [], 'run-2'), rowsKept: true } as RunSummary, { ...runOf(def!, {}, [], 'run-1'), rowsKept: false } as RunSummary].map(r => ({ id: r.id, reportId: r.reportId, reportVersion: r.reportVersion, reportTitle: r.reportTitle, params: r.params, timeZone: r.timeZone, status: r.status, startedAt: r.startedAt, duration: r.duration, user: r.user, trigger: r.trigger, files: r.files, rowsKept: r.rowsKept })), q));
      const run = /^runs\/([^/]+)$/.exec(rest);
      if (run) return json({ ...runOf(def!, { range: 'last-7-days' }, [], run[1]), rowsKept: run[1] === 'run-2' });
      if (/^runs\/[^/]+\/export$/.test(rest)) return new Response('x', { headers: { 'Content-Disposition': 'attachment; filename="run.csv"' } });
      if (rest === 'schedules' && method === 'GET') return json(pageOf(schedules, q));
      if (rest === 'schedules' && method === 'POST') return json({ ...body, id: 's2', reportId: id }, 201);
      const sched = /^schedules\/([^/]+)(\/run-now)?$/.exec(rest);
      if (sched?.[2]) return options.runNow ?? json({ started: true });
      if (sched && method === 'PUT') return json({ ...body, id: sched[1], reportId: id });
      if (sched && method === 'DELETE') return new Response(null, { status: 204 });
    }
    return json({ error: 'not found', code: 'not_found' }, 404);
  };
  return { server, calls };
}
