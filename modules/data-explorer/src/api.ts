import { ApiError, errorText, fetchAllPages, pageOrSlice, responseErrorText } from '@qodalis/console-kit';
import { recordCounter, type ExportFormat } from './recordCounter';

export type { ExportFormat };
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
  /** What the source is; absent on older servers (use `kindOf` in capabilities.ts). */
  kind?: DataExplorerKind;
  /** What the tree calls things; absent on older servers (use `termsOf`). */
  terms?: DataExplorerTerms;
  /** What the source and the caller can do; absent on older servers (use `capabilitiesOf`). */
  capabilities?: DataExplorerCapabilities;
  /** The row cap of one run (the server reads at most this many rows); absent on older servers. */
  maxRows?: number;
  /** How the source's mask and drop rules apply; present only when it has such rules (absent: show nothing). */
  masking?: DataExplorerMasking;
  /** The source type that opens it (`postgres`, …); absent on older servers. */
  type?: string;
  /** Where it was defined: stored through the Console, or by the host's code or a plugin (read-only); absent on older servers. */
  origin?: SourceOrigin;
}

export type SourceOrigin = 'stored' | 'code' | 'plugin';

/** `strict`: queries the server cannot follow are refused and masked columns come back hidden; `results`: columns hidden by name only; `off`: the rules are not applied. */
export type DataExplorerMasking = 'strict' | 'results' | 'off';

export const MASKING_MODES: readonly DataExplorerMasking[] = ['strict', 'results', 'off'];

export type DataExplorerKind = 'relational' | 'document' | 'keyvalue' | 'search' | 'other';

export interface DataExplorerTerms {
  object: 'table' | 'collection' | 'key' | 'index' | 'object';
  field: 'column' | 'field';
  namespace?: 'schema' | 'database';
}

export interface DataExplorerCapabilities {
  objects: boolean;
  describe: boolean;
  browse: false | 'page' | 'cursor';
  browseSort: boolean;
  count: boolean;
  explain: boolean;
  /** `database`: the running query is stopped on the database; `request`: the server stops waiting. */
  cancel: 'database' | 'request';
  multipleResults: boolean;
  parameters: boolean;
  export: boolean;
  savedQueries: boolean;
  manageSavedQueries: boolean;
  /** The source can list the relations between its objects (`GET /relations`); absent on older servers. */
  relations?: boolean;
  /** The source can say who it connects as and what that account may do (`GET /access`); absent on older servers. */
  access?: boolean;
}

/** Why the server refused a query. */
export type DataExplorerErrorCode = 'forbidden' | 'rate_limited' | 'read_only' | 'object_not_allowed' | 'masked_column' | 'unknown_source';

export const DATA_EXPLORER_ERROR_CODES: readonly DataExplorerErrorCode[] = [
  'forbidden', 'rate_limited', 'read_only', 'object_not_allowed', 'masked_column', 'unknown_source',
];

/** The codes servers with the workbench routes add. */
export type DataExplorerNewErrorCode = 'cancelled' | 'timeout' | 'confirmation_required' | 'single_statement' | 'not_supported' | 'unknown_object' | 'duplicate_request' | 'query_too_long' | 'invalid_parameter';

/**
 * Every code the new routes answer. The legacy `QueryOutcome` (the current page) only knows `DataExplorerErrorCode`;
 * the outcomes of this file's new functions use this wider type.
 */
export type DataExplorerRefusalCode = DataExplorerErrorCode | DataExplorerNewErrorCode;

export const DATA_EXPLORER_REFUSAL_CODES: readonly DataExplorerRefusalCode[] = [
  ...DATA_EXPLORER_ERROR_CODES, 'cancelled', 'timeout', 'confirmation_required', 'single_statement', 'not_supported', 'unknown_object', 'duplicate_request', 'query_too_long', 'invalid_parameter',
];

/** One result set of a run (the top-level fields of a result describe the first one). */
export interface DataExplorerResultSet {
  columns: string[] | null;
  columnTypes?: (string | null)[];
  rows: unknown[][] | Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  affectedRows?: number;
  statement?: string;
  /** Milliseconds. */
  executionTime: number;
}

/** What a write needs confirmed before it runs (`errorCode: 'confirmation_required'`). */
export interface DataExplorerConfirmation {
  statements: { statement: string; kind: string; object?: string; estimatedRows?: number }[];
  /** Opaque, single use, valid 5 minutes, bound to the exact source, text and parameters it was issued for. Servers from before enforced confirmation send none. */
  token?: string;
}

/** The contract's names for the type of a parameter (`parameterTypes` of execute, explain and export). */
export type WireParameterType = 'text' | 'integer' | 'decimal' | 'number' | 'boolean' | 'date' | 'datetime' | 'null' | 'json';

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
  columnTypes?: (string | null)[];
  affectedRows?: number;
  /** Every result set, in order (servers with several results; absent on older ones). */
  results?: DataExplorerResultSet[];
  messages?: string[];
  confirmation?: DataExplorerConfirmation;
}

export interface DataExplorerSchemaTable {
  name: string;
  /** The schema or database of the table when it is not the default one (the name is then `namespace.table`). */
  namespace?: string;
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

const isRefusalCode = (value: unknown): value is DataExplorerRefusalCode =>
  DATA_EXPLORER_REFUSAL_CODES.includes(value as DataExplorerRefusalCode);

/** The `error` of a JSON error body, an HTML page's text, or the body itself. */
function messageOf(body: string): string {
  return errorText(body);
}

/**
 * An execute response as an outcome. The routes answer refusals for permissions (403) and rate limits (429) with
 * only `{ error }`; other refusals (`read_only`, `object_not_allowed`) come as a 200 result with `errorCode`.
 */
function toQueryOutcome(status: number, body: unknown): QueryOutcome {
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

/** What an operation gave: the data, or why not. Never thrown for an answer of the server. */
export type ApiOutcome<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'refused'; code: DataExplorerRefusalCode; message: string }
  | { kind: 'failed'; message: string; status?: number }
  | { kind: 'cancelled' };

/** The outcome of running a query: `QueryOutcome` plus every result set, messages, a write to confirm and a cancelled run. */
export type ExecuteOutcome =
  | { kind: 'rows'; result: DataExplorerResult; results: DataExplorerResultSet[]; messages: string[] }
  | { kind: 'refused'; code: DataExplorerRefusalCode; message: string; executedQuery?: string; confirmation?: DataExplorerConfirmation }
  | { kind: 'failed'; message: string; executionTime?: number; executedQuery?: string; results?: DataExplorerResultSet[]; messages?: string[] }
  | { kind: 'cancelled' };

export interface ExecuteOptions {
  /** Names the run for `cancelRequest`. */
  requestId?: string;
  /** Which statement of a batch to run (default: all). */
  statement?: 'all' | number;
  /** Ask before a write instead of running it (the answer is `refused` with `confirmation_required`). */
  confirmWrites?: boolean;
  /** The answer to that question, from a server that sends no token (released before enforced confirmation). */
  confirmed?: boolean;
  /** The answer to that question: the `confirmation.token` of the answer, with the identical source, text and parameters. */
  confirmationToken?: string;
  /** The type each parameter is bound as (an exact number travels as a string). */
  parameterTypes?: Record<string, WireParameterType>;
  signal?: AbortSignal;
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function parseBody(text: string): unknown {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return text;
  }
}

function bodyMessage(body: unknown, fallback: string): string {
  if (typeof body === 'string') return messageOf(body) || fallback;
  const error = isObject(body) ? body.error : undefined;
  return typeof error === 'string' && error ? error : fallback;
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError');
}

/** Why a request was refused or failed, from its status and body (400 and 200 answers carry `errorCode`, 403 and 429 only `{ error }`). */
export function toRefusal(status: number, body: unknown): Exclude<ApiOutcome<never>, { kind: 'ok' }> {
  const message = bodyMessage(body, String(status));
  if (status === 403) return { kind: 'refused', code: 'forbidden', message };
  if (status === 429) return { kind: 'refused', code: 'rate_limited', message };
  const code = isObject(body) ? body.errorCode : undefined;
  if (isRefusalCode(code)) return { kind: 'refused', code, message };
  if (status === 404 && /unknown data source/i.test(message)) return { kind: 'refused', code: 'unknown_source', message };
  return { kind: 'failed', message, status };
}

type Sent = { sent: true; status: number; text: string } | { sent: false; outcome: { kind: 'cancelled' } | { kind: 'failed'; message: string } };

async function send(fetch: Fetch, path: string, init: RequestInit, signal?: AbortSignal): Promise<Sent> {
  try {
    const res = await fetch(path, signal ? { ...init, signal } : init);
    return { sent: true, status: res.status, text: await res.text() };
  } catch (err) {
    return { sent: false, outcome: isAbort(err, signal) ? { kind: 'cancelled' } : { kind: 'failed', message: err instanceof Error ? err.message : String(err) } };
  }
}

/** An answer is a failure when it says `success: false`, or (without `success`) carries an `error` text. */
function isFailureBody(body: unknown): boolean {
  if (!isObject(body)) return true;
  if (body.success === false) return true;
  return body.success === undefined && typeof body.error === 'string' && body.error !== '';
}

async function call<T>(fetch: Fetch, path: string, init: RequestInit, signal?: AbortSignal): Promise<ApiOutcome<T>> {
  const sent = await send(fetch, path, init, signal);
  if (!sent.sent) return sent.outcome;
  const body = parseBody(sent.text);
  if (sent.status >= 200 && sent.status < 300 && !isFailureBody(body)) return { kind: 'ok', data: body as T };
  if (sent.status >= 200 && sent.status < 300 && !isObject(body)) return { kind: 'failed', message: bodyMessage(body, String(sent.status)), status: sent.status };
  return toRefusal(sent.status, body);
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const enc = encodeURIComponent;

/** An execute response as an outcome, with every result set (built from the top-level fields when the server sent none). */
export function toExecuteOutcome(status: number, body: unknown): ExecuteOutcome {
  const raw = isObject(body) ? body : {};
  const newCode = raw.errorCode;
  const base: QueryOutcome | Extract<ExecuteOutcome, { kind: 'refused' }> = status >= 200 && status < 300 && raw.success === false && isRefusalCode(newCode) && !isErrorCode(newCode)
    ? { kind: 'refused', code: newCode, message: typeof raw.error === 'string' ? raw.error : '', ...(typeof raw.executedQuery === 'string' && raw.executedQuery ? { executedQuery: raw.executedQuery } : {}) }
    : toQueryOutcome(status, body);
  const sets = Array.isArray(raw.results) ? (raw.results as DataExplorerResultSet[]) : undefined;
  const messages = Array.isArray(raw.messages) ? (raw.messages as string[]) : [];
  if (base.kind === 'rows') {
    const r = base.result;
    const results = sets ?? [{
      columns: r.columns, rows: r.rows, rowCount: r.rowCount, truncated: r.truncated, executionTime: r.executionTime,
      ...(r.columnTypes ? { columnTypes: r.columnTypes } : {}),
      ...(r.affectedRows !== undefined ? { affectedRows: r.affectedRows } : {}),
    }];
    return { kind: 'rows', result: r, results, messages };
  }
  if (base.kind === 'refused') {
    if (!(isObject(raw.confirmation) && Array.isArray(raw.confirmation.statements))) return base;
    const token = typeof raw.confirmation.token === 'string' && raw.confirmation.token !== '' ? raw.confirmation.token : undefined;
    const { statements } = raw.confirmation as unknown as DataExplorerConfirmation;
    return { ...base, confirmation: { statements, ...(token ? { token } : {}) } };
  }
  return { ...base, ...(sets ? { results: sets } : {}), ...(messages.length ? { messages } : {}) };
}

/**
 * The body of `POST /execute`: what the run sends and what the parameters panel's preview shows (one function, so they
 * cannot differ).
 */
export function executeBody(
  source: string, query: string, parameters?: Record<string, unknown>, parameterTypes?: Record<string, WireParameterType>, extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { source, query, ...(parameters ? { parameters, ...(parameterTypes ? { parameterTypes } : {}) } : {}), ...extra };
}

/** Runs a query; never throws for an answer of the server (a 401 still goes to sign-in). An aborted request is `cancelled`. */
export async function executeDataExplorerQuery(
  fetch: Fetch, source: string, query: string, parameters?: Record<string, unknown>, options: ExecuteOptions = {},
): Promise<ExecuteOutcome> {
  const { signal, parameterTypes, ...extra } = options;
  const sent = await send(fetch, `${BASE}/execute`, post(executeBody(source, query, parameters, parameterTypes, extra)), signal);
  if (!sent.sent) return sent.outcome;
  return toExecuteOutcome(sent.status, sent.status >= 200 && sent.status < 300 ? parseBody(sent.text) : sent.text);
}

export interface DataExplorerObject {
  /** As a query references it, unique in the source: `public.users`, `users`, `user:1`. */
  name: string;
  namespace?: string;
  /** Shown in the tree. */
  label: string;
  type: string;
  subtype?: string;
  rows?: number;
}

export interface DataExplorerObjectsRequest {
  namespace?: string;
  q?: string;
  page?: number;
  size?: number;
  cursor?: string;
}

export interface DataExplorerObjectsPage {
  source: string;
  items: DataExplorerObject[];
  total?: number;
  nextCursor?: string;
}

export interface DataExplorerField {
  name: string;
  type: string;
  nullable?: boolean;
  key?: 'primary' | 'unique' | 'foreign';
  default?: string;
  references?: { object: string; field: string };
  masked?: boolean;
}

export interface DataExplorerIndex {
  name: string;
  fields: string[];
  unique: boolean;
  primary: boolean;
  type?: string;
}

export interface DataExplorerReference {
  name?: string;
  fields: string[];
  object: string;
  referencedFields: string[];
}

export interface DataExplorerProperty {
  name: string;
  value: string;
}

export interface DataExplorerObjectDetails {
  source: string;
  object: DataExplorerObject;
  fields: DataExplorerField[];
  indexes: DataExplorerIndex[];
  references: DataExplorerReference[];
  properties: DataExplorerProperty[];
  sample?: DataExplorerResultSet;
}

export interface DataExplorerBrowseRequest {
  object: string;
  page?: number;
  size?: number;
  cursor?: string;
  sort?: { field: string; descending?: boolean };
  /** Names the run for `cancelRequest`. */
  requestId?: string;
}

export interface DataExplorerBrowseResult extends DataExplorerResultSet {
  page?: number;
  size: number;
  total?: number;
  nextCursor?: string;
}

export interface DataExplorerCount {
  source: string;
  object: string;
  count: number;
  estimated: boolean;
}

export interface DataExplorerPlanNode {
  label: string;
  detail?: string;
  cost?: number;
  rows?: number;
  properties?: DataExplorerProperty[];
  children: DataExplorerPlanNode[];
}

export interface DataExplorerPlan {
  source: string;
  format: 'tree' | 'text';
  plan?: DataExplorerPlanNode;
  text?: string;
  raw: unknown;
}

/** One page of a source's objects (tables, collections, keys, indexes). Page sources answer `total`; cursor sources `nextCursor`. */
export function listObjects(fetch: Fetch, source: string, request: DataExplorerObjectsRequest = {}, signal?: AbortSignal): Promise<ApiOutcome<DataExplorerObjectsPage>> {
  const q = request.q?.trim();
  const query = [
    `source=${enc(source)}`,
    request.namespace ? `namespace=${enc(request.namespace)}` : '',
    q ? `q=${enc(q)}` : '',
    request.cursor ? `cursor=${enc(request.cursor)}` : '',
    request.page !== undefined ? `page=${request.page}` : '',
    request.size !== undefined ? `size=${request.size}` : '',
  ].filter(Boolean).join('&');
  return call(fetch, `${BASE}/objects?${query}`, {}, signal);
}

export function describeObject(fetch: Fetch, source: string, object: string, signal?: AbortSignal): Promise<ApiOutcome<DataExplorerObjectDetails>> {
  return call(fetch, `${BASE}/objects/describe?source=${enc(source)}&object=${enc(object)}`, {}, signal);
}

/** A page of one object's rows (the object must be one the object list holds). */
export function browseObject(fetch: Fetch, source: string, request: DataExplorerBrowseRequest, signal?: AbortSignal): Promise<ApiOutcome<DataExplorerBrowseResult>> {
  return call(fetch, `${BASE}/objects/browse`, post({ source, ...request }), signal);
}

export function countObject(fetch: Fetch, source: string, object: string, signal?: AbortSignal): Promise<ApiOutcome<DataExplorerCount>> {
  return call(fetch, `${BASE}/objects/count`, post({ source, object }), signal);
}

/** The plan of a query (it is not run). */
export function explainQuery(
  fetch: Fetch, source: string, query: string, parameters?: Record<string, unknown>, requestId?: string, signal?: AbortSignal,
  parameterTypes?: Record<string, WireParameterType>,
): Promise<ApiOutcome<DataExplorerPlan>> {
  return call(fetch, `${BASE}/explain`, post({ source, query, ...(parameters ? { parameters, ...(parameterTypes ? { parameterTypes } : {}) } : {}), ...(requestId ? { requestId } : {}) }), signal);
}

/** Asks the server to stop a run. Quiet on 204, on 404 (already over, or another copy of the server) and on any failure: the client aborts its own request as well. */
export async function cancelRequest(fetch: Fetch, requestId: string): Promise<void> {
  try {
    const res = await fetch(`${BASE}/cancel`, post({ requestId }));
    await res.text().catch(() => '');
  } catch {
    // nothing to tell: the run is cancelled on this side anyway
  }
}

export interface ExportRequest {
  source: string;
  /** The query to export, or `object` to export an object as browse reads it. */
  query?: string;
  parameters?: Record<string, unknown>;
  parameterTypes?: Record<string, WireParameterType>;
  object?: string;
  format: ExportFormat;
  requestId?: string;
}

export interface ExportedRows {
  blob: Blob;
  /** The server's row limit for an export (`X-Qcli-Export-Max-Rows`); null when it did not say. */
  maxRows: number | null;
  /** The records the file holds (counted while it was read). */
  records: number;
  filename: string;
}

function filenameOf(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;]+)/.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through to the plain name
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/.exec(disposition);
  return (plain?.[1] ?? plain?.[2]?.trim()) || fallback;
}

const CHUNK = 1 << 20;

/** The bytes of a blob (`Blob.arrayBuffer`, or a FileReader where it is missing). */
const bytesOf = (blob: Blob): Promise<ArrayBuffer> =>
  typeof blob.arrayBuffer === 'function'
    ? blob.arrayBuffer()
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
      });

/** The chunks of a blob (its stream, or slices where `Blob.stream` is missing). */
async function* blobChunks(blob: Blob): AsyncGenerator<Uint8Array> {
  if (typeof blob.stream === 'function') {
    const reader = blob.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  }
  for (let at = 0; at < blob.size; at += CHUNK) {
    const slice = blob.slice(at, at + CHUNK);
    yield new Uint8Array(await bytesOf(slice));
  }
}

/** The body of a response as a Blob, counting its records as the chunks go by; the text is never held whole. */
async function readCounted(res: Response, format: ExportFormat): Promise<{ blob: Blob; records: number }> {
  const counter = recordCounter(format);
  const type = res.headers.get('Content-Type') ?? '';
  const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
  if (reader) {
    const parts: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      counter.push(value);
      parts.push(value);
    }
    return { blob: new Blob(parts as BlobPart[], { type }), records: counter.end() };
  }
  const blob = await res.blob();
  for await (const chunk of blobChunks(blob)) counter.push(chunk);
  return { blob, records: counter.end() };
}

/**
 * Downloads the rows of a query or object. A 2xx answer that is JSON and has no `Content-Disposition: attachment` is not
 * a file: the server answers a refusal that has no status of its own (`not_supported`, `single_statement`,
 * `masked_column`) as 200 `{ success: false, error, errorCode }`, and that is a refusal here, never saved.
 */
export async function exportRows(fetch: Fetch, request: ExportRequest, signal?: AbortSignal): Promise<ApiOutcome<ExportedRows>> {
  try {
    const res = await fetch(`${BASE}/export`, signal ? { ...post(request), signal } : post(request));
    if (!res.ok) return toRefusal(res.status, parseBody(await res.text()));
    const disposition = res.headers.get('Content-Disposition');
    const attachment = !!disposition && /attachment/i.test(disposition);
    const limit = Number(res.headers.get('X-Qcli-Export-Max-Rows'));
    const maxRows = Number.isInteger(limit) && limit > 0 ? limit : null;
    const filename = filenameOf(disposition, `export.${request.format}`);
    if (!attachment && /json/i.test(res.headers.get('Content-Type') ?? '')) {
      const text = await res.text();
      const body = parseBody(text);
      if (isObject(body) && (body.success === false || (typeof body.error === 'string' && body.error !== ''))) return toRefusal(res.status, body);
      const counter = recordCounter(request.format);
      counter.push(new TextEncoder().encode(text));
      return { kind: 'ok', data: { blob: new Blob([text], { type: 'application/json' }), maxRows, records: counter.end(), filename } };
    }
    const { blob, records } = await readCounted(res, request.format);
    return { kind: 'ok', data: { blob, maxRows, records, filename } };
  } catch (err) {
    return isAbort(err, signal) ? { kind: 'cancelled' } : { kind: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}

/** A query saved on the server (or in the browser, with `shared: false`; see state/savedLocal.ts). */
export interface SavedQuery {
  id: string;
  name: string;
  description: string;
  /** null: a query for any source of its `language`. */
  source: string | null;
  language: string;
  query: string;
  parameters?: Record<string, unknown>;
  shared: boolean;
  ownerId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface SavedQueryInput {
  name: string;
  description?: string;
  source?: string | null;
  query: string;
  parameters?: Record<string, unknown>;
  shared: boolean;
}

export interface SavedQueriesRequest {
  source?: string;
  q?: string;
  scope?: 'mine' | 'shared' | 'all';
  page?: number;
  size?: number;
}

export interface SavedQueriesPage {
  items: SavedQuery[];
  total: number;
}

/** The outcome of changing a saved query: also `conflict` (409: it changed since it was read). */
export type SavedOutcome<T> = ApiOutcome<T> | { kind: 'conflict' };

const SAVED = `${BASE}/saved-queries`;

export function listSavedQueries(fetch: Fetch, request: SavedQueriesRequest = {}, signal?: AbortSignal): Promise<ApiOutcome<SavedQueriesPage>> {
  const q = request.q?.trim();
  const query = [
    request.source ? `source=${enc(request.source)}` : '',
    q ? `q=${enc(q)}` : '',
    request.scope ? `scope=${request.scope}` : '',
    request.page !== undefined ? `page=${request.page}` : '',
    request.size !== undefined ? `size=${request.size}` : '',
  ].filter(Boolean).join('&');
  return call(fetch, query ? `${SAVED}?${query}` : SAVED, {}, signal);
}

/** One saved query as the server has it now (404 when it does not exist or the caller may not see it). */
export function getSavedQuery(fetch: Fetch, id: string, signal?: AbortSignal): Promise<ApiOutcome<SavedQuery>> {
  return call(fetch, `${SAVED}/${enc(id)}`, {}, signal);
}

export function createSavedQuery(fetch: Fetch, input: SavedQueryInput, signal?: AbortSignal): Promise<SavedOutcome<SavedQuery>> {
  return call(fetch, SAVED, post(input), signal);
}

async function savedChange<T>(fetch: Fetch, path: string, init: RequestInit, signal?: AbortSignal): Promise<SavedOutcome<T>> {
  const sent = await send(fetch, path, init, signal);
  if (!sent.sent) return sent.outcome;
  if (sent.status === 409) return { kind: 'conflict' };
  const body = parseBody(sent.text);
  if (sent.status >= 200 && sent.status < 300) return { kind: 'ok', data: (isObject(body) ? body : undefined) as T };
  return toRefusal(sent.status, body);
}

/** `input.version` is the version the change is based on; a 409 gives `{ kind: 'conflict' }`. */
export function updateSavedQuery(fetch: Fetch, id: string, input: SavedQueryInput & { version: number }, signal?: AbortSignal): Promise<SavedOutcome<SavedQuery>> {
  return savedChange(fetch, `${SAVED}/${enc(id)}`, { method: 'PUT', body: JSON.stringify(input) }, signal);
}

export function deleteSavedQuery(fetch: Fetch, id: string, signal?: AbortSignal): Promise<SavedOutcome<undefined>> {
  return savedChange(fetch, `${SAVED}/${enc(id)}`, { method: 'DELETE' }, signal);
}

/** The longest query text the servers take, and the message they refuse a longer one with (`query_too_long`). */
export const MAX_QUERY_LENGTH = 100_000;
export const QUERY_TOO_LONG_MESSAGE = 'The query is longer than 100,000 characters';

/** One field of an object in the relations answer. */
export interface DataExplorerRelationField {
  name: string;
  type: string;
  key?: 'primary' | 'unique' | 'foreign';
  nullable?: boolean;
}

/** An object of the relations answer; `name` is the one `/objects` gives, so it opens the object tab. */
export interface DataExplorerRelationObject {
  name: string;
  namespace?: string;
  label: string;
  type: string;
  fields: DataExplorerRelationField[];
  /** How many fields the server left out (it keeps 60 per object). */
  moreFields?: number;
}

export interface DataExplorerRelation {
  name?: string;
  /** The referencing end (the foreign key's fields). */
  from: { object: string; fields: string[] };
  /** The referenced end. */
  to: { object: string; fields: string[] };
  /** Lower case: `no action`, `restrict`, `cascade`, `set null`, `set default`. */
  onDelete?: string;
  onUpdate?: string;
}

export interface DataExplorerRelations {
  source: string;
  truncated: boolean;
  /** How many objects matched before the limit cut the list; absent on servers older than 2026-12-27. */
  total?: number;
  objects: DataExplorerRelationObject[];
  relations: DataExplorerRelation[];
}

export interface DataExplorerRelationsRequest {
  namespace?: string;
  q?: string;
  /** 1 to 500 (the server's default is 200). */
  limit?: number;
}

/** The objects of a source and the foreign keys between them (it needs `capabilities.relations`). */
export function getRelations(fetch: Fetch, source: string, request: DataExplorerRelationsRequest = {}, signal?: AbortSignal): Promise<ApiOutcome<DataExplorerRelations>> {
  const q = request.q?.trim();
  const query = [
    `source=${enc(source)}`,
    request.namespace ? `namespace=${enc(request.namespace)}` : '',
    q ? `q=${enc(q)}` : '',
    request.limit !== undefined ? `limit=${request.limit}` : '',
  ].filter(Boolean).join('&');
  return call(fetch, `${BASE}/relations?${query}`, {}, signal);
}

export type AccessLevel = 'all' | 'some' | 'none' | 'unknown';
export type AccessFlag = 'yes' | 'no' | 'unknown';

export interface DataExplorerAccess {
  source: string;
  account: { name: string; host?: string; database?: string; superuser?: boolean };
  /** Only for callers with `data:manage`. */
  roles?: string[];
  server: { product: string; version: string };
  /** The source's own setting, repeated so both layers can be shown. */
  readOnlySource: boolean;
  summary: { read: AccessLevel; write: AccessLevel; ddl: AccessFlag; admin: AccessFlag };
  objects: { items: { object: string; namespace?: string; privileges: string[] }[]; total: number };
  /** The engine's own statements or documents; only for callers with `data:manage`. */
  grants?: string[];
  /** True when roles or grants exist but were left out because the caller lacks `data:manage`; absent otherwise (and on older servers). */
  grantsHidden?: boolean;
  notes: string[];
}

export interface DataExplorerAccessRequest {
  page?: number;
  size?: number;
  q?: string;
  /** Read the account again instead of the server's 60 second cache. */
  refresh?: boolean;
}

/** Who the source connects as and what that account may do (it needs `capabilities.access`). `page` is 1-based, as the server counts. */
export function getAccess(fetch: Fetch, source: string, request: DataExplorerAccessRequest = {}, signal?: AbortSignal): Promise<ApiOutcome<DataExplorerAccess>> {
  const q = request.q?.trim();
  const query = [
    `source=${enc(source)}`,
    request.page !== undefined ? `page=${request.page}` : '',
    request.size !== undefined ? `size=${request.size}` : '',
    q ? `q=${enc(q)}` : '',
    request.refresh ? 'refresh=true' : '',
  ].filter(Boolean).join('&');
  return call(fetch, `${BASE}/access?${query}`, {}, signal);
}


// ---- Managing the data sources (`data:admin`, spec 3.4) ----

/** A kind of source an installed provider can open (`GET /source-types`). */
export interface SourceType {
  type: string;
  title: string;
  /** The connection types it can open. */
  connectionTypes: string[];
  language: string;
  dialect?: string;
  kind?: DataExplorerKind;
}

/** What a person edits of a source: the fields of the create and update bodies. */
export interface SourceSettings {
  name: string;
  description?: string;
  /** Left out when exactly one source type fits the connection. */
  type?: string;
  connection: string;
  readOnly: boolean;
  timeoutMs: number;
  maxRows: number;
  masking?: DataExplorerMasking;
  maskColumns?: string[];
  dropColumns?: string[];
  allowedObjects?: string[];
  requiredPermissions?: string[];
  exportPermissions?: string[];
  audit?: boolean;
}

/** An item of `GET /admin/sources`. */
export interface ManagedSource extends SourceSettings {
  type: string;
  origin: SourceOrigin;
  /** `error`: it could not be opened (a missing connection or plugin, an unreadable secret); `message` says why. */
  state: 'ready' | 'error';
  message?: string;
  version: number;
}

/** A refusal of the admin routes: `{ error, code, fields? }`. */
export class SourceAdminError extends DataExplorerError {
  constructor(status: number, message: string, readonly code?: string, readonly fields?: Record<string, string>, body?: unknown) {
    super(status, message, body);
    this.name = 'SourceAdminError';
  }
}

const ADMIN = `${BASE}/admin/sources`;

/** What a source takes (`DataExplorerSourceInput`); the routes refuse any other key, so `origin`, `state` and `version` of a listed source never go back. */
const SOURCE_KEYS = ['name', 'description', 'type', 'connection', 'readOnly', 'timeoutMs', 'maxRows', 'masking', 'maskColumns', 'dropColumns', 'allowedObjects', 'requiredPermissions', 'exportPermissions', 'audit'] as const;
const pickOf = (body: object, keys: readonly string[]) => Object.fromEntries(keys.filter(key => (body as Record<string, unknown>)[key] !== undefined).map(key => [key, (body as Record<string, unknown>)[key]]));

async function adminCall<T>(fetch: Fetch, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const text = await res.text();
  if (!res.ok) {
    let body: { code?: unknown; fields?: unknown } | null = null;
    try { body = text ? JSON.parse(text) : null; } catch { /* not JSON: the text is the message */ }
    const fields = body && typeof body.fields === 'object' && body.fields !== null ? (body.fields as Record<string, string>) : undefined;
    throw new SourceAdminError(res.status, responseErrorText(res.status, res.statusText, text), typeof body?.code === 'string' ? body.code : undefined, fields, text);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

/** `GET /source-types`: the types the installed providers can open. */
export function getSourceTypes(fetch: Fetch): Promise<SourceType[]> {
  return adminCall<SourceType[]>(fetch, `${BASE}/source-types`);
}

/** `GET /admin/sources`: one page of the stored and code sources. */
export function listManagedSources(fetch: Fetch, query: { page: number; size: number; q?: string }): Promise<{ items: ManagedSource[]; total: number }> {
  const params = new URLSearchParams({ page: String(query.page), size: String(query.size) });
  if (query.q) params.set('q', query.q);
  return adminCall(fetch, `${ADMIN}?${params}`);
}

export function createManagedSource(fetch: Fetch, body: SourceSettings): Promise<ManagedSource> {
  return adminCall(fetch, ADMIN, { method: 'POST', body: JSON.stringify(pickOf(body, SOURCE_KEYS)) });
}

/** `PUT`: the name cannot change; `expectedVersion` is the version the edit is based on (409 `version_conflict` otherwise). */
export function updateManagedSource(fetch: Fetch, name: string, body: SourceSettings & { expectedVersion: number }): Promise<ManagedSource> {
  return adminCall(fetch, `${ADMIN}/${enc(name)}`, { method: 'PUT', body: JSON.stringify(pickOf(body, [...SOURCE_KEYS, 'expectedVersion'])) });
}

export function deleteManagedSource(fetch: Fetch, name: string): Promise<unknown> {
  return adminCall(fetch, `${ADMIN}/${enc(name)}`, { method: 'DELETE' });
}

export interface SourceTestResult {
  ok: boolean;
  level?: string;
  message?: string;
  serverVersion?: string;
  latencyMs?: number;
}

/** `POST /admin/sources/test`: opens a provider on the connection and runs its cheapest check, before anything is saved. */
export function testManagedSource(fetch: Fetch, body: { connection: string; type?: string }): Promise<SourceTestResult> {
  return adminCall(fetch, `${ADMIN}/test`, { method: 'POST', body: JSON.stringify(pickOf(body, ['connection', 'type'])) });
}
