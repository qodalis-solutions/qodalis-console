import type { SchemaFormVariable } from '@qodalis/console-kit';
import type { FlowActors, FlowDefinition, FlowEdge, FlowLimits, FlowNode, FlowPolicy, FlowPosition, StepCatalogEntry } from '../types';

import { NODE_WIDTH } from './autoLayout';
import { bandAt, laneBands } from './LaneBand';

/** Pure editing of a flow definition (spec section 4). Every function returns a new definition and never mutates its input. */

export type Catalog = readonly StepCatalogEntry[];

export const TRIGGER_ID = 'trigger';
export const NODE_ID_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const RESERVED_IDS = [TRIGGER_ID, 'end'];

export const emptyDefinition = (): FlowDefinition => ({ schema: 1, nodes: [{ id: TRIGGER_ID, type: 'trigger.manual', config: {} }], edges: [] });

const entryOf = (type: string, catalog: Catalog) => catalog.find(e => e.type === type);

/** The group of a node's type: the catalog's, else the type's prefix (`trigger.event` → `trigger`). */
export const groupOf = (type: string, catalog: Catalog): string => entryOf(type, catalog)?.group ?? type.split('.')[0];
export const isTriggerType = (type: string, catalog: Catalog) => groupOf(type, catalog) === 'trigger';
export const isTrigger = (node: Pick<FlowNode, 'type'>, catalog: Catalog) => isTriggerType(node.type, catalog);

export function triggerOf(def: FlowDefinition, catalog: Catalog = []): FlowNode | undefined {
  return def.nodes.find(n => n.id === TRIGGER_ID) ?? def.nodes.find(n => isTrigger(n, catalog));
}

/** `control.if` → `if`. */
export const shortName = (type: string) => type.split('.').pop() ?? type;

/** The `default` of each property of a settings schema. */
export function defaultConfig(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const properties = (schema?.properties ?? {}) as Record<string, { default?: unknown }>;
  for (const [key, prop] of Object.entries(properties)) if (prop && prop.default !== undefined) out[key] = prop.default;
  return out;
}

const taken = (def: FlowDefinition, id: string) => def.nodes.some(n => n.id === id);

/** `base`, `base_2`, `base_3`… (a reserved id starts at `_2`), cut to fit the id pattern. */
export function uniqueNodeId(def: FlowDefinition, base: string): string {
  let clean = base.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (!/^[a-z]/.test(clean)) clean = `n_${clean}`;
  clean = clean.slice(0, 34);
  if (!RESERVED_IDS.includes(clean) && !taken(def, clean)) return clean;
  for (let n = 2; ; n++) {
    const id = `${clean}_${n}`;
    if (!taken(def, id)) return id;
  }
}

export function nextEdgeId(def: FlowDefinition): string {
  const ids = new Set(def.edges.map(e => e.id));
  for (let n = def.edges.length + 1; ; n++) if (!ids.has(`e${n}`)) return `e${n}`;
}

/** A step node of `type` (not a trigger: see {@link changeTrigger}) with the schema's defaults as its config. */
export function addNode(def: FlowDefinition, type: string, position: FlowPosition, catalog: Catalog): FlowDefinition {
  if (isTriggerType(type, catalog)) return def;
  const entry = entryOf(type, catalog);
  const node: FlowNode = { id: uniqueNodeId(def, shortName(type)), type, config: defaultConfig(entry?.configSchema), position };
  // What the step needs the flow to hold (`jobs.trigger` needs jobs:manage): the flow grants it, as the server requires
  const needs = (entry?.requiredPermissions ?? []).filter(p => !(def.permissions ?? []).includes(p));
  return { ...def, ...(needs.length > 0 ? { permissions: [...(def.permissions ?? []), ...needs] } : {}), nodes: [...def.nodes, node] };
}

/** Replaces the trigger by another trigger type (the id, name and position stay; the config starts from the defaults). */
export function changeTrigger(def: FlowDefinition, type: string, catalog: Catalog): FlowDefinition {
  if (!isTriggerType(type, catalog)) return def;
  const current = triggerOf(def, catalog);
  if (!current || current.type === type) return def;
  const next: FlowNode = { ...current, type, config: defaultConfig(entryOf(type, catalog)?.configSchema) };
  return { ...def, nodes: def.nodes.map(n => (n === current ? next : n)) };
}

/** Removes a node and its edges; the trigger cannot be removed. */
export function removeNode(def: FlowDefinition, id: string, catalog: Catalog = []): FlowDefinition {
  const node = def.nodes.find(n => n.id === id);
  if (!node || id === TRIGGER_ID || isTrigger(node, catalog)) return def;
  return { ...def, nodes: def.nodes.filter(n => n.id !== id), edges: def.edges.filter(e => e.from !== id && e.to !== id) };
}

export type NodeIdProblem = 'pattern' | 'reserved' | 'taken';

/** Why `newId` cannot be the id of node `id` (null when it can). */
export function checkNodeId(def: FlowDefinition, id: string, newId: string): NodeIdProblem | null {
  if (newId === id) return null;
  if (!NODE_ID_PATTERN.test(newId)) return 'pattern';
  if (RESERVED_IDS.includes(newId)) return 'reserved';
  if (taken(def, newId)) return 'taken';
  return null;
}

/** Gives a node a new id, rewriting its edges; unchanged when the id is refused ({@link checkNodeId}) or the node is the trigger. */
export function renameNode(def: FlowDefinition, id: string, newId: string): FlowDefinition {
  if (id === TRIGGER_ID || newId === id || checkNodeId(def, id, newId) || !taken(def, id)) return def;
  return {
    ...def,
    nodes: def.nodes.map(n => (n.id === id ? { ...n, id: newId } : n)),
    edges: def.edges.map(e => ({ ...e, from: e.from === id ? newId : e.from, to: e.to === id ? newId : e.to })),
  };
}

/** The ports of a node: its type's (for a switch one per case, then `default`), plus `error` unless it is a trigger, end or fail. */
export function portsOf(node: FlowNode, catalog: Catalog): string[] {
  const entry = entryOf(node.type, catalog);
  let ports: string[];
  if (node.type === 'control.switch') {
    const cases = Array.isArray(node.config.cases) ? (node.config.cases as unknown[]).filter((c): c is string => typeof c === 'string' && c !== '') : [];
    ports = [...new Set(cases)].map(c => `case:${c}`);
    ports.push('default');
  } else if (node.type === 'human.task') {
    // One port per outcome (default approve and reject), `timeout` when the task has a due time
    ports = taskOutcomeNames(node);
    if (typeof node.config.due === 'string' && node.config.due.trim() !== '') ports.push('timeout');
  } else {
    ports = entry ? [...entry.ports] : ['out'];
  }
  const noError = isTrigger(node, catalog) || node.type === 'control.end' || node.type === 'control.fail';
  return noError ? ports : [...ports.filter(p => p !== 'error'), 'error'];
}

export const DEFAULT_OUTCOMES = [{ name: 'approve', title: 'Approve' }, { name: 'reject', title: 'Reject', style: 'danger' }];

/** The outcomes of a task step as written (the default pair when it has none). */
export function taskOutcomes(node: FlowNode): { name: string; title?: string; style?: string }[] {
  const list = node.config?.outcomes;
  if (!Array.isArray(list)) return DEFAULT_OUTCOMES.map(o => ({ ...o }));
  return list.filter((o): o is { name: string } => !!o && typeof o === 'object' && typeof (o as { name?: unknown }).name === 'string') as { name: string; title?: string; style?: string }[];
}
const taskOutcomeNames = (node: FlowNode) => [...new Set(taskOutcomes(node).map(o => o.name).filter(Boolean))];

/** Why an outcome name is refused: letters, digits and `_` starting with a letter; not taken; not `timeout` or `error`. */
export function checkOutcomeName(name: string, others: string[]): 'invalid' | 'reserved' | 'taken' | null {
  if (!/^[a-z][a-zA-Z0-9_]{0,39}$/.test(name)) return 'invalid';
  if (name === 'timeout' || name === 'error') return 'reserved';
  return others.includes(name) ? 'taken' : null;
}

/**
 * What the settings panel did to one port name, so that edges are never matched by position:
 * `rename` moves the edges of `from` to `to`; an empty `to` (the name is being typed) takes them off the definition,
 * the caller keeps them and passes them back as `keep` with `from: ''` once the name is valid; `remove` drops the edges of that name.
 */
export type PortChange = { rename: { from: string; to: string; keep?: FlowEdge[] } } | { remove: string };

function changePort(edges: FlowEdge[], id: string, prefix: string, change?: PortChange): FlowEdge[] {
  if (!change) return edges;
  if ('remove' in change) return edges.filter(e => !(e.from === id && e.port === prefix + change.remove));
  const { from, to, keep } = change.rename;
  const kept = from === '' && to !== '' && keep ? keep.filter(k => k.from === id).map(k => ({ ...k, port: prefix + to })) : [];
  const moved = edges.flatMap(e => {
    if (e.from !== id || from === '' || e.port !== prefix + from) return [e];
    return to === '' ? [] : [{ ...e, port: prefix + to }];
  });
  return [...moved, ...kept];
}

/** Sets a task step's outcomes. `change` says which outcome was renamed or removed (see {@link PortChange}); without it the edges stay. */
export function setOutcomes(def: FlowDefinition, id: string, outcomes: { name: string; title?: string; style?: string }[], catalog: Catalog, change?: PortChange): FlowDefinition {
  const node = def.nodes.find(n => n.id === id);
  if (!node) return def;
  const edges = changePort(def.edges, id, '', change);
  const clean = outcomes.map(o => ({ name: o.name, ...(o.title ? { title: o.title } : {}), ...(o.style && o.style !== 'default' ? { style: o.style } : {}) }));
  return pruneEdges(updateConfig({ ...def, edges }, id, { ...node.config, outcomes: clean }, catalog), catalog);
}

/** A node's lane (empty removes it). */
export function setLane(def: FlowDefinition, id: string, lane: string): FlowDefinition {
  return { ...def, nodes: def.nodes.map(n => {
    if (n.id !== id) return n;
    const { lane: _old, ...rest } = n;
    void _old;
    return lane.trim() ? { ...rest, lane } : rest;
  }) };
}

export function canConnect(def: FlowDefinition, from: string, port: string, to: string, catalog: Catalog): boolean {
  const source = def.nodes.find(n => n.id === from);
  const target = def.nodes.find(n => n.id === to);
  if (!source || !target || isTrigger(target, catalog) || to === TRIGGER_ID) return false;
  return portsOf(source, catalog).includes(port);
}

/** An edge from `from`'s `port` to `to`; it replaces the edge that port had. Unchanged when it is refused ({@link canConnect}). */
export function connect(def: FlowDefinition, from: string, port: string, to: string, catalog: Catalog): FlowDefinition {
  if (!canConnect(def, from, port, to, catalog)) return def;
  const kept = def.edges.filter(e => !(e.from === from && e.port === port));
  const edge: FlowEdge = { id: nextEdgeId({ ...def, edges: kept }), from, to, port };
  return { ...def, edges: [...kept, edge] };
}

export const disconnect = (def: FlowDefinition, edgeId: string): FlowDefinition => ({ ...def, edges: def.edges.filter(e => e.id !== edgeId) });

/** The edge leaving `port` of `from`, if any. */
export const edgeFrom = (def: FlowDefinition, from: string, port: string): FlowEdge | undefined => def.edges.find(e => e.from === from && e.port === port);

export function moveNode(def: FlowDefinition, id: string, position: FlowPosition): FlowDefinition {
  // A step with a lane dropped into another lane's band takes that lane
  const moving = def.nodes.find(n => n.id === id);
  const target = moving?.lane ? bandAt(laneBands(def), position.x + NODE_WIDTH / 2) : undefined;
  const lane = target && target.lane !== moving!.lane ? target.lane : moving?.lane;
  return { ...def, nodes: def.nodes.map(n => (n.id === id ? { ...n, position, ...(lane ? { lane } : {}) } : n)) };
}

/** Edges leaving a port their node no longer has (a removed switch case) are dropped. */
export function pruneEdges(def: FlowDefinition, catalog: Catalog): FlowDefinition {
  const ports = new Map(def.nodes.map(n => [n.id, new Set(portsOf(n, catalog))]));
  const edges = def.edges.filter(e => ports.get(e.from)?.has(e.port) && ports.has(e.to));
  return edges.length === def.edges.length ? def : { ...def, edges };
}

export function updateConfig(def: FlowDefinition, id: string, config: Record<string, unknown>, catalog: Catalog = []): FlowDefinition {
  return pruneEdges({ ...def, nodes: def.nodes.map(n => (n.id === id ? { ...n, config } : n)) }, catalog);
}

/** Sets a node's policy; members that are undefined, and an empty policy, are left out. */
export function updatePolicy(def: FlowDefinition, id: string, policy: FlowPolicy): FlowDefinition {
  const clean = Object.fromEntries(Object.entries(policy).filter(([, v]) => v !== undefined && v !== '')) as FlowPolicy;
  return {
    ...def,
    nodes: def.nodes.map(n => {
      if (n.id !== id) return n;
      const { policy: _old, ...rest } = n;
      void _old;
      return Object.keys(clean).length > 0 ? { ...rest, policy: clean } : rest;
    }),
  };
}

/** The display name of a node (an empty name removes it). */
export function setName(def: FlowDefinition, id: string, name: string): FlowDefinition {
  return {
    ...def,
    nodes: def.nodes.map(n => {
      if (n.id !== id) return n;
      const { name: _old, ...rest } = n;
      void _old;
      return name.trim() ? { ...rest, name } : rest;
    }),
  };
}

/** Sets the cases of a `control.switch`. `change` says which case was renamed or removed (see {@link PortChange}); without it the edges stay. */
export function setCases(def: FlowDefinition, id: string, cases: string[], catalog: Catalog, change?: PortChange): FlowDefinition {
  const node = def.nodes.find(n => n.id === id);
  if (!node) return def;
  const edges = changePort(def.edges, id, 'case:', change);
  return pruneEdges(updateConfig({ ...def, edges }, id, { ...node.config, cases }, catalog), catalog);
}

/** The flow's own settings: variables, permissions and limits (empty ones are left out). */
export function setFlowSettings(def: FlowDefinition, patch: { variables?: Record<string, unknown>; permissions?: string[]; limits?: FlowLimits; runners?: FlowActors | null }): FlowDefinition {
  const { runners, ...rest } = patch;
  const next: FlowDefinition = { ...def, ...rest, ...(runners ? { runners } : {}) };
  if (patch.variables !== undefined && Object.keys(patch.variables).length === 0) delete next.variables;
  if (patch.permissions !== undefined && patch.permissions.length === 0) delete next.permissions;
  if (patch.limits !== undefined && Object.keys(patch.limits).length === 0) delete next.limits;
  if ('runners' in patch && (!runners || Object.keys(runners).length === 0)) delete next.runners;
  return next;
}

// --- Graph ---

/** The ids of the nodes from which `id` can be reached (not `id` itself, unless it is on a cycle). */
export function upstreamOf(def: FlowDefinition, id: string): Set<string> {
  const found = new Set<string>();
  const queue = [id];
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const e of def.edges) {
      if (e.to === current && !found.has(e.from)) {
        found.add(e.from);
        queue.push(e.from);
      }
    }
  }
  found.delete(id);
  return found;
}

// --- Variables offered to expression and template fields ---

const TRIGGER_VARIABLES: Record<string, { path: string; type?: string }[]> = {
  manual: [{ path: 'trigger.input', type: 'object' }],
  event: [
    { path: 'trigger.data', type: 'object' }, { path: 'trigger.event', type: 'string' }, { path: 'trigger.id', type: 'string' },
    { path: 'trigger.source', type: 'string' }, { path: 'trigger.correlationId', type: 'string' },
  ],
  schedule: [{ path: 'trigger.scheduledAt', type: 'string' }],
  // The tasks plugin's trigger: the run's input is { event, task, comment?, actor }
  task: [
    { path: 'trigger.input', type: 'object' }, { path: 'trigger.input.event', type: 'string' },
    { path: 'trigger.input.task', type: 'object' }, { path: 'trigger.input.task.ref', type: 'string' }, { path: 'trigger.input.task.title', type: 'string' },
    { path: 'trigger.input.task.projectKey', type: 'string' }, { path: 'trigger.input.task.status.name', type: 'string' },
    { path: 'trigger.input.comment.body', type: 'string' }, { path: 'trigger.input.actor.name', type: 'string' }, { path: 'trigger.input.actor.kind', type: 'string' },
  ],
};

/** What an expression or template at node `nodeId` can read: the trigger's data, outputs of earlier nodes, and `vars`. */
export function availableVariables(def: FlowDefinition, nodeId: string, catalog: Catalog, secretsLabel = 'secrets'): SchemaFormVariable[] {
  const out: SchemaFormVariable[] = [];
  const seen = new Set<string>();
  const add = (v: SchemaFormVariable) => {
    if (!seen.has(v.path)) {
      seen.add(v.path);
      out.push(v);
    }
  };
  const trigger = triggerOf(def, catalog);
  const kind = trigger?.type.replace(/^trigger\./, '') ?? 'manual';
  for (const v of TRIGGER_VARIABLES[kind] ?? []) add(v);

  const upstream = upstreamOf(def, nodeId);
  const earlier = def.nodes.filter(n => upstream.has(n.id) && !isTrigger(n, catalog));
  for (const n of earlier) {
    add({ path: `steps.${n.id}.output`, label: n.name, type: 'object' });
    const props = (entryOf(n.type, catalog)?.outputSchema?.properties ?? {}) as Record<string, { type?: string }>;
    for (const [key, prop] of Object.entries(props)) add({ path: `steps.${n.id}.output.${key}`, type: prop?.type });
  }

  for (const name of Object.keys(def.variables ?? {})) add({ path: `vars.${name}` });
  for (const n of earlier) {
    if (n.type !== 'control.set') continue;
    const values = n.config.values;
    if (values && typeof values === 'object' && !Array.isArray(values)) for (const name of Object.keys(values)) add({ path: `vars.${name}` });
  }
  // The root `secrets` exists only in the steps whose type allows it (spec 22.2)
  const node = def.nodes.find(n => n.id === nodeId);
  if (node && entryOf(node.type, catalog)?.secrets) add({ path: 'secrets.name', label: secretsLabel });
  return out;
}

// --- The card's one-line summary ---

const text = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));

/** One line about what a node does (the condition, the command, `GET https://…`, the event…), at most 80 characters. */
export function nodeSummary(node: FlowNode): string {
  const c = node.config ?? {};
  let line: string;
  switch (node.type) {
    case 'control.if': line = text(c.condition); break;
    case 'control.switch': line = text(c.value); break;
    case 'control.set': line = c.values && typeof c.values === 'object' ? Object.keys(c.values as object).join(', ') : ''; break;
    case 'control.wait': line = text(c.duration) || (c.until ? `→ ${text(c.until)}` : ''); break;
    case 'action.command': line = text(c.command); break;
    case 'action.http': line = c.url ? `${text(c.method) || 'GET'} ${text(c.url)}` : ''; break;
    case 'action.publishEvent': line = text(c.event); break;
    case 'action.notify': line = text(c.title); break;
    case 'cache.invalidate': line = [text(c.namespace), ...(Array.isArray(c.tags) ? c.tags.map(x => `#${text(x)}`) : []), ...(Array.isArray(c.keys) ? c.keys.map(text) : [])].filter(Boolean).join(' '); break;
    case 'control.fail': line = text(c.message); break;
    case 'trigger.event': line = text(c.event); break;
    case 'trigger.schedule': line = text(c.cron); break;
    default: {
      const first = ['command', 'url', 'event', 'title', 'message', 'condition', 'value', 'name', 'job', 'channel', 'ref', 'project'].find(k => typeof c[k] === 'string' && c[k] !== '');
      line = first ? text(c[first]) : '';
    }
  }
  line = line.replace(/\s+/g, ' ').trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}
