import { validateAgainstSchema, type JsonSchemaSubset } from '@qodalis/console-kit';
import type { FlowDefinition, FlowIssue, FlowNode } from '../types';
import { NODE_ID_PATTERN, TRIGGER_ID, isTrigger, type Catalog } from './definition';
import { taskConfigProblems } from './taskRules';

/** A problem of a node or of the flow. `local` ones come from the checks the page makes itself, as you type. */
export interface BuilderIssue extends FlowIssue {
  local?: true;
}

/** The "When it fails" settings (spec section 4, `policy`). */
export const POLICY_SCHEMA: JsonSchemaSubset = {
  type: 'object',
  properties: {
    retries: { type: 'integer', minimum: 0, maximum: 10, default: 0 },
    retryDelay: { type: 'string', format: 'duration', default: '30s' },
    retryStrategy: { type: 'string', enum: ['fixed', 'linear', 'exponential'], default: 'fixed' },
    timeout: { type: 'string', format: 'duration', default: '5m' },
    onError: { type: 'string', enum: ['fail', 'continue', 'branch'] },
  },
};

const isRequired = (problem: unknown) => typeof problem === 'object' && problem !== null && (problem as { key?: string }).key === 'formRequired';

/** The checks the server would also make that need no round trip: ids, known types, required and invalid settings. */
export function localIssues(def: FlowDefinition, catalog: Catalog): BuilderIssue[] {
  const issues: BuilderIssue[] = [];
  const push = (issue: Omit<BuilderIssue, 'severity' | 'message' | 'local'>) => issues.push({ ...issue, severity: 'error', message: '', local: true });
  for (const node of def.nodes) {
    const trigger = isTrigger(node, catalog);
    if (trigger ? node.id !== TRIGGER_ID : !NODE_ID_PATTERN.test(node.id) || node.id === TRIGGER_ID) push({ nodeId: node.id, code: 'invalid_id' });
    const entry = catalog.find(e => e.type === node.type);
    if (!entry || !entry.available) {
      push({ nodeId: node.id, code: 'unknown_type' });
      continue;
    }
    for (const [field, problem] of Object.entries(validateAgainstSchema(entry.configSchema as JsonSchemaSubset, node.config ?? {}))) {
      push({ nodeId: node.id, field, code: isRequired(problem) ? 'missing_field' : 'invalid_field' });
    }
    for (const field of Object.keys(taskConfigProblems(node.type, node.config ?? {}))) push({ nodeId: node.id, field, code: 'invalid_field' });
    if (node.policy) {
      for (const field of Object.keys(validateAgainstSchema(POLICY_SCHEMA, node.policy as Record<string, unknown>))) push({ nodeId: node.id, field: `policy.${field}`, code: 'invalid_field' });
    }
  }
  return issues;
}

const keyOf = (i: FlowIssue) => `${i.nodeId ?? ''}|${i.edgeId ?? ''}|${i.field ?? ''}|${i.code}`;

/** The local issues and the server's, the server's text winning where both name the same problem. */
export function mergeIssues(local: BuilderIssue[], server: FlowIssue[]): BuilderIssue[] {
  const serverKeys = new Set(server.map(keyOf));
  return [...server, ...local.filter(i => !serverKeys.has(keyOf(i)))];
}

/** Issues by node id; the ones about the flow itself are under ''. */
export function issuesByNode(issues: BuilderIssue[]): Map<string, BuilderIssue[]> {
  const map = new Map<string, BuilderIssue[]>();
  for (const issue of issues) map.set(issue.nodeId ?? '', [...(map.get(issue.nodeId ?? '') ?? []), issue]);
  return map;
}

export const hasErrors = (issues: BuilderIssue[]) => issues.some(i => i.severity === 'error');

/** Nodes with a setting that is missing or invalid (what keeps Save off). */
export function invalidNodes(def: FlowDefinition, catalog: Catalog): FlowNode[] {
  const bad = new Set(localIssues(def, catalog).filter(i => i.code === 'missing_field' || i.code === 'invalid_field').map(i => i.nodeId));
  return def.nodes.filter(n => bad.has(n.id));
}

/** Nodes of a type the server does not list or lists as unavailable (what keeps Publish off, not Save). */
export function unavailableNodes(def: FlowDefinition, catalog: Catalog): FlowNode[] {
  return def.nodes.filter(n => !catalog.find(e => e.type === n.type)?.available);
}

/** The flow's limits (shown in its settings panel): the ranges the server accepts. */
export const LIMITS_SCHEMA: JsonSchemaSubset = {
  type: 'object',
  properties: {
    maxConcurrentRuns: { type: 'integer', minimum: 1, maximum: 100 },
    overlap: { type: 'string', enum: ['queue', 'skip'] },
    maxQueued: { type: 'integer', minimum: 1, maximum: 100000 },
  },
};

/** True while the flow's limits are out of range (what keeps Save and Publish off, as {@link invalidNodes} does for steps). */
export const invalidLimits = (def: FlowDefinition): boolean => Object.keys(validateAgainstSchema(LIMITS_SCHEMA, (def.limits ?? {}) as Record<string, unknown>)).length > 0;
