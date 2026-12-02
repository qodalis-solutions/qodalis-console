import { apiFetch, ApiError } from './client';
import type {
  PluginDeclarations,
  PluginDependencyGraph,
  PluginDependencyKind,
  PluginDependencyState,
  PluginDependencyStatus,
  PluginGraphEdge,
  PluginGraphNode,
} from '../types';

/** The servers' plugin dependency graph (admin read). */
export const PLUGIN_DEPENDENCIES_API = '/api/v1/qcli/plugins/dependencies';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v) : undefined;

const KINDS: readonly PluginDependencyKind[] = ['requires', 'optional', 'capability'];
const STATUSES: readonly PluginDependencyStatus[] = ['ok', 'missing', 'incompatible', 'not-loaded', 'cycle', 'invalid'];

/** `{ id: range }` with string ranges only; undefined when not an object. */
function rangeMap(value: unknown): Record<string, string> | undefined {
  if (!isObject(value)) return undefined;
  const map: Record<string, string> = {};
  for (const [id, range] of Object.entries(value)) {
    if (typeof range === 'string') map[id] = range;
    // The object form `{ range, order: 'before' }`, normalized to the string form
    else if (isObject(range)) map[id] = `${range.order === 'before' ? 'before:' : ''}${typeof range.range === 'string' ? range.range : '*'}`;
  }
  return map;
}

/** The four declarations present on a record (absent ones left out, so old servers add nothing). */
export function readDeclarations(value: Json): PluginDeclarations {
  const requires = rangeMap(value.requires);
  const optional = rangeMap(value.optional);
  const requiresCapability = strings(value.requiresCapability);
  const provides = strings(value.provides);
  return {
    ...(requires ? { requires } : {}),
    ...(optional ? { optional } : {}),
    ...(requiresCapability ? { requiresCapability } : {}),
    ...(provides ? { provides } : {}),
  };
}

/** Whether a record declares anything (an empty declaration counts: the server knows dependencies). */
export function hasDeclarations(value: PluginDeclarations): boolean {
  return value.requires !== undefined || value.optional !== undefined || value.requiresCapability !== undefined || value.provides !== undefined;
}

/** A `requires` value split: `before:^1.2` → `{ range: '^1.2', order: 'before' }`; `*` and empty are any version. */
export function splitRange(value: string): { range: string; order?: 'before' } {
  const before = /^before:/i.test(value);
  const range = (before ? value.slice('before:'.length) : value).trim();
  return { range: range || '*', ...(before ? { order: 'before' as const } : {}) };
}

export function readDependencyState(value: unknown): PluginDependencyState | null {
  if (!isObject(value) || typeof value.id !== 'string' || !value.id) return null;
  const kind = KINDS.includes(value.kind as PluginDependencyKind) ? (value.kind as PluginDependencyKind) : 'requires';
  const status = STATUSES.includes(value.status as PluginDependencyStatus) ? (value.status as PluginDependencyStatus) : 'invalid';
  const providedBy = strings(value.providedBy);
  return {
    kind,
    id: value.id,
    ...(optionalText(value.range) ? { range: value.range as string } : {}),
    ...(value.order === 'before' ? { order: 'before' as const } : {}),
    status,
    ...(optionalText(value.version) ? { version: value.version as string } : {}),
    ...(providedBy ? { providedBy } : {}),
    ...(optionalText(value.message) ? { message: value.message as string } : {}),
  };
}

/** The dependency states and dependents of a record; absent fields stay absent. */
export function readDependencyFields(value: Json): { dependencies?: PluginDependencyState[]; dependents?: string[] } {
  const dependencies = Array.isArray(value.dependencies)
    ? value.dependencies.map(readDependencyState).filter((d): d is PluginDependencyState => d !== null)
    : undefined;
  const dependents = strings(value.dependents);
  return { ...(dependencies ? { dependencies } : {}), ...(dependents ? { dependents } : {}) };
}

/**
 * The rows the Dependencies section lists: the server's states, else the declarations (status unknown until the
 * server reports it).
 */
export function dependencyRows(plugin: PluginDeclarations & { dependencies?: PluginDependencyState[] }): Array<Omit<PluginDependencyState, 'status'> & { status?: PluginDependencyStatus }> {
  if (plugin.dependencies) return plugin.dependencies;
  const rows: Array<Omit<PluginDependencyState, 'status'>> = [];
  for (const [id, value] of Object.entries(plugin.requires ?? {})) rows.push({ kind: 'requires', id, ...splitRange(value) });
  for (const [id, value] of Object.entries(plugin.optional ?? {})) rows.push({ kind: 'optional', id, range: splitRange(value).range });
  for (const id of plugin.requiresCapability ?? []) rows.push({ kind: 'capability', id });
  return rows;
}

/** The hard dependencies a plugin waits for (not `ok`): the reason it is `needs-dependencies`. */
export function unmetDependencies(dependencies: readonly PluginDependencyState[] | undefined): PluginDependencyState[] {
  return (dependencies ?? []).filter(d => d.status !== 'ok' && d.kind !== 'optional');
}

function readNode(value: unknown): PluginGraphNode | null {
  if (!isObject(value) || typeof value.id !== 'string' || !value.id) return null;
  const provides = strings(value.provides);
  return {
    id: value.id,
    ...(optionalText(value.package) ? { package: value.package as string } : {}),
    ...(optionalText(value.version) ? { version: value.version as string } : {}),
    status: optionalText(value.status) ?? 'loaded',
    ...(optionalText(value.source) ? { source: value.source as string } : {}),
    ...(provides ? { provides } : {}),
  };
}

function readEdge(value: unknown): PluginGraphEdge | null {
  if (!isObject(value) || typeof value.from !== 'string' || typeof value.to !== 'string' || !value.from || !value.to) return null;
  return {
    from: value.from,
    to: value.to,
    kind: KINDS.includes(value.kind as PluginDependencyKind) ? (value.kind as PluginDependencyKind) : 'requires',
    ...(optionalText(value.range) ? { range: value.range as string } : {}),
    ...(optionalText(value.capability) ? { capability: value.capability as string } : {}),
    ...(value.order === 'before' ? { order: 'before' as const } : {}),
    status: STATUSES.includes(value.status as PluginDependencyStatus) ? (value.status as PluginDependencyStatus) : 'ok',
    ...(optionalText(value.version) ? { version: value.version as string } : {}),
    ...(optionalText(value.message) ? { message: value.message as string } : {}),
  };
}

/**
 * The plugins and who requires whom; null on servers without dependencies (404/405, or older servers that read
 * `dependencies` as a plugin id and answer "Plugin not found"). Edges to nodes the server did not list get a
 * `missing` node.
 */
export async function getPluginDependencyGraph(): Promise<PluginDependencyGraph | null> {
  let res: unknown;
  try {
    res = await apiFetch<unknown>(PLUGIN_DEPENDENCIES_API);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
  if (!isObject(res) || !Array.isArray(res.nodes)) return null;
  const nodes = res.nodes.map(readNode).filter((n): n is PluginGraphNode => n !== null);
  const edges = (Array.isArray(res.edges) ? res.edges : []).map(readEdge).filter((e): e is PluginGraphEdge => e !== null);
  const ids = new Set(nodes.map(n => n.id));
  for (const edge of edges) {
    for (const id of [edge.from, edge.to]) {
      if (!ids.has(id)) {
        ids.add(id);
        nodes.push({ id, status: 'missing' });
      }
    }
  }
  return { nodes, edges };
}
