import { errorText, type ExtensionApi } from '@qodalis/console-kit';
import type {
  ActionDefinition, ActionDetail, ActionListItem, ActionTestResult, FlowActors, FlowDefinition, FlowTask, TaskCount, TaskStatus, FlowDetail, FlowListItem, FlowRun, FlowRunDetail, FlowRunStep, FlowSource, FlowVersion, FlowVersionDetail, FlowIssue,
  FlowStats, ImportResult, Page, RunStatus, StatsRange, StepCatalogEntry, WaitKind, YamlCheckResult,
} from './types';

/** The flows plugin's API (spec `2026-12-24-flows-and-events-design.md`, section 11). One function per route. */
export const API = '/api/v1/qcli/flows';

export const enc = encodeURIComponent;

/** The flow name pattern (spec section 4). */
export const NAME_PATTERN = /^[a-z][a-z0-9-]{0,59}$/;

/** `?a=1&b=2` from the entries that have a value (empty text, undefined and false are left out). */
export function queryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === false) continue;
    const text = String(value).trim();
    if (text !== '') q.set(key, text);
  }
  const text = q.toString();
  return text ? `?${text}` : '';
}

/** The error code of an API failure (`{ error, message, field? }`), e.g. `has_active_runs`; undefined when there is none. */
export function errorCode(err: unknown): string | undefined {
  const body = (err as { body?: { error?: unknown } } | null)?.body;
  return typeof body?.error === 'string' ? body.error : undefined;
}

/** The text of an API failure for a person: the server's `message` (`{ error, message }`), else the kit's `errorText`. */
export function errorMessage(err: unknown): string {
  const message = (err as { body?: { message?: unknown } } | null)?.body?.message;
  return typeof message === 'string' && message.trim() !== '' ? message : errorText(err);
}

export interface PageQuery {
  page?: number;
  size?: number;
}

// --- Flows ---

export interface FlowListQuery extends PageQuery {
  q?: string;
  enabled?: boolean;
  /** `ui`, `code` or a source id. */
  origin?: string;
}

export const listFlows = (api: ExtensionApi, query: FlowListQuery = {}) =>
  api.get<Page<FlowListItem>>(`${API}${queryString({ q: query.q, enabled: query.enabled === undefined ? undefined : String(query.enabled), origin: query.origin, page: query.page, size: query.size })}`);

export interface CreateFlowBody {
  name: string;
  title?: string;
  description?: string;
  definition?: FlowDefinition;
}
export const createFlow = (api: ExtensionApi, body: CreateFlowBody) => api.post<FlowListItem>(API, body);

export const getFlow = (api: ExtensionApi, id: string) => api.get<FlowDetail>(`${API}/${enc(id)}`);

export interface UpdateFlowBody {
  title?: string;
  description?: string;
  definition?: FlowDefinition;
  expectedRevision: number;
}
export const updateFlow = (api: ExtensionApi, id: string, body: UpdateFlowBody) => api.put<FlowDetail>(`${API}/${enc(id)}`, body);

/** `force` cancels the flow's active runs (without it, 409 `has_active_runs`). */
export const deleteFlow = (api: ExtensionApi, id: string, force = false) => api.del<void>(`${API}/${enc(id)}${force ? '?force=true' : ''}`);

export const duplicateFlow = (api: ExtensionApi, id: string, body: { name: string; title?: string }) => api.post<FlowListItem>(`${API}/${enc(id)}/duplicate`, body);

/** Checks `definition`, or the draft when it is left out. */
export const validateFlow = (api: ExtensionApi, id: string, definition?: FlowDefinition) =>
  api.post<{ valid: boolean; issues: FlowIssue[] }>(`${API}/${enc(id)}/validate`, definition ? { definition } : {});

export const publishFlow = (api: ExtensionApi, id: string, note?: string) => api.post<{ version: number }>(`${API}/${enc(id)}/publish`, note ? { note } : {});
export const enableFlow = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/${enc(id)}/enable`);
export const disableFlow = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/${enc(id)}/disable`);

// --- Versions ---

export const listVersions = (api: ExtensionApi, id: string, query: PageQuery = {}) => api.get<Page<FlowVersion>>(`${API}/${enc(id)}/versions${queryString({ page: query.page, size: query.size })}`);
export const getVersion = (api: ExtensionApi, id: string, version: number) => api.get<FlowVersionDetail>(`${API}/${enc(id)}/versions/${version}`);
export const restoreVersion = (api: ExtensionApi, id: string, version: number) => api.post<FlowDetail>(`${API}/${enc(id)}/versions/${version}/restore`);

// --- Runs ---

/** `version`: a version number, or `draft` (also needs `flows:edit`); the published version by default. */
export interface RunBody {
  input?: unknown;
  version?: number | 'draft';
  /** A debug run (spec 23.2): needs `flows:edit` besides `flows:run`. */
  debug?: boolean;
  /** Pause before the first step or before every step. */
  pause?: 'first' | 'each';
  /** Step ids to pause before. */
  breakpoints?: string[];
  /** Steps not executed: they end `completed` by `port` with `output`. */
  mocks?: Record<string, { port: string; output?: unknown }>;
  /** A run whose input and trigger payload are used instead of `input`. */
  fromRun?: string;
}
export const runFlow = (api: ExtensionApi, id: string, body: RunBody = {}) => api.post<{ runId: string }>(`${API}/${enc(id)}/run`, body);

/** `POST /runs/{id}/debug` (spec 23.3): `breakpoints` and `mocks` replace the run's. 409 `not_paused` / `not_debug`. */
export const debugRun = (api: ExtensionApi, id: string, body: { action: 'step' | 'continue' | 'stop'; breakpoints?: string[]; mocks?: RunBody['mocks'] }) => api.post<unknown>(`${API}/runs/${enc(id)}/debug`, body);

export interface RunListQuery extends PageQuery {
  /** A flow's id or name. */
  flow?: string;
  status?: RunStatus;
  /** ISO times, on `createdAt`. */
  from?: string;
  to?: string;
  /** Kinds a queued or waiting run waits for (comma-separated on the wire). */
  waitingFor?: WaitKind[];
  /** A duration (`1h`, `2d`): waiting since longer than that. */
  waitingOver?: string;
  debug?: boolean;
  sort?: 'waiting';
}
export const listRuns = (api: ExtensionApi, query: RunListQuery = {}) =>
  api.get<Page<FlowRun>>(`${API}/runs${queryString({
    flow: query.flow, status: query.status, from: query.from, to: query.to,
    waitingFor: query.waitingFor?.length ? query.waitingFor.join(',') : undefined, waitingOver: query.waitingOver, debug: query.debug === undefined ? undefined : String(query.debug), sort: query.sort,
    page: query.page, size: query.size,
  })}`);
export const getRun = (api: ExtensionApi, id: string) => api.get<FlowRunDetail>(`${API}/runs/${enc(id)}`);
export const listRunSteps = (api: ExtensionApi, id: string, query: PageQuery = {}) => api.get<Page<FlowRunStep>>(`${API}/runs/${enc(id)}/steps${queryString({ page: query.page, size: query.size })}`);
export const cancelRun = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/runs/${enc(id)}/cancel`);
export const retryRun = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/runs/${enc(id)}/retry`);

// --- Steps and schema ---

export const getSteps = (api: ExtensionApi) => api.get<StepCatalogEntry[]>(`${API}/steps`);
/** The JSON Schema (draft 2020-12) of a flow document, for completion in the code editor. */
export const getSchema = (api: ExtensionApi) => api.get<Record<string, unknown>>(`${API}/schema`);

// --- YAML ---

export const checkYaml = (api: ExtensionApi, yaml: string) => api.post<YamlCheckResult>(`${API}/yaml/check`, { yaml });

/** The YAML of one flow's definition (`{ name?, title?, description?, enabled?, definition }`) or of stored flows (`{ ids }`). */
export type YamlExportBody =
  | { ids: string[] }
  | { name?: string; title?: string; description?: string; enabled?: boolean; definition: FlowDefinition };
export const exportYaml = (api: ExtensionApi, body: YamlExportBody) => api.post<{ yaml: string }>(`${API}/yaml`, body);

/** All or none: any reader error is 400 `invalid_yaml`; an existing name is 409 `name_taken` unless `overwrite`. */
export const importYaml = (api: ExtensionApi, yaml: string, overwrite = false) => api.post<ImportResult>(`${API}/import`, overwrite ? { yaml, overwrite } : { yaml });

// --- Definition sources (flows:admin) ---

export const listSources = (api: ExtensionApi) => api.get<FlowSource[]>(`${API}/sources`);
export const reloadSource = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/sources/${enc(id)}/reload`);

// --- Custom actions (spec section 7a) ---

export const ACTIONS_API = `${API}/actions`;

export const listActions = (api: ExtensionApi, query: PageQuery & { q?: string } = {}) =>
  api.get<Page<ActionListItem>>(`${ACTIONS_API}${queryString({ q: query.q, page: query.page, size: query.size })}`);
/** By id or name. */
export const getAction = (api: ExtensionApi, idOrName: string) => api.get<ActionDetail>(`${ACTIONS_API}/${enc(idOrName)}`);
export const createAction = (api: ExtensionApi, definition: ActionDefinition) => api.post<ActionDetail>(ACTIONS_API, { definition });
/** 409 `conflict` answers the current `revision`. */
export const updateAction = (api: ExtensionApi, id: string, definition: ActionDefinition, expectedRevision: number) =>
  api.put<ActionDetail>(`${ACTIONS_API}/${enc(id)}`, { definition, expectedRevision });
/** Without `force`, an action a flow uses is 409 `in_use` naming the flows. */
export const deleteAction = (api: ExtensionApi, id: string, force = false) => api.del<void>(`${ACTIONS_API}/${enc(id)}${force ? '?force=true' : ''}`);
export const testAction = (api: ExtensionApi, id: string, input: Record<string, unknown>) => api.post<ActionTestResult>(`${ACTIONS_API}/${enc(id)}/test`, { input });
export const validateAction = (api: ExtensionApi, definition: ActionDefinition) => api.post<{ issues: FlowIssue[] }>(`${ACTIONS_API}/validate`, { definition });

// --- Tasks for people (spec section 7c) ---

export const TASKS_API = `${API}/tasks`;

export interface TaskListQuery extends PageQuery {
  status?: TaskStatus;
  /** A flow's name or id. */
  flow?: string;
  /** The tasks of one run. */
  run?: string;
  /** `all` (every task) needs `flows:admin`; by default the person's own. */
  scope?: 'all';
}
export const listTasks = (api: ExtensionApi, query: TaskListQuery = {}) =>
  api.get<Page<FlowTask>>(`${TASKS_API}${queryString({ status: query.status, flow: query.flow, run: query.run, scope: query.scope, page: query.page, size: query.size })}`);
export const taskCount = (api: ExtensionApi) => api.get<TaskCount>(`${TASKS_API}/count`, { quiet: true });
export const getTask = (api: ExtensionApi, id: string) => api.get<FlowTask>(`${TASKS_API}/${enc(id)}`);
export const claimTask = (api: ExtensionApi, id: string) => api.post<FlowTask>(`${TASKS_API}/${enc(id)}/claim`);
export const releaseTask = (api: ExtensionApi, id: string) => api.post<FlowTask>(`${TASKS_API}/${enc(id)}/release`);
export const completeTask = (api: ExtensionApi, id: string, body: { outcome: string; values?: Record<string, unknown>; comment?: string }) => api.post<FlowTask>(`${TASKS_API}/${enc(id)}/complete`, body);
export const reassignTask = (api: ExtensionApi, id: string, actors: FlowActors) => api.post<FlowTask>(`${TASKS_API}/${enc(id)}/reassign`, { actors });
export const cancelTask = (api: ExtensionApi, id: string) => api.post<unknown>(`${TASKS_API}/${enc(id)}/cancel`);

// --- Webhook trigger (spec section 7d) ---

/** The address of a flow's webhook trigger: `url` is the whole address (token included). Needs `flows:edit`. */
export interface WebhookAddress {
  url: string;
  token?: string;
}
export const getWebhook = (api: ExtensionApi, id: string) => api.get<WebhookAddress>(`${API}/${enc(id)}/webhook`, { quiet: true });
export const rotateWebhook = (api: ExtensionApi, id: string) => api.post<WebhookAddress>(`${API}/${enc(id)}/webhook/rotate`);

// --- Overview (spec section 25.1) ---

/** `GET /flows/stats?range=1h|24h|7d` (`flows:read`): the counts, durations, buckets and tables of the Overview page. */
export const getStats = (api: ExtensionApi, range: StatsRange) => api.get<FlowStats>(`${API}/stats${queryString({ range })}`, { quiet: true });
