import type { ParameterDef } from '@qodalis/console-kit';
/**
 * The flows plugin's data (spec `2026-12-24-flows-and-events-design.md`, sections 4, 6, 7, 9 and 11). JSON is camelCase
 * on the three servers; lists are `{ items, total }`.
 */

export interface Page<T> {
  items: T[];
  total: number;
}

// --- Definition (section 4) ---

export interface FlowPosition {
  x: number;
  y: number;
}

export type RetryStrategy = 'fixed' | 'linear' | 'exponential';
export type OnError = 'fail' | 'continue' | 'branch';

export interface FlowPolicy {
  retries?: number;
  retryDelay?: string;
  retryStrategy?: RetryStrategy;
  timeout?: string;
  onError?: OnError;
}

export interface FlowNode {
  /** `^[a-z][a-z0-9_]{0,39}$`; the trigger's is `trigger`. */
  id: string;
  type: string;
  name?: string;
  config: Record<string, unknown>;
  /** Not on triggers. */
  policy?: FlowPolicy;
  position?: FlowPosition;
  /** The role that does the step (spec 7c): drawn as a band, no effect on a run. */
  lane?: string;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  port: string;
}

export interface FlowLimits {
  maxConcurrentRuns?: number;
  overlap?: 'queue' | 'skip';
  maxQueued?: number;
}

export interface FlowDefinition {
  schema: 1;
  nodes: FlowNode[];
  edges: FlowEdge[];
  variables?: Record<string, unknown>;
  permissions?: string[];
  limits?: FlowLimits;
  /** Who may start the flow (spec 7c); empty: anyone with `flows:run`. */
  runners?: FlowActors;
}

export interface FlowIssue {
  nodeId?: string;
  edgeId?: string;
  /** The config key at fault (dotted below the top level), `policy.retries`, `permissions`, `limits.overlap`, … */
  field?: string;
  code: string;
  message: string;
  severity: 'error' | 'warning';
}

// --- Flows (section 11) ---

/** `trigger.manual` → `manual`, `trigger.event` → `event`, `trigger.schedule` → `schedule`. */
export interface FlowTriggerSummary {
  type: string;
  event?: string;
  cron?: string;
  timeZone?: string;
}

export const RUN_STATUSES = ['queued', 'running', 'waiting', 'completed', 'failed', 'cancelled', 'timed_out'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface FlowLastRun {
  id: string;
  status: RunStatus;
  startedAt?: string;
}

/** `ui`, or `code` for a flow a source (code, files, a directory, a package) defines. */
export type FlowOrigin = 'ui' | 'code';

export interface FlowListItem {
  id: string;
  name: string;
  title?: string;
  description?: string;
  enabled: boolean;
  /** 0 or absent: never published (draft only). */
  publishedVersion?: number;
  hasDraftChanges?: boolean;
  /** Of the published version, else of the draft. */
  trigger?: FlowTriggerSummary;
  origin: FlowOrigin;
  /** The server's answer to "may this person start it" (runners); absent on an older server. */
  canRun?: boolean;
  originSource?: string;
  originTitle?: string;
  originDetail?: string;
  /** A flow no longer in its source: disabled, kept with its versions and runs. */
  missing?: boolean;
  lastRun?: FlowLastRun;
  /** The last error the flow's trigger raised (`{ message, at }`), kept by the server until the next start works; absent on a server without it. */
  lastTriggerError?: { message: string; at: string };
  updatedAt?: string;
}

export interface FlowDetail extends FlowListItem {
  definition: FlowDefinition;
  draftRevision: number;
  issues: FlowIssue[];
}

export interface FlowVersion {
  version: number;
  note?: string;
  publishedAt: string;
  publishedBy?: string;
}

export interface FlowVersionDetail extends FlowVersion {
  definition: FlowDefinition;
}

// --- Runs (section 9) ---

export interface RunError {
  code: string;
  message: string;
  nodeId?: string;
}

/** The run's trigger payload (spec section 5, "Context of a run"). */
export type RunTrigger =
  | { kind: 'manual'; input?: unknown; data?: unknown; by?: { userId: string; userName: string } }
  | { kind: 'event'; event: string; data?: unknown; id?: string; timestamp?: string; source?: string }
  | { kind: 'schedule'; scheduledAt: string };

export const WAIT_KINDS = ['task', 'event', 'timer', 'retry', 'subflow', 'debugger', 'queue', 'worker'] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];

/** Why a queued or waiting run stands still (spec 23.1). */
export interface WaitingFor {
  kind: WaitKind;
  /** The step; absent for `queue` and `worker`. */
  nodeId?: string;
  since?: string;
  /** When the wait ends by itself. */
  until?: string;
  /** The task id, the event type or the child run id, by `kind`. */
  ref?: string;
  /** English text for terminals and logs: shown only when `data` is absent (a server from before it). */
  detail?: string;
  /** The facts of the wait, by kind (flows spec 23.1): the Console words the sentence from these. */
  data?: WaitData;
}

export interface WaitData {
  title?: string;
  actors?: FlowActors;
  type?: string;
  match?: Record<string, unknown>;
  attempt?: number;
  maxAttempts?: number;
  error?: string;
  flow?: string;
  status?: string;
  step?: string;
  active?: number;
  max?: number;
}

export interface FlowRun {
  id: string;
  flowId: string;
  flowName: string;
  /** 0 for a run of the draft. */
  flowVersion: number;
  status: RunStatus;
  trigger?: RunTrigger;
  input?: unknown;
  state?: unknown;
  output?: unknown;
  error?: RunError;
  correlationId?: string;
  hops?: number;
  dedupKey?: string;
  cancelRequested?: boolean;
  /** The server left out the run's data (inputs, step data, error data, logs): it belongs to projects the person cannot see. */
  dataHidden?: boolean;
  /** Only for a queued or waiting run. */
  waitingFor?: WaitingFor;
  /** A debug run (spec 23.2): its steps carry a trace. */
  debug?: boolean;
  startedBy?: { userId: string; userName: string };
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  wakeAt?: string;
}

/** `GET /runs/{id}`: the run and the definition it runs. */
export interface FlowRunDetail extends FlowRun {
  definition: FlowDefinition;
  /** The run's state: its variables as they are now (spec section 20: `steps` and `vars`). */
  state?: { vars?: Record<string, unknown> };
}

export type StepStatus = 'running' | 'waiting' | 'completed' | 'failed' | 'skipped' | 'cancelled' | 'timed_out';

/** What a debug run recorded for a step (spec 23.2). */
export interface StepTrace {
  evaluations?: { path: string; source: string; value: unknown }[];
  vars?: Record<string, unknown>;
  decision?: { expression?: string; value?: unknown; port?: string };
  mocked?: boolean;
  events?: { at: string; what: string; detail?: string }[];
  truncated?: boolean;
}

export interface FlowRunStep {
  runId: string;
  seq: number;
  nodeId: string;
  type: string;
  status: StepStatus;
  visit: number;
  attempt: number;
  port?: string;
  input?: unknown;
  output?: unknown;
  error?: RunError;
  startedAt: string;
  completedAt?: string;
  /** Debug runs only. */
  trace?: StepTrace;
}

// --- Step catalog (section 7) ---

export interface StepCatalogEntry {
  type: string;
  title: string;
  /** `trigger`, `control`, `action` or a plugin's own group. */
  group: string;
  icon?: string;
  description?: string;
  /** Ports of the default config (`control.switch` answers `["default"]`). */
  ports: string[];
  /** The JSON Schema subset the settings form is built from. */
  configSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  requiredPermissions: string[];
  /** The settings of this step may read `secrets.<name>` (spec 22.2); in every other step a reference is refused. */
  secrets?: boolean;
  available: boolean;
  plugin: string;
}

// --- YAML (section 8) ---

export interface YamlProblem {
  line: number;
  column: number;
  code: string;
  field?: string;
  message: string;
}

export interface YamlFlow {
  name: string;
  title?: string;
  description?: string;
  enabled?: boolean;
  definition: FlowDefinition;
  line: number;
  issues: FlowIssue[];
}

/** `POST /yaml/check`: what the reader made of the text. */
export interface YamlCheckResult {
  flows: YamlFlow[];
  errors: YamlProblem[];
}

export interface ImportResult {
  flows: { id: string; name: string; created: boolean }[];
}

// --- Definition sources (section 12) ---

export interface FlowSource {
  id: string;
  title: string;
  kind: string;
  mode: 'code' | 'seed';
  flows: number;
  lastLoadedAt?: string;
  error?: string;
  /** The items (files) of the source that are faulty, each with its message (spec section 24); the others are loaded. */
  faults?: Array<{ item: string; message: string }>;
}

// --- Custom actions (spec section 7a) ---

export const ACTION_KINDS = ['command', 'http', 'flow'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/** An input of an action: a parameter (spec section 7b). */
export type ActionInput = ParameterDef;

/** The stored definition of a custom action (the keys of the spec's YAML, as JSON). */
export interface ActionDefinition {
  name: string;
  title?: string;
  description?: string;
  icon?: string;
  group?: string;
  /** What the action may use (spec 22.1): inside it a permission is held only when the flow or job that uses it holds it too. */
  permissions?: string[];
  inputs?: ActionInput[];
  /** `{ type: 'command' | 'http' | 'flow', ...the kind's keys }` (those of a runtime job's `run`). */
  run: { type: ActionKind } & Record<string, unknown>;
  /** An expression (text), or an object or list of templates. */
  output?: string | Record<string, unknown> | unknown[];
}

/** A row of `GET /flows/actions`. */
export interface ActionListItem {
  id: string;
  name: string;
  title?: string;
  group?: string;
  /** The step type, `custom.<name>`. */
  type?: string;
  /** The action's own permission list (the same as `definition.permissions`). */
  permissions?: string[];
  /** The server sends the definition with every row: the kind is `definition.run.type`. */
  definition?: ActionDefinition;
  origin?: 'ui' | 'code';
  revision?: number;
  updatedAt?: string;
}

/** The kind of an action's `run` (`definition.run.type`). */
export const kindOf = (item: Pick<ActionListItem, 'definition'>): ActionKind | undefined => {
  const type = item.definition?.run?.type;
  return (ACTION_KINDS as readonly string[]).includes(type as string) ? (type as ActionKind) : undefined;
};

/** `GET /flows/actions/{idOrName}`. */
export interface ActionDetail extends ActionListItem {
  definition: ActionDefinition;
  revision: number;
  originSource?: string;
  originTitle?: string;
  originDetail?: string;
}

export interface ActionTestResult {
  status: 'completed' | 'failed';
  output?: unknown;
  error?: { code?: string; message?: string } | string;
  durationMs?: number;
}

// --- Tasks for people (spec section 7c) ---

/** Who may act (users and groups by name or id, a permission; each text may be a template). */
export interface FlowActors {
  users?: string[];
  groups?: string[];
  permission?: string;
}

export interface TaskOutcome {
  name: string;
  title?: string;
  /** How its button looks; `danger` for a refusal. */
  style?: 'primary' | 'success' | 'danger' | 'warning' | 'default';
}

export type TaskStatus = 'open' | 'completed' | 'cancelled' | 'expired';
export const TASK_STATUSES: TaskStatus[] = ['open', 'completed', 'cancelled', 'expired'];

/** A person as the server names them (`{ id, name }`; a plain name is accepted too). */
export type TaskPerson = { id?: string; name?: string } | string;

export interface FlowTask {
  id: string;
  runId: string;
  flowId: string;
  flowName: string;
  nodeId: string;
  title: string;
  description?: string;
  /** What the person fills in (a parameter list, section 7b). */
  form?: ParameterDef[];
  outcomes: TaskOutcome[];
  actors?: FlowActors;
  status: TaskStatus;
  claimedBy?: TaskPerson;
  claimedAt?: string;
  completedBy?: TaskPerson;
  completedAt?: string;
  outcome?: string;
  values?: Record<string, unknown>;
  comment?: string;
  dueAt?: string;
  createdAt: string;
}

export interface TaskCount {
  open: number;
  claimedByMe: number;
}

// --- Overview (spec section 25.1) ---

export const STATS_RANGES = ['1h', '24h', '7d'] as const;
export type StatsRange = (typeof STATS_RANGES)[number];

/** The answer of `GET /flows/stats?range=`: times are ISO (UTC), durations milliseconds (`null` when no run finished in the range). */
export interface FlowStats {
  range: StatsRange;
  from: string;
  to: string;
  bucketSeconds: number;
  flows: { total: number; enabled: number };
  now: { running: number; waiting: number; queued: number; waitingSince: string | null };
  runs: { total: number; completed: number; failed: number; timedOut: number; cancelled: number; active: number };
  durationMs: { avg: number | null; p95: number | null; max: number | null; sample: number };
  buckets: Array<{ at: string; started: number; completed: number; failed: number }>;
  topFlows: Array<{ flowId: string; flowName: string; runs: number; failed: number; avgMs: number | null; lastRunAt: string | null }>;
  failing: Array<{ flowId: string; flowName: string; failed: number; lastFailedAt: string | null; lastError: string | null }>;
}
