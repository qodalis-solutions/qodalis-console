import { ApiError, errorText, fetchAllPages, pageOrSlice, responseErrorText } from '@qodalis/console-kit';
/**
 * The data explorer of the server (`/api/qcli/data-explorer`, the data explorer plugin): its sources, their schema
 * and queries. Servers with data explorer hardening refuse queries a source does not allow (`errorCode`).
 */
export const BASE = '/api/qcli/data-explorer';

/** The Console's `fetch` (the extension context's). */
export type Fetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface DataExplorerTemplate {
  name: string;
  query: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface DataExplorerSource {
  name: string;
  description: string;
  /** `sql`, `json` (MongoDB), `redis`, `elasticsearch`, `graphql`, `shell`. */
  language: string;
  defaultOutputFormat?: string;
  templates?: DataExplorerTemplate[];
  parameters?: { name: string; description?: string; required?: boolean; defaultValue?: unknown }[];
  /** Queries may only read (servers with data explorer hardening; absent: unknown). */
  readOnly?: boolean;
  /** The caller may export results (json/csv in the web CLI); absent on older servers. */
  canExport?: boolean;
  /** SQL sources: `postgres`, `mssql`, `mysql` or `sqlite` when the plugin says (absent on older servers). */
  dialect?: string;
}

/** Why the server refused a query. */
export type DataExplorerErrorCode = 'forbidden' | 'rate_limited' | 'read_only' | 'object_not_allowed' | 'masked_column' | 'unknown_source';

export const DATA_EXPLORER_ERROR_CODES: readonly DataExplorerErrorCode[] = [
  'forbidden', 'rate_limited', 'read_only', 'object_not_allowed', 'masked_column', 'unknown_source',
];

export interface DataExplorerResult {
  success: boolean;
  source: string;
  language?: string;
  defaultOutputFormat?: string;
  /** Milliseconds. */
  executionTime: number;
  columns: string[] | null;
  rows: unknown[][] | Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  error: string | null;
  errorCode?: DataExplorerErrorCode;
  /** The query as the server ran it, when it differs from the one sent (e.g. a mixed-case name quoted: `"Users"`). */
  executedQuery?: string;
}

export interface DataExplorerSchemaTable {
  name: string;
  type: string;
  columns: { name: string; type: string; nullable: boolean; primaryKey: boolean }[];
}

export interface DataExplorerSchema {
  source: string;
  tables: DataExplorerSchemaTable[];
}

/** What running a query gave: rows, or why it failed or was refused. */
export type QueryOutcome =
  | { kind: 'rows'; result: DataExplorerResult }
  | { kind: 'refused'; code: DataExplorerErrorCode; message: string; executedQuery?: string }
  | { kind: 'failed'; message: string; executionTime?: number; executedQuery?: string };

const isErrorCode = (value: unknown): value is DataExplorerErrorCode =>
  DATA_EXPLORER_ERROR_CODES.includes(value as DataExplorerErrorCode);

/** The `error` of a JSON error body, an HTML page's text, or the body itself. */
function messageOf(body: string): string {
  return errorText(body);
}

/**
 * An execute response as an outcome. The routes answer refusals for permissions (403) and rate limits (429) with
 * only `{ error }`; other refusals (`read_only`, `object_not_allowed`) come as a 200 result with `errorCode`.
 */
export function toQueryOutcome(status: number, body: unknown): QueryOutcome {
  if (status === 403 || status === 429) {
    const message = typeof body === 'string' ? messageOf(body) : String((body as { error?: unknown })?.error ?? '');
    return { kind: 'refused', code: status === 403 ? 'forbidden' : 'rate_limited', message };
  }
  if (status >= 200 && status < 300 && body && typeof body === 'object') {
    const result = body as DataExplorerResult;
    if (result.success !== false) return { kind: 'rows', result };
    const executed = typeof result.executedQuery === 'string' && result.executedQuery ? { executedQuery: result.executedQuery } : {};
    if (isErrorCode(result.errorCode)) return { kind: 'refused', code: result.errorCode, message: result.error ?? '', ...executed };
    return { kind: 'failed', message: result.error ?? '', executionTime: result.executionTime, ...executed };
  }
  const text = typeof body === 'string' ? messageOf(body) : String((body as { error?: unknown })?.error ?? status);
  return status === 404 && /unknown data source/i.test(text)
    ? { kind: 'refused', code: 'unknown_source', message: text }
    : { kind: 'failed', message: text };
}

/** A failed request: its status and the server's message (the `{ error }` text, an HTML page's text, else the status). */
export class DataExplorerError extends ApiError {
  constructor(status: number, message: string, body?: unknown) {
    super(status, message, body);
    this.name = 'DataExplorerError';
  }
}

async function getJson<T>(fetch: Fetch, path: string): Promise<T> {
  const res = await fetch(path);
  const text = await res.text();
  if (!res.ok) throw new DataExplorerError(res.status, responseErrorText(res.status, res.statusText, text), text);
  return (text ? JSON.parse(text) : undefined) as T;
}

export function getDataExplorerSources(fetch: Fetch): Promise<DataExplorerSource[]> {
  return getJson<DataExplorerSource[]>(fetch, `${BASE}/sources`);
}

/** One page of a source's tables, each with its columns. */
export interface DataExplorerSchemaPage {
  source: string;
  items: DataExplorerSchemaTable[];
  total: number;
}

/**
 * One page (`page` 1-based, `size` 1..100) of the source's tables, by name, with `q` filtering on the table name; null
 * when the source cannot describe its schema (404). A server that does not page yet answers the whole `{ source, tables }`:
 * it is filtered, ordered and cut to the page here.
 */
export async function getDataExplorerSchemaPage(
  fetch: Fetch,
  source: string,
  query: { page: number; size: number; q?: string; refresh?: boolean },
): Promise<DataExplorerSchemaPage | null> {
  const q = query.q?.trim() ?? '';
  let body: { source?: string; tables?: DataExplorerSchemaTable[]; items?: unknown; total?: unknown };
  try {
    body = await getJson(fetch, `${BASE}/schema?source=${encodeURIComponent(source)}&page=${query.page}&size=${query.size}${q ? `&q=${encodeURIComponent(q)}` : ''}${query.refresh ? '&refresh=1' : ''}`);
  } catch (err) {
    if (err instanceof DataExplorerError && err.status === 404) return null;
    throw err;
  }
  if (Array.isArray(body.items) && typeof body.total === 'number') {
    return { source: body.source ?? source, ...pageOrSlice<DataExplorerSchemaTable>(body, query.page, query.size) };
  }
  const needle = q.toLowerCase();
  const tables = (body.tables ?? [])
    .filter((t) => !needle || t.name.toLowerCase().includes(needle))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return { source: body.source ?? source, ...pageOrSlice<DataExplorerSchemaTable>(tables, query.page, query.size) };
}

/**
 * Every table of the source (pages of 100), for the editor's completion; null when it cannot describe its schema.
 * `refresh` has the server read the schema again instead of answering from its cache: the first page asks it, the rest
 * are then answered from the fresh schema.
 */
export async function getDataExplorerSchema(fetch: Fetch, source: string, refresh = false): Promise<DataExplorerSchema | null> {
  let unsupported = false;
  const tables = await fetchAllPages<DataExplorerSchemaTable>(async (query) => {
    const page = await getDataExplorerSchemaPage(fetch, source, { ...query, refresh: refresh && query.page === 1 });
    if (!page) {
      unsupported = true;
      return { items: [], total: 0 };
    }
    return page;
  });
  return unsupported ? null : { source, tables };
}

/** Runs a query; never throws for an answer of the server (a 401 still goes to sign-in). */
export async function executeDataExplorerQuery(fetch: Fetch, source: string, query: string, parameters?: Record<string, unknown>): Promise<QueryOutcome> {
  try {
    const res = await fetch(`${BASE}/execute`, { method: 'POST', body: JSON.stringify({ source, query, ...(parameters ? { parameters } : {}) }) });
    const text = await res.text();
    if (!res.ok) return toQueryOutcome(res.status, text);
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      // not JSON: a failure with the text
    }
    return toQueryOutcome(res.status, body);
  } catch (err) {
    return { kind: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}
