import type { ParameterDef } from '@qodalis/console-kit';

/**
 * Jobs defined at runtime (flows spec `2026-12-24-flows-and-events-design.md`, section 17): `/api/v1/qcli/jobs/definitions`.
 * JSON is camelCase (YAML writes the same keys in snake_case). Where the spec leaves the shape of an answer open, the
 * assumption is stated on the type.
 */

export type JobOrigin = 'ui' | 'file' | 'code';
export type OverlapPolicy = 'skip' | 'queue' | 'cancel';
export type RetryStrategy = 'fixed' | 'linear' | 'exponential';

/** `run`: the built-in kinds keep their settings on `run`; a plugin's step type has them under `with`. */
export interface JobRun {
  /** `command`, `http`, `flow`, or a step type of the flows plugin's registry (`messaging.send`). */
  type: string;
  commands?: string[];
  continueOnError?: boolean;
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
  expectStatus?: number;
  flow?: string;
  input?: unknown;
  wait?: boolean;
  with?: Record<string, unknown>;
}

/** The definition of a runtime job (section 17). Exactly one of `schedule`, `interval`, `onEvent`, or none (manual only). */
export interface JobDefinition {
  name: string;
  title?: string;
  description?: string;
  enabled?: boolean;
  schedule?: string;
  timeZone?: string;
  interval?: string;
  onEvent?: string;
  filter?: string;
  permissions?: string[];
  run: JobRun;
  retry?: { times?: number; delay?: string; strategy?: RetryStrategy };
  timeout?: string;
  overlap?: OverlapPolicy;
  notifyOnFailure?: boolean;
  group?: string;
  tags?: string[];
  /** What a person fills in when starting the job (spec section 7b). */
  params?: ParameterDef[];
}

/** One row of `GET /definitions`. */
export interface DefinitionListItem {
  /** The scheduler's job id, `def:<name>`. */
  id: string;
  name: string;
  title?: string;
  enabled?: boolean;
  origin: JobOrigin;
  /** `run.type`. */
  kind?: string;
  revision?: number;
}

/**
 * `GET /definitions/{id}` (id or name), also what `POST`, `PUT` and restore answer. Assumed: the definition under
 * `definition`, with `revision` (and `origin`, `definitionVersion`) beside it; a flat answer (the definition's own keys
 * plus `revision`) is read too.
 */
export interface DefinitionDetail {
  id: string;
  name: string;
  origin: JobOrigin;
  revision: number;
  definitionVersion?: number;
  definition: JobDefinition;
}

/** One saved version (every save is one). Assumed fields; `savedAt` may also come as `publishedAt` or `createdAt`. */
export interface DefinitionVersion {
  version: number;
  savedAt: string;
  savedBy?: string;
  note?: string;
}

/** A problem of the YAML text: `{ line, column, code, field?, message }` as in the flows reader. */
export interface YamlProblem {
  line: number;
  column: number;
  code: string;
  field?: string;
  message: string;
}

/**
 * `POST /definitions/yaml/check`. Assumed: `definitions` (or `jobs`) lists the documents that read without errors, each
 * `{ definition, line, issues }` (or the definition's own keys with `line` and `issues`); `errors` the problems.
 */
export interface YamlCheckResult {
  definitions: { definition: JobDefinition; line: number; issues?: unknown[] }[];
  errors: YamlProblem[];
}

/** What `POST /definitions/{id}/test` answers: the finished run with its log (the jobs module's run shape). */
export interface TestRunResult {
  id?: string;
  status: string;
  startedAt?: string;
  completedAt?: string | null;
  /** Milliseconds. */
  duration?: number | null;
  error?: string | null;
  logs?: { timestamp: string; level: string; message: string }[];
}

/** A kind the editor offers: a built-in one or a step type of the flows plugin. */
export interface JobKind {
  type: string;
  title: string;
  /** The palette group of a step type (`messaging`, `Help desk`); the type's prefix when the server sends none. */
  group?: string;
  /** Why it is not available. */
  reason?: string;
  /** What the step needs the job to hold (the flows registry's `requiredPermissions`): added to the job's permissions when chosen. */
  requiredPermissions?: string[];
  /** The step's settings may read `secrets.<name>` (the flows registry's flag, or the server's own on the kind). */
  secrets?: boolean;
  /** The JSON Schema subset of its settings (what `SchemaForm` draws). */
  configSchema: Record<string, unknown>;
  available: boolean;
  /** The settings sit under `run.with` (a plugin's step) rather than on `run`. */
  nested: boolean;
}
