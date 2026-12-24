import type { PagedAnswer } from '@qodalis/console-kit';
import { ApiError, apiFetch } from '../client';
import type {
  DefinitionDetail, DefinitionListItem, DefinitionVersion, JobDefinition, JobKind, JobOrigin, TestRunResult, YamlCheckResult, YamlProblem,
} from './types';

export const DEFINITIONS = '/api/v1/qcli/jobs/definitions';
const FLOWS = '/api/v1/qcli/flows';
const enc = (id: string) => encodeURIComponent(id);
const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

/** The server's `error` code of a failed request (`conflict`, `permission_escalation`, `flows_required`, `code_job`, …). */
export function errorCode(err: unknown): string | undefined {
  const body = (err as { body?: { error?: unknown } } | null)?.body;
  return typeof body?.error === 'string' ? body.error : undefined;
}

/** The server's `message` of a failed request, else the error's own text. */
export function errorMessage(err: unknown): string {
  const message = (err as { body?: { message?: unknown } } | null)?.body?.message;
  if (typeof message === 'string' && message.trim() !== '') return message;
  return err instanceof Error ? err.message : String(err);
}

/** The runtime job's name from its scheduler id (`def:<name>`); an id without the prefix is the name. */
export const nameOfJobId = (id: string) => id.replace(/^def:/, '');
/** Whether a scheduler job id is one of a runtime job. */
export const isDefinitionId = (id: string) => id.startsWith('def:');

/** A job's origin as the jobs list answers it (`origin: 'ui' | 'file'`; code jobs answer `code` or nothing). */
export const originOf = (job: { origin?: string | null }): JobOrigin => (job.origin === 'ui' || job.origin === 'file' ? job.origin : 'code');

/** Reads a definition answer: `{ definition, revision, … }`, or the definition's own keys with `revision`. */
export function readDetail(raw: unknown): DefinitionDetail {
  const a = (raw ?? {}) as Record<string, unknown>;
  const definition = (a.definition && typeof a.definition === 'object' ? a.definition : a) as JobDefinition;
  return {
    id: typeof a.id === 'string' ? a.id : `def:${definition.name}`,
    name: definition.name,
    origin: a.origin === 'file' ? 'file' : 'ui',
    revision: typeof a.revision === 'number' ? a.revision : 1,
    definitionVersion: typeof a.definitionVersion === 'number' ? a.definitionVersion : undefined,
    definition,
  };
}

export const listDefinitions = (query: { page: number; size: number; q?: string }) =>
  apiFetch<PagedAnswer<DefinitionListItem>>(`${DEFINITIONS}?page=${query.page}&size=${query.size}${query.q ? `&q=${enc(query.q)}` : ''}`);

export const getDefinition = (id: string) => apiFetch<unknown>(`${DEFINITIONS}/${enc(nameOfJobId(id))}`).then(readDetail);
export const createDefinition = (definition: JobDefinition) => apiFetch<unknown>(DEFINITIONS, json({ definition })).then(readDetail);
export const updateDefinition = (id: string, definition: JobDefinition, expectedRevision: number) =>
  apiFetch<unknown>(`${DEFINITIONS}/${enc(nameOfJobId(id))}`, { method: 'PUT', body: JSON.stringify({ definition, expectedRevision }) }).then(readDetail);
export const deleteDefinition = (id: string) => apiFetch<void>(`${DEFINITIONS}/${enc(nameOfJobId(id))}`, { method: 'DELETE' });

/** Runs the job now, outside its schedule; the answer is the finished run with its log. */
export const testDefinition = (id: string) => apiFetch<TestRunResult>(`${DEFINITIONS}/${enc(nameOfJobId(id))}/test`, json({}));

export async function listVersions(id: string, query: { page: number; size: number }): Promise<PagedAnswer<DefinitionVersion>> {
  const answer = await apiFetch<PagedAnswer<Record<string, unknown>>>(`${DEFINITIONS}/${enc(nameOfJobId(id))}/versions?page=${query.page}&size=${query.size}`);
  return {
    total: answer.total,
    items: answer.items.map(v => ({
      version: Number(v.version),
      savedAt: String(v.savedAt ?? v.publishedAt ?? v.createdAt ?? ''),
      savedBy: (v.savedBy ?? v.publishedBy ?? v.createdBy) as string | undefined,
      note: v.note as string | undefined,
    })),
  };
}
export const restoreVersion = (id: string, version: number) =>
  apiFetch<unknown>(`${DEFINITIONS}/${enc(nameOfJobId(id))}/versions/${version}/restore`, { method: 'POST' }).then(readDetail);

/** The JSON Schema of a job document (completion in the code editor); it may also carry `kinds`. */
export const getSchema = () => apiFetch<Record<string, unknown>>(`${DEFINITIONS}/schema`);

/** Reads the check answer (`definitions` or `jobs`, each entry `{ definition, … }` or the definition's own keys). */
export function readCheck(raw: unknown): YamlCheckResult {
  const a = (raw ?? {}) as { definitions?: unknown; jobs?: unknown; errors?: unknown };
  const list = Array.isArray(a.definitions) ? a.definitions : Array.isArray(a.jobs) ? a.jobs : [];
  return {
    errors: Array.isArray(a.errors) ? (a.errors as YamlProblem[]) : [],
    definitions: list.map(entry => {
      const e = entry as { definition?: JobDefinition; line?: number; issues?: unknown[] };
      return { definition: (e.definition ?? (entry as JobDefinition)), line: e.line ?? 1, issues: e.issues };
    }),
  };
}
export const checkYaml = (yaml: string, signal?: AbortSignal) =>
  apiFetch<unknown>(`${DEFINITIONS}/yaml/check`, { ...json({ yaml }), signal }).then(readCheck);
/** The YAML of one definition (`{ definition }`) or of stored ones (`{ ids }`). */
export const exportYaml = (body: { definition: JobDefinition } | { ids: string[] }) => apiFetch<{ yaml: string }>(`${DEFINITIONS}/yaml`, json(body));
export const importYaml = (yaml: string, overwrite = false) => apiFetch<{ definitions: DefinitionDetail[] }>(`${DEFINITIONS}/import`, json(overwrite ? { yaml, overwrite } : { yaml }));

// --- The flows plugin, when it is installed

/** The server's flows (`GET /flows?size=100`), or null when it has no flows plugin (404). */
export async function listFlowsOrNull(): Promise<{ name: string; title?: string; enabled?: boolean }[] | null> {
  try {
    const page = await apiFetch<PagedAnswer<{ name: string; title?: string; enabled?: boolean }>>(`${FLOWS}?size=100`);
    return page.items;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 501)) return null;
    throw err;
  }
}

/** The flows plugin's step registry (`GET /flows/steps`), or null without the plugin. */
export async function getFlowSteps(): Promise<{ type: string; title: string; group: string; ports: string[]; configSchema: Record<string, unknown>; available: boolean }[] | null> {
  try {
    return await apiFetch(`${FLOWS}/steps`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 501)) return null;
    throw err;
  }
}

// --- Kinds

const BUILT_IN: JobKind[] = [
  {
    type: 'command',
    title: 'Command',
    available: true,
    nested: false,
    configSchema: {
      type: 'object',
      required: ['commands'],
      properties: {
        commands: { type: 'array', items: { type: 'string', format: 'command' }, title: 'Commands', description: 'Run one after the other' },
        continueOnError: { type: 'boolean', title: 'Continue when a command fails' },
      },
    },
  },
  {
    type: 'http',
    title: 'HTTP request',
    available: true,
    nested: false,
    configSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], default: 'GET', title: 'Method' },
        url: { type: 'string', title: 'URL' },
        headers: { type: 'object', additionalProperties: { type: 'string' }, title: 'Headers' },
        body: { type: 'string', format: 'multiline', title: 'Body' },
        expectStatus: { type: 'integer', minimum: 100, maximum: 599, title: 'Expected status' },
      },
    },
  },
  {
    type: 'flow',
    title: 'Flow',
    available: true,
    nested: false,
    configSchema: {
      type: 'object',
      required: ['flow'],
      properties: {
        flow: { type: 'string', title: 'Flow' },
        input: { type: 'object', title: 'Input' },
        wait: { type: 'boolean', default: true, title: 'Wait for the run to end' },
      },
    },
  },
];

/**
 * The kinds the editor offers. Assumed: the server's `GET /definitions/schema` answer may carry `kinds:
 * [{ type, title, configSchema, available }]` beside the JSON Schema of the document; when it does not, the built-in
 * kinds are described here and, with the flows plugin installed, every available step type of its registry whose ports
 * are `out` only (a plugin's own, such as `messaging.send`) is offered, its settings under `run.with`.
 */
export function kindsOf(schema: Record<string, unknown> | null, steps: Awaited<ReturnType<typeof getFlowSteps>>, flowsInstalled: boolean): JobKind[] {
  const served = schema && Array.isArray((schema as { kinds?: unknown }).kinds) ? ((schema as { kinds: Record<string, unknown>[] }).kinds) : null;
  if (served) {
    return served.map(k => ({
      type: String(k.type), title: String(k.title ?? k.type), configSchema: (k.configSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>,
      available: k.available !== false, nested: !['command', 'http', 'flow'].includes(String(k.type)),
    })).filter(k => flowsInstalled || k.type !== 'flow');
  }
  const kinds = BUILT_IN.filter(k => flowsInstalled || k.type !== 'flow');
  if (flowsInstalled) {
    for (const step of steps ?? []) {
      if (/^(trigger|control|action)\./.test(step.type) || !step.available) continue;
      if (step.ports.length !== 1 || step.ports[0] !== 'out') continue;
      kinds.push({ type: step.type, title: step.title, configSchema: step.configSchema, available: true, nested: true });
    }
  }
  return kinds;
}
