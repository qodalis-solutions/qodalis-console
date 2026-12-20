import { ApiError, fetchAllPages, type ExtensionApi, type ReportChartData, type ReportColumn, type ReportFormat } from '@qodalis/console-kit';

/**
 * The reports plugin's admin API (`/api/v1/qcli/reports`; contract: web-cli docs/superpowers/specs/2026-12-19-reports-plugin-design.md,
 * sections 3-8 and 11). JSON is camelCase on the three servers; lists are `{ items, total }`.
 */
export const API = '/api/v1/qcli/reports';
export const CAPABILITIES = '/api/v1/qcli/capabilities';

export const enc = encodeURIComponent;

export type Bucket = 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year';
export const BUCKETS: Bucket[] = ['hour', 'day', 'week', 'month', 'quarter', 'year'];
export type Aggregate = 'sum' | 'avg' | 'count' | 'min' | 'max';
export type StatAggregate = Aggregate | 'first' | 'last';

export const PARAMETER_TYPES = ['string', 'number', 'integer', 'boolean', 'date', 'datetime', 'dateRange', 'enum', 'multiEnum'] as const;
export type ParameterType = (typeof PARAMETER_TYPES)[number];
export const DATE_RANGE_PRESETS = [
  'today', 'yesterday', 'last-7-days', 'last-30-days', 'last-90-days', 'this-week', 'last-week', 'this-month', 'last-month', 'this-quarter', 'this-year', 'last-year',
] as const;

export interface ReportOption {
  value: string;
  label: string;
}

export interface ReportParameter {
  key: string;
  label: string;
  description?: string;
  type: ParameterType;
  required?: boolean;
  /** dateRange: `{ from, to }` or a preset name. */
  default?: unknown;
  min?: number;
  max?: number;
  options?: ReportOption[] | { dataset: string; value: string; label: string };
}

export interface ReportQueryCondition {
  column: string;
  op: '=' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'notIn' | 'contains' | 'startsWith' | 'endsWith' | 'isNull' | 'isNotNull' | 'between' | 'inRange';
  value?: unknown;
}
export const OPERATORS: ReportQueryCondition['op'][] = ['=', '!=', '<', '<=', '>', '>=', 'in', 'notIn', 'contains', 'startsWith', 'endsWith', 'isNull', 'isNotNull', 'between', 'inRange'];

export interface ReportQueryColumn {
  column: string;
  as?: string;
  aggregate?: 'count' | 'countDistinct' | 'sum' | 'avg' | 'min' | 'max';
  bucket?: Bucket;
}

export interface ReportQueryModel {
  from: { table: string; schema?: string; alias?: string };
  joins?: { table: string; schema?: string; alias: string; type: 'inner' | 'left'; on: { left: string; right: string }[] }[];
  columns: ReportQueryColumn[];
  where?: ReportQueryCondition[];
  orderBy?: { column: string; desc?: boolean }[];
  limit?: number;
}

/**
 * Where a dataset reads from: a source of a data provider. `model` is the visual mode, `query` the query mode (in the
 * source's language); a source of neither mode (code) has neither. `options` are provider-specific.
 */
export interface ReportDatasetSource {
  provider: string;
  source: string;
  query?: string;
  model?: ReportQueryModel;
  options?: Record<string, unknown>;
}

/** The mode a dataset is edited in, from the shape of its source. */
export type DatasetMode = 'builder' | 'query' | 'none';
export const datasetMode = (s: ReportDatasetSource): DatasetMode => (s.model ? 'builder' : s.query !== undefined ? 'query' : 'none');

export interface ReportDataset {
  id: string;
  source: ReportDatasetSource;
  params?: Record<string, string>;
  columns?: ReportColumn[];
}

export interface ReportChartSeriesDef {
  column: string;
  label?: string;
  aggregate?: Aggregate;
  kind?: 'bar' | 'line';
  axis?: 'left' | 'right';
}

export interface ReportChartDef {
  kind: 'line' | 'area' | 'bar' | 'donut' | 'scatter' | 'combo';
  x: string;
  series: ReportChartSeriesDef[];
  splitBy?: string;
  bucket?: Bucket;
  stacked?: boolean;
  horizontal?: boolean;
  percent?: boolean;
  yFormat?: ReportFormat;
  y2Format?: ReportFormat;
  limit?: number;
}

interface BlockBase {
  id: string;
  width?: number;
  title?: string;
}
export type ReportBlock = BlockBase &
  (
    | { type: 'stat'; dataset: string; value: string; aggregate?: StatAggregate; label?: string; format?: ReportFormat; compare?: 'previous-period'; sparkline?: { x: string; bucket?: Bucket } }
    | { type: 'table'; dataset: string; columns?: string[]; sort?: { column: string; desc?: boolean }; totals?: string[]; pageSize?: number }
    | { type: 'chart'; dataset: string; chart: ReportChartDef }
    | { type: 'text'; markdown: string }
  );
export type BlockType = ReportBlock['type'];

export interface ReportDefinition {
  id: string;
  title: string;
  description?: string;
  category?: string;
  icon?: string;
  requiredPermission?: string;
  parameters: ReportParameter[];
  datasets: ReportDataset[];
  blocks: ReportBlock[];
  origin?: 'code' | 'ui';
  /** The definition source the report came from (id), for `code` and seeded reports. */
  originSource?: string;
  /** Where in that source (a file path, a configuration key, a URL without query). */
  originDetail?: string;
  /** The source's title, so a reader without the sources list can show it. */
  originTitle?: string;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  /** Whether the signed-in user marked it (list and detail). */
  favorite?: boolean;
}

export type ReportSummary = Pick<ReportDefinition, 'id' | 'title' | 'description' | 'category' | 'icon' | 'origin' | 'originSource' | 'originDetail' | 'originTitle' | 'version' | 'updatedAt' | 'favorite'>;

export interface DatasetResult {
  columns: ReportColumn[];
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
  error?: { code: string; message: string };
}

export interface ReportRun {
  id: string;
  reportId: string;
  reportVersion: number;
  reportTitle: string;
  params: Record<string, unknown>;
  timeZone: string;
  status: 'completed' | 'failed' | 'partial' | 'queued' | 'running';
  startedAt: string;
  duration: number;
  user?: string;
  trigger: 'manual' | 'schedule' | 'api' | 'export';
  datasets: Record<string, DatasetResult>;
  charts: Record<string, ReportChartData>;
  stats: Record<string, { value: number | null; previous?: number | null; change?: number | null; sparkline?: number[] }>;
  texts: Record<string, string>;
  files: { format: string; name: string; size: number; createdAt: string }[];
  /** Stored runs: false when the rows were not kept (only exported or scheduled runs keep them). */
  rowsKept?: boolean;
}

/** A stored run in the history list (no rows). */
export type RunSummary = Omit<ReportRun, 'datasets' | 'charts' | 'stats' | 'texts'> & { rowsKept?: boolean };

export interface ReportFormatInfo {
  format: string;
  title: string;
  contentType?: string;
  /** Only a worker can make it (`reports.queuedFormats`): the export is handed over and is ready later. */
  worker?: boolean;
}

export interface ReportsCapabilities {
  formats: ReportFormatInfo[];
  /** Formats this server lacks that a live worker has (servers with the work hand-off; `[]` otherwise). */
  queuedFormats: ReportFormatInfo[];
  /** Per-run timeout of the server; the wait for a worker is this plus 30 s. */
  timeoutSeconds: number;
  schedules: boolean;
  delivery: ('hook' | 'messaging')[];
  builder: boolean;
  attachments: boolean;
}

export type ScheduleDelivery = { kind: 'messaging'; channel: string; to: string[]; attach: boolean } | { kind: 'hook' } | null;

export interface Schedule {
  id: string;
  reportId: string;
  name: string;
  cron: string;
  timeZone: string;
  params: Record<string, unknown>;
  formats: string[];
  delivery: ScheduleDelivery;
  enabled: boolean;
  lastRunAt?: string | null;
  lastRunId?: string | null;
  lastStatus?: string | null;
}
export type ScheduleInput = Omit<Schedule, 'id' | 'reportId' | 'lastRunAt' | 'lastRunId' | 'lastStatus'>;

export interface SchemaTable {
  name: string;
  type?: string;
  columns: { name: string; type: string; nullable?: boolean; primaryKey?: boolean }[];
}

export interface Paged<T> {
  items: T[];
  total: number;
}

/** A list answered as `{ items, total }` (or, from a server that does not page that route yet, a plain array). */
export function asPage<T>(body: Paged<T> | T[] | null | undefined): Paged<T> {
  if (Array.isArray(body)) return { items: body, total: body.length };
  return { items: body?.items ?? [], total: typeof body?.total === 'number' ? body.total : (body?.items?.length ?? 0) };
}

export interface ReportListQuery {
  q?: string;
  category?: string;
  origin?: string;
  favorite?: boolean;
  page?: number;
  size?: number;
}

export function reportListQueryString(query: ReportListQuery): string {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.category) params.set('category', query.category);
  if (query.origin) params.set('origin', query.origin);
  if (query.favorite) params.set('favorite', 'true');
  if (query.page) params.set('page', String(query.page));
  if (query.size) params.set('size', String(query.size));
  const text = params.toString();
  return text ? `?${text}` : '';
}

const pageQs = (page?: number, size?: number) => {
  const params = new URLSearchParams();
  if (page) params.set('page', String(page));
  if (size) params.set('size', String(size));
  return params.size ? `?${params}` : '';
};

/** A source of report definitions (`GET /reports/definition-sources`, `reports:admin`). */
export interface DefinitionSource {
  id: string;
  title: string;
  kind: string;
  mode: 'code' | 'seed';
  reports: number;
  lastLoadedAt?: string | null;
  error?: string | null;
}

/** The definition sources; `null` when the server does not have them (404 of an older server) or the user may not see them. */
export async function getDefinitionSources(api: ExtensionApi): Promise<DefinitionSource[] | null> {
  try {
    const body = await api.get<DefinitionSource[] | { items?: DefinitionSource[] }>(`${API}/definition-sources`);
    return Array.isArray(body) ? body : (body?.items ?? []);
  } catch {
    return null;
  }
}

export const reloadDefinitionSource = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/definition-sources/${enc(id)}/reload`, {});

export const getReports = async (api: ExtensionApi, query: ReportListQuery) => asPage(await api.get<Paged<ReportSummary>>(`${API}${reportListQueryString(query)}`));

/** Category names: the server may answer plain names or `{ name | category, count }` objects, in a list or `{ items }`. */
export async function getCategories(api: ExtensionApi): Promise<string[]> {
  const body = await api.get<unknown>(`${API}/categories`);
  const list = Array.isArray(body) ? body : ((body as { items?: unknown[] } | null)?.items ?? []);
  return list
    .map(entry => (typeof entry === 'string' ? entry : String((entry as { name?: string; category?: string }).name ?? (entry as { category?: string }).category ?? '')))
    .filter(Boolean);
}

export const getReport = async (api: ExtensionApi, id: string) => upgradeDefinition(await api.get<ReportDefinition>(`${API}/${enc(id)}`));
export const createReport = (api: ExtensionApi, definition: ReportDefinition) => api.post<ReportDefinition>(API, definition);
export const updateReport = (api: ExtensionApi, id: string, definition: ReportDefinition) => api.put<ReportDefinition>(`${API}/${enc(id)}`, definition);
export const deleteReport = (api: ExtensionApi, id: string) => api.del<void>(`${API}/${enc(id)}`);
export const duplicateReport = async (api: ExtensionApi, id: string, body: { id?: string; title?: string } = {}) => upgradeDefinition(await api.post<ReportDefinition>(`${API}/${enc(id)}/duplicate`, body));
export const setFavorite = (api: ExtensionApi, id: string, on: boolean) => (on ? api.put<void>(`${API}/${enc(id)}/favorite`) : api.del<void>(`${API}/${enc(id)}/favorite`));
export const importReport = async (api: ExtensionApi, definition: unknown, overwrite = false) =>
  upgradeDefinition(await api.post<ReportDefinition>(`${API}/import`, { definition, ...(overwrite ? { overwrite: true } : {}) }));

export const runReport = (api: ExtensionApi, id: string, params: Record<string, unknown>, timeZone: string) => api.post<ReportRun>(`${API}/${enc(id)}/run`, { params, timeZone });
export const previewReport = (api: ExtensionApi, definition: unknown, params: Record<string, unknown>, timeZone: string, maxRows = 200) =>
  api.post<ReportRun>(`${API}/preview`, { definition, params, timeZone, maxRows });
/** What a compile answers: the query text in the source's language (older servers answered `{ sql }`). */
export interface CompiledQuery {
  query: string;
  language: string;
  parameters: unknown;
}

export async function compileModel(api: ExtensionApi, provider: string, source: string, model: ReportQueryModel): Promise<CompiledQuery> {
  const body = await api.post<{ query?: string; sql?: string; language?: string; parameters?: unknown }>(`${API}/compile`, { provider, source, model });
  return { query: body.query ?? body.sql ?? '', language: body.language ?? 'sql', parameters: body.parameters };
}

/** The source of an older definition (`kind`: query, builder or handler) in the provider shape. Pure; other shapes pass through. */
export function upgradeSource(source: unknown): ReportDatasetSource {
  const s = (source ?? {}) as Record<string, unknown>;
  switch (s.kind) {
    case 'query':
      return { provider: 'data-explorer', source: String(s.source ?? ''), query: String(s.query ?? '') };
    case 'builder':
      return { provider: 'data-explorer', source: String(s.source ?? ''), model: s.model as ReportQueryModel };
    case 'handler':
      return { provider: 'code', source: String(s.handler ?? '') };
    default:
      return source as ReportDatasetSource;
  }
}

/** A definition from an older server (dataset sources with a `kind`) in the provider shape; the same object when nothing is old. */
export function upgradeDefinition<T extends { datasets?: ReportDataset[] }>(definition: T): T {
  if (!definition?.datasets?.some(d => d.source && 'kind' in d.source)) return definition;
  return { ...definition, datasets: definition.datasets.map(d => (d.source && 'kind' in d.source ? { ...d, source: upgradeSource(d.source) } : d)) };
}

export interface ReportProvider {
  id: string;
  title: string;
}

export interface ReportSourceInfo {
  id: string;
  title: string;
  description?: string;
  language?: string;
  dialect?: string;
  capabilities: {
    query: boolean;
    builder: boolean;
    schema: boolean;
    parameters: boolean;
    /** What a code source declares it needs. */
    params?: ReportParameter[];
  };
}

/** One item of `GET /reports/sources`. */
export type ReportSource = ReportSourceInfo & { provider: string };

export interface SourceCatalog {
  providers: ReportProvider[];
  sources: ReportSource[];
}

const LEGACY_PROVIDER: ReportProvider = { id: 'data-explorer', title: 'Data explorer' };

/** An item of the older `/reports/sources` answer (`{ name, language, dialect?, builder }`) as a source of the Data explorer provider. */
export function sourceFromLegacy(item: { name: string; language?: string; dialect?: string; builder?: boolean }): ReportSource {
  return {
    provider: LEGACY_PROVIDER.id, id: item.name, title: item.name, language: item.language, dialect: item.dialect,
    capabilities: { query: true, builder: !!item.builder, schema: true, parameters: false },
  };
}

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/** Providers and their sources; a server without `/reports/providers` (404) has only the Data explorer's sources, in the older shape. */
export async function getSources(api: ExtensionApi): Promise<SourceCatalog> {
  let providers: ReportProvider[] | null = null;
  try {
    providers = asPage(await api.get<Paged<ReportProvider> | ReportProvider[]>(`${API}/providers`, { quiet: true })).items;
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
  const items = asPage(await api.get<Paged<Record<string, unknown>> | Record<string, unknown>[]>(`${API}/sources`)).items;
  if (providers === null) {
    return { providers: [LEGACY_PROVIDER], sources: items.map(i => sourceFromLegacy(i as { name: string })) };
  }
  return { providers, sources: items as unknown as ReportSource[] };
}

export async function getSchema(api: ExtensionApi, provider: string, source: string): Promise<SchemaTable[]> {
  const body = await api.get<{ tables?: SchemaTable[]; items?: SchemaTable[] } | SchemaTable[]>(`${API}/sources/${enc(provider)}/${enc(source)}/schema`);
  return Array.isArray(body) ? body : (body.tables ?? body.items ?? []);
}

export const getRuns = async (api: ExtensionApi, id: string, page: number, size: number) => asPage(await api.get<Paged<RunSummary>>(`${API}/${enc(id)}/runs${pageQs(page, size)}`));
export const getRun = (api: ExtensionApi, id: string, runId: string) => api.get<ReportRun>(`${API}/${enc(id)}/runs/${enc(runId)}`);

export const getSchedules = async (api: ExtensionApi, id: string, page: number, size: number) => asPage(await api.get<Paged<Schedule>>(`${API}/${enc(id)}/schedules${pageQs(page, size)}`));
export const getAllSchedules = (api: ExtensionApi, id: string) => fetchAllPages<Schedule>(q => getSchedules(api, id, q.page, q.size));
export const createSchedule = (api: ExtensionApi, id: string, input: ScheduleInput) => api.post<Schedule>(`${API}/${enc(id)}/schedules`, input);
export const updateSchedule = (api: ExtensionApi, id: string, sid: string, input: ScheduleInput) => api.put<Schedule>(`${API}/${enc(id)}/schedules/${enc(sid)}`, input);
export const deleteSchedule = (api: ExtensionApi, id: string, sid: string) => api.del<void>(`${API}/${enc(id)}/schedules/${enc(sid)}`);
/** `run-now` answers the run (200), or 202 `{ queued: true, job, runId }` when a worker takes it. */
export const runScheduleNow = (api: ExtensionApi, id: string, sid: string) => api.post<{ queued?: boolean; runId?: string } | null>(`${API}/${enc(id)}/schedules/${enc(sid)}/run-now`);

/** The `reports` block of `/capabilities`; defaults for a server that does not announce it yet. */
export async function getCapabilities(api: ExtensionApi): Promise<ReportsCapabilities> {
  const body = await api.get<{ reports?: unknown }>(CAPABILITIES, { quiet: true }).catch(() => ({}) as { reports?: unknown });
  const r = (body.reports ?? {}) as Partial<Omit<ReportsCapabilities, 'queuedFormats'>> & { queuedFormats?: (string | ReportFormatInfo)[] };
  return {
    formats: r.formats ?? [],
    queuedFormats: (r.queuedFormats ?? []).map(f => (typeof f === 'string' ? { format: f, title: f.toUpperCase() } : f)),
    timeoutSeconds: typeof r.timeoutSeconds === 'number' && r.timeoutSeconds > 0 ? r.timeoutSeconds : 60,
    schedules: !!r.schedules,
    delivery: r.delivery ?? [],
    builder: !!r.builder,
    attachments: !!r.attachments,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Downloads

type Fetch = (path: string, init?: RequestInit) => Promise<Response>;

/** The file name of a `Content-Disposition` (`filename*=UTF-8''…` first, then `filename="…"`). */
export function fileNameOf(header: string | null | undefined, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[2].trim());
    } catch {
      // fall through to the plain name
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : fallback;
}

/** Formats of one chart block (the server needs `block=`); every other format exports the whole report. */
export const BLOCK_FORMATS: readonly string[] = ['svg', 'png'];

export function exportQuery(format: string, params: Record<string, unknown>, timeZone: string, extra: { dataset?: string; block?: string } = {}): string {
  const query = new URLSearchParams({ format, params: JSON.stringify(params), timeZone });
  if (extra.dataset) query.set('dataset', extra.dataset);
  if (extra.block) query.set('block', extra.block);
  return query.toString();
}

/** The formats to offer: the server's own, then those only a worker has (marked `worker`). */
export function offeredFormats(caps: Pick<ReportsCapabilities, 'formats' | 'queuedFormats'>): ReportFormatInfo[] {
  const own = new Set(caps.formats.map(f => f.format));
  return [...caps.formats, ...(caps.queuedFormats ?? []).filter(f => !own.has(f.format)).map(f => ({ ...f, worker: true }))];
}

/** What `GET /reports/runs/{runId}` answers: the state of work handed to a worker. */
export interface RunStatus {
  runId: string;
  reportId?: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  format?: string;
  kind?: 'export' | 'schedule';
  queuedAt?: string;
  error?: { code?: string; message: string };
  file?: { format: string; name: string; size: number; url: string; expiresAt?: string };
}

export const getRunStatus = (api: ExtensionApi, runId: string) => api.get<RunStatus>(`${API}/runs/${enc(runId)}`, { quiet: true });

/** Runs and exports a report: the file as the server named it. Throws an {@link ApiError} with the server's message. */
export async function downloadExport(fetch: Fetch, path: string, fallbackName: string): Promise<{ blob: Blob; name: string }> {
  const result = await requestExport(fetch, path, fallbackName);
  if ('queued' in result) throw new ApiError(202, 'queued');
  return result;
}

/** Like {@link downloadExport}, but a 202 (`{ runId, status: 'queued' }`: a worker makes the file) is answered as `{ queued }`. */
export async function requestExport(fetch: Fetch, path: string, fallbackName: string): Promise<{ blob: Blob; name: string } | { queued: { runId: string; format?: string } }> {
  const res = await fetch(path);
  if (res.status === 202) {
    const body = (await res.json().catch(() => null)) as { runId?: string; format?: string } | null;
    if (body?.runId) return { queued: { runId: body.runId, format: body.format } };
  }
  if (!res.ok) {
    const text = await res.text();
    let message = text || res.statusText;
    try {
      message = (JSON.parse(text) as { error?: string }).error ?? message;
    } catch {
      // not JSON
    }
    throw new ApiError(res.status, message);
  }
  return { blob: await res.blob(), name: fileNameOf(res.headers.get('Content-Disposition'), fallbackName) };
}

/** Saves a blob as a file through a temporary link. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const exportPath = (id: string, query: string) => `${API}/${enc(id)}/export?${query}`;
export const runExportPath = (id: string, runId: string, format: string) => `${API}/${enc(id)}/runs/${enc(runId)}/export?format=${enc(format)}`;
