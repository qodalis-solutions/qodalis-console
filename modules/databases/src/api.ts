import { pageOrSlice } from '@qodalis/console-kit';

/** The databases plugin's API (`/api/v1/qcli/databases`), the same on the three servers. */
export const API = '/api/v1/qcli/databases';

export type MigrationStatus = 'applied' | 'pending' | 'changed' | 'missing' | 'failed';

export interface RunSummary {
  id: string;
  direction: 'up' | 'down';
  status: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt?: string;
  trigger: string;
  actor?: string;
  error?: string;
}

export interface DatabaseSummary {
  name: string;
  dialect: string;
  sources: string[];
  applied: number;
  pending: number;
  problems: number;
  lastRun?: RunSummary;
  sizeBytes?: number;
  error?: string;
}

/** `GET /:db/stats`: counters are cumulative since the server started (two samples give rates). */
export interface DatabaseStats {
  name: string;
  dialect: string;
  collectedAt: string;
  server?: { version?: string; startedAt?: string; uptimeSeconds?: number };
  size?: { bytes?: number; dataBytes?: number; indexBytes?: number; logBytes?: number };
  connections?: { active?: number; open?: number; max?: number };
  counters?: { queries?: number; transactions?: number; commits?: number; rollbacks?: number; rowsRead?: number; rowsWritten?: number };
  countersScope?: 'database' | 'server';
  cacheHitRatio?: number;
  tables?: Array<{ schema?: string; name: string; rows?: number; bytes?: number }>;
  unavailable: Array<{ metric: string; error: string }>;
}

export interface MigrationState {
  source: string;
  id: string;
  name: string;
  status: MigrationStatus;
  appliedAt?: string;
  durationMs?: number;
  appliedBy?: string;
  hasDown: boolean;
}

export interface DatabaseDetail {
  name: string;
  dialect: string;
  sources: string[];
  migrations: MigrationState[];
}

export interface Run extends RunSummary {
  target?: string;
  applied: Array<{ source: string; id: string; name: string; durationMs: number }>;
  failed?: { source: string; id: string };
}

export interface RunsPage {
  items: Run[];
  total: number;
}

export const enc = encodeURIComponent;

export const MIGRATION_STATUSES: readonly MigrationStatus[] = ['applied', 'pending', 'changed', 'missing', 'failed'];

/** One page of a database's migrations, with what the server says of the database itself. */
export interface MigrationsPage {
  name: string;
  dialect: string;
  sources: string[];
  items: MigrationState[];
  total: number;
}

/** What `getMigrationsPage` asks: `page` is 1-based, `size` 1..100. */
export interface MigrationsQuery {
  page: number;
  size: number;
  status?: MigrationStatus | '';
  q?: string;
}

const compareIds = (a: MigrationState, b: MigrationState) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The migrations that fit the filters, by id: `status`, and `q` over the id and the name. */
function filterMigrations(list: readonly MigrationState[], { status, q }: Pick<MigrationsQuery, 'status' | 'q'>): MigrationState[] {
  const needle = q?.trim().toLowerCase() ?? '';
  return list
    .filter((m) => (!status || m.status === status) && (!needle || m.id.toLowerCase().includes(needle) || m.name.toLowerCase().includes(needle)))
    .sort(compareIds);
}

/**
 * One page of the migrations, by id, filtered by `status` and `q` on the server. A server that does not page yet answers
 * every migration as `{ migrations }`: it is filtered and cut to the page here.
 */
export async function getMigrationsPage(api: { get<T>(path: string): Promise<T> }, database: string, query: MigrationsQuery): Promise<MigrationsPage> {
  const params = new URLSearchParams({ page: String(query.page), size: String(query.size) });
  if (query.status) params.set('status', query.status);
  if (query.q?.trim()) params.set('q', query.q.trim());
  const res = await api.get<{ name?: string; dialect?: string; sources?: string[]; items?: unknown; total?: unknown; migrations?: MigrationState[] }>(
    `${API}/${enc(database)}/migrations?${params}`,
  );
  const head = { name: res.name ?? database, dialect: res.dialect ?? '', sources: res.sources ?? [] };
  if (Array.isArray(res.items) && typeof res.total === 'number') return { ...head, ...pageOrSlice<MigrationState>(res, query.page, query.size) };
  return { ...head, ...pageOrSlice<MigrationState>(filterMigrations(res.migrations ?? [], query), query.page, query.size) };
}

/** How many migrations are in each status, what the database is, and the last one applied (`source:id`). */
export interface MigrationsOverview {
  dialect: string;
  sources: string[];
  counts: Record<MigrationStatus, number>;
  /** The last migration applied or changed: "roll back to here" is offered for every other one. */
  lastDone?: string;
}

/** The counts per status (one row of each, only `total` is read) and the last applied migration, without loading the list. */
export async function getMigrationsOverview(api: { get<T>(path: string): Promise<T> }, database: string): Promise<MigrationsOverview> {
  const first = await Promise.all(MIGRATION_STATUSES.map((status) => getMigrationsPage(api, database, { page: 1, size: 1, status })));
  const counts = Object.fromEntries(MIGRATION_STATUSES.map((status, i) => [status, first[i].total])) as Record<MigrationStatus, number>;
  const lasts = await Promise.all(
    (['applied', 'changed'] as const).filter((status) => counts[status] > 0).map((status) => getMigrationsPage(api, database, { page: counts[status], size: 1, status })),
  );
  const done = lasts.flatMap((p) => p.items).sort(compareIds);
  const last = done[done.length - 1];
  return { dialect: first[0].dialect, sources: first[0].sources, counts, ...(last ? { lastDone: qualified(last) } : {}) };
}

/** One page of the run history, newest first (an older server's whole list is cut to the page here). */
export async function getRunsPage(api: { get<T>(path: string): Promise<T> }, database: string, page: number, size: number): Promise<RunsPage> {
  return pageOrSlice<Run>(await api.get<unknown>(`${API}/${enc(database)}/migrations/runs?page=${page}&size=${size}`), page, size, (a: { items?: Run[] }) => a.items ?? []);
}

/** What a run would target: the migration as `source:id` (ids may repeat across sources). */
export const qualified = (m: Pick<MigrationState, 'source' | 'id'>) => `${m.source}:${m.id}`;

/** Run duration in ms, when it finished. */
export function runDuration(run: RunSummary): number | undefined {
  if (!run.finishedAt) return undefined;
  return Math.max(0, Date.parse(run.finishedAt) - Date.parse(run.startedAt));
}

export { formatBytes } from '@qodalis/console-kit';

/** Per-second rate between two cumulative counter values; null across a restart (the counter went down). */
export function rate(previous: number | undefined, current: number | undefined, seconds: number): number | null {
  if (previous === undefined || current === undefined || seconds <= 0 || current < previous) return null;
  return (current - previous) / seconds;
}

/** The numbers of the databases list's statistics cards. */
export interface DatabasesTotals {
  databases: number;
  /** The dialects, each once, sorted. */
  dialects: string[];
  /** The sum of the reported sizes; undefined when no database reports one. */
  sizeBytes?: number;
  /** The database with the largest reported size. */
  largest?: string;
  pending: number;
  /** Databases with pending migrations. */
  pendingDatabases: number;
  /** Migrations changed, missing or failed. */
  problems: number;
  /** Databases that could not be read. */
  unreachable: number;
}

/** Totals over the databases list: count, dialects, size, pending migrations, problems and unreachable databases. */
export function databasesTotals(list: readonly DatabaseSummary[]): DatabasesTotals {
  const sized = list.filter((d) => typeof d.sizeBytes === 'number');
  const largest = sized.reduce<DatabaseSummary | undefined>((max, d) => (!max || d.sizeBytes! > max.sizeBytes! ? d : max), undefined);
  return {
    databases: list.length,
    dialects: [...new Set(list.map((d) => d.dialect))].sort(),
    sizeBytes: sized.length ? sized.reduce((sum, d) => sum + d.sizeBytes!, 0) : undefined,
    largest: largest?.name,
    pending: list.reduce((n, d) => n + d.pending, 0),
    pendingDatabases: list.filter((d) => d.pending > 0).length,
    problems: list.reduce((n, d) => n + d.problems, 0),
    unreachable: list.filter((d) => d.error).length,
  };
}
