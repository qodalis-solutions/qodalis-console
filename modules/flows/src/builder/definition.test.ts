import { describe, expect, it } from 'vitest';
import type { FlowDefinition } from '../types';
import { CATALOG, MESSAGING_SEND } from '../test/catalog';
import {
  addNode, availableVariables, canConnect, changeTrigger, checkNodeId, connect, disconnect, emptyDefinition, moveNode, nodeSummary, portsOf, removeNode, renameNode, setCases, setFlowSettings, setName, setOutcomes,
  triggerOf, uniqueNodeId, updateConfig, updatePolicy, upstreamOf,
} from './definition';

const C = [...CATALOG, MESSAGING_SEND];
const at = { x: 10, y: 20 };

/** trigger → check (if) → true: tell (command) / false: log (set); tell → done (end) */
function sample(): FlowDefinition {
  let def = emptyDefinition();
  def = addNode(def, 'control.if', at, C);
  def = addNode(def, 'action.command', at, C);
  def = addNode(def, 'control.set', at, C);
  def = connect(def, 'trigger', 'out', 'if', C);
  def = connect(def, 'if', 'true', 'command', C);
  def = connect(def, 'if', 'false', 'set', C);
  return def;
}

describe('emptyDefinition', () => {
  it('is a manual trigger with the id trigger', () => {
    expect(emptyDefinition()).toEqual({ schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }], edges: [] });
  });
});

describe('addNode', () => {
  it('uses the type’s short name as the id, then _2, _3…', () => {
    let def = emptyDefinition();
    def = addNode(def, 'control.if', at, C);
    def = addNode(def, 'control.if', at, C);
    def = addNode(def, 'control.if', at, C);
    expect(def.nodes.map(n => n.id)).toEqual(['trigger', 'if', 'if_2', 'if_3']);
  });

  it('starts the config from the schema’s defaults and sets the position', () => {
    const def = addNode(emptyDefinition(), 'action.http', at, C);
    expect(def.nodes[1]).toEqual({ id: 'http', type: 'action.http', config: { method: 'GET' }, position: at });
    expect(addNode(emptyDefinition(), 'control.if', at, C).nodes[1].config).toEqual({});
  });

  it('never gives the reserved ids trigger and end', () => {
    expect(addNode(emptyDefinition(), 'control.end', at, C).nodes[1].id).toBe('end_2');
    expect(uniqueNodeId(emptyDefinition(), 'trigger')).toBe('trigger_2');
  });

  it('makes a valid id from a plugin type whose short name is odd', () => {
    expect(uniqueNodeId(emptyDefinition(), '9Lives-Now')).toBe('n_9lives_now');
    expect(uniqueNodeId(emptyDefinition(), 'x'.repeat(60)).length).toBeLessThanOrEqual(40);
  });

  it('does not add a trigger as a node, and does not change its input', () => {
    const before = emptyDefinition();
    expect(addNode(before, 'trigger.event', at, C)).toBe(before);
    addNode(before, 'control.if', at, C);
    expect(before.nodes).toHaveLength(1);
  });

  it('adds a plugin’s step type from the catalog alone', () => {
    expect(addNode(emptyDefinition(), 'messaging.send', at, C).nodes[1].id).toBe('send');
  });
});

describe('changeTrigger', () => {
  it('keeps the id, name and position and starts the new config from its defaults', () => {
    let def = emptyDefinition();
    def = { ...def, nodes: [{ ...def.nodes[0], name: 'Start', position: at }] };
    const next = changeTrigger(def, 'trigger.schedule', C);
    expect(next.nodes[0]).toEqual({ id: 'trigger', type: 'trigger.schedule', name: 'Start', position: at, config: { timeZone: 'UTC' } });
    expect(changeTrigger(def, 'control.if', C)).toBe(def);
    expect(changeTrigger(def, 'trigger.manual', C)).toBe(def);
  });
});

describe('removeNode', () => {
  it('removes the node and its edges', () => {
    const def = removeNode(sample(), 'if', C);
    expect(def.nodes.map(n => n.id)).toEqual(['trigger', 'command', 'set']);
    expect(def.edges).toEqual([]);
  });

  it('never removes the trigger', () => {
    const def = sample();
    expect(removeNode(def, 'trigger', C)).toBe(def);
    expect(removeNode(def, 'nope', C)).toBe(def);
  });
});

describe('renameNode', () => {
  it('rewrites the edges at both ends', () => {
    const def = renameNode(sample(), 'if', 'check');
    expect(def.nodes.map(n => n.id)).toEqual(['trigger', 'check', 'command', 'set']);
    expect(def.edges.map(e => [e.from, e.port, e.to])).toEqual([['trigger', 'out', 'check'], ['check', 'true', 'command'], ['check', 'false', 'set']]);
  });

  it.each([
    ['Check', 'pattern'], ['1a', 'pattern'], ['a-b', 'pattern'], ['', 'pattern'], ['a'.repeat(41), 'pattern'],
    ['trigger', 'reserved'], ['end', 'reserved'], ['command', 'taken'],
  ])('refuses %j (%s)', (newId, problem) => {
    const def = sample();
    expect(checkNodeId(def, 'if', newId)).toBe(problem);
    expect(renameNode(def, 'if', newId)).toBe(def);
  });

  it('accepts the pattern’s limits and its own id', () => {
    const def = sample();
    expect(checkNodeId(def, 'if', 'a'.repeat(40))).toBeNull();
    expect(checkNodeId(def, 'if', 'a1_b2')).toBeNull();
    expect(checkNodeId(def, 'if', 'if')).toBeNull();
  });

  it('does not rename the trigger', () => {
    const def = sample();
    expect(renameNode(def, 'trigger', 'start')).toBe(def);
  });
});

describe('portsOf', () => {
  const node = (type: string, config: Record<string, unknown> = {}) => ({ id: 'n', type, config });
  it('uses the type’s ports and adds error for steps', () => {
    expect(portsOf(node('control.if'), C)).toEqual(['true', 'false', 'error']);
    expect(portsOf(node('action.command'), C)).toEqual(['out', 'error']);
  });

  it('has no error port on a trigger, end or fail', () => {
    expect(portsOf(node('trigger.event'), C)).toEqual(['out']);
    expect(portsOf(node('control.end'), C)).toEqual([]);
    expect(portsOf(node('control.fail'), C)).toEqual([]);
  });

  it('gives a switch one port per case, then default, then error', () => {
    expect(portsOf(node('control.switch', { cases: ['a', 'b'] }), C)).toEqual(['case:a', 'case:b', 'default', 'error']);
    expect(portsOf(node('control.switch', {}), C)).toEqual(['default', 'error']);
    expect(portsOf(node('control.switch', { cases: ['a', '', 'a'] }), C)).toEqual(['case:a', 'default', 'error']);
  });

  it('knows a plugin’s step and falls back for an unknown type', () => {
    expect(portsOf(node('messaging.send'), C)).toEqual(['out', 'error']);
    expect(portsOf(node('mystery.thing'), C)).toEqual(['out', 'error']);
  });
});

describe('connect', () => {
  it('adds an edge with the next free id', () => {
    const def = sample();
    expect(def.edges.map(e => e.id)).toEqual(['e1', 'e2', 'e3']);
    const next = connect(def, 'command', 'out', 'set', C);
    expect(next.edges.at(-1)).toEqual({ id: 'e4', from: 'command', to: 'set', port: 'out' });
  });

  it('replaces the edge a port already had (a port has at most one)', () => {
    const def = connect(sample(), 'if', 'true', 'set', C);
    expect(def.edges.filter(e => e.from === 'if' && e.port === 'true')).toEqual([expect.objectContaining({ to: 'set' })]);
    expect(def.edges).toHaveLength(3);
    expect(new Set(def.edges.map(e => e.id)).size).toBe(3);
  });

  it('refuses an edge into a trigger, from or to an unknown node, and from an unknown port', () => {
    const def = sample();
    expect(connect(def, 'command', 'out', 'trigger', C)).toBe(def);
    expect(connect(def, 'nope', 'out', 'set', C)).toBe(def);
    expect(connect(def, 'command', 'out', 'nope', C)).toBe(def);
    expect(connect(def, 'command', 'true', 'set', C)).toBe(def);
    expect(connect(def, 'end_2', 'out', 'set', C)).toBe(def);
    expect(canConnect(def, 'command', 'out', 'set', C)).toBe(true);
    expect(canConnect(def, 'command', 'error', 'set', C)).toBe(true);
  });

  it('lets a node leave through its error port, and a trigger through out', () => {
    const def = connect(sample(), 'command', 'error', 'set', C);
    expect(def.edges.at(-1)).toMatchObject({ from: 'command', port: 'error', to: 'set' });
  });

  it('disconnect removes one edge', () => {
    const def = disconnect(sample(), 'e2');
    expect(def.edges.map(e => e.id)).toEqual(['e1', 'e3']);
  });
});

describe('removing a node removes its edges', () => {
  it('both those it leaves and those that enter it', () => {
    const def = removeNode(sample(), 'command', C);
    expect(def.edges.map(e => e.to)).toEqual(['if', 'set']);
  });
});

describe('moveNode, setName, updateConfig, updatePolicy', () => {
  it('moves a node', () => {
    expect(moveNode(sample(), 'if', { x: 1, y: 2 }).nodes.find(n => n.id === 'if')!.position).toEqual({ x: 1, y: 2 });
  });

  it('sets and clears the display name', () => {
    let def = setName(sample(), 'if', 'Big order?');
    expect(def.nodes.find(n => n.id === 'if')!.name).toBe('Big order?');
    def = setName(def, 'if', '  ');
    expect('name' in def.nodes.find(n => n.id === 'if')!).toBe(false);
  });

  it('replaces a config and drops the edges of ports that vanish', () => {
    let def = addNode(emptyDefinition(), 'control.switch', at, C);
    def = addNode(def, 'action.command', at, C);
    def = updateConfig(def, 'switch', { value: 'x', cases: ['a', 'b'] }, C);
    def = connect(def, 'switch', 'case:b', 'command', C);
    expect(def.edges).toHaveLength(1);
    def = updateConfig(def, 'switch', { value: 'x', cases: ['a'] }, C);
    expect(def.edges).toEqual([]);
    expect(def.nodes[1].config).toEqual({ value: 'x', cases: ['a'] });
  });

  it('sets a policy without empty members, and removes an empty one', () => {
    let def = updatePolicy(sample(), 'command', { retries: 2, retryDelay: undefined, timeout: '' });
    expect(def.nodes.find(n => n.id === 'command')!.policy).toEqual({ retries: 2 });
    def = updatePolicy(def, 'command', {});
    expect('policy' in def.nodes.find(n => n.id === 'command')!).toBe(false);
  });
});

describe('setCases', () => {
  function withSwitch() {
    let def = emptyDefinition();
    def = addNode(def, 'control.switch', at, C);
    for (const id of ['a', 'b', 'c']) def = { ...def, nodes: [...def.nodes, { id: `to_${id}`, type: 'action.command', config: {} }] };
    def = updateConfig(def, 'switch', { value: 'x', cases: ['a', 'b', 'c'] }, C);
    def = connect(def, 'switch', 'case:a', 'to_a', C);
    def = connect(def, 'switch', 'case:b', 'to_b', C);
    def = connect(def, 'switch', 'default', 'to_c', C);
    return def;
  }

  it('renaming a case keeps its edge on the new port', () => {
    const def = setCases(withSwitch(), 'switch', ['a', 'bee', 'c'], C, { rename: { from: 'b', to: 'bee' } });
    expect(def.edges.map(e => e.port).sort()).toEqual(['case:a', 'case:bee', 'default']);
    expect(def.edges.find(e => e.port === 'case:bee')!.to).toBe('to_b');
  });

  it('removing a case drops exactly its edge, the later cases keep theirs', () => {
    let def = withSwitch();
    def = connect(def, 'switch', 'case:c', 'to_c', C);
    def = setCases(def, 'switch', ['a', 'c'], C, { remove: 'b' });
    expect(def.edges.filter(e => e.from === 'switch').map(e => [e.port, e.to]).sort()).toEqual([['case:a', 'to_a'], ['case:c', 'to_c'], ['default', 'to_c']]);
  });

  it('adding a case adds a port', () => {
    const def = setCases(withSwitch(), 'switch', ['a', 'b', 'c', 'z'], C);
    expect(portsOf(def.nodes[1], C)).toEqual(['case:a', 'case:b', 'case:c', 'case:z', 'default', 'error']);
    expect(def.edges).toHaveLength(withSwitch().edges.length);
  });

  it('a case name emptied for a moment is handed back with its edges and typing a name restores them', () => {
    const emptied = setCases(withSwitch(), 'switch', ['a', '', 'c'], C, { rename: { from: 'b', to: '' } });
    expect(emptied.edges.some(e => e.port === 'case:b' || e.port === 'case:')).toBe(false);
    const parked = withSwitch().edges.filter(e => e.port === 'case:b');
    const back = setCases(emptied, 'switch', ['a', 'x', 'c'], C, { rename: { from: '', to: 'x', keep: parked } });
    expect(back.edges.find(e => e.port === 'case:x')!.to).toBe('to_b');
  });
});

describe('setOutcomes', () => {
  function withTask() {
    let def = emptyDefinition();
    def = addNode(def, 'human.task', at, C);
    for (const id of ['x', 'y', 'z']) def = { ...def, nodes: [...def.nodes, { id: `to_${id}`, type: 'action.command', config: {} }] };
    def = updateConfig(def, 'task', { outcomes: [{ name: 'approve' }, { name: 'reject' }, { name: 'escalate' }] }, C);
    def = connect(def, 'task', 'approve', 'to_x', C);
    def = connect(def, 'task', 'reject', 'to_y', C);
    def = connect(def, 'task', 'escalate', 'to_z', C);
    return def;
  }
  const out = (...names: string[]) => names.map(name => ({ name }));
  const routes = (def: FlowDefinition) => def.edges.filter(e => e.from === 'task').map(e => [e.port, e.to]).sort();

  it('removing an outcome drops exactly its edge', () => {
    const def = setOutcomes(withTask(), 'task', out('approve', 'escalate'), C, { remove: 'reject' });
    expect(routes(def)).toEqual([['approve', 'to_x'], ['escalate', 'to_z']]);
  });

  it('renaming an outcome keeps its edge', () => {
    const def = setOutcomes(withTask(), 'task', out('approve', 'deny', 'escalate'), C, { rename: { from: 'reject', to: 'deny' } });
    expect(routes(def)).toEqual([['approve', 'to_x'], ['deny', 'to_y'], ['escalate', 'to_z']]);
  });

  it('an outcome name emptied for a moment drops the edge from the definition, which the caller can restore', () => {
    const parked = withTask().edges.filter(e => e.port === 'reject');
    const emptied = setOutcomes(withTask(), 'task', out('approve', '', 'escalate'), C, { rename: { from: 'reject', to: '' } });
    expect(routes(emptied)).toEqual([['approve', 'to_x'], ['escalate', 'to_z']]);
    const back = setOutcomes(emptied, 'task', out('approve', 'deny', 'escalate'), C, { rename: { from: '', to: 'deny', keep: parked } });
    expect(routes(back)).toContainEqual(['deny', 'to_y']);
  });
});

describe('setFlowSettings', () => {
  it('sets variables, permissions and limits, and leaves out empty ones', () => {
    let def = setFlowSettings(emptyDefinition(), { variables: { region: 'eu' }, permissions: ['commands:execute'], limits: { overlap: 'skip' } });
    expect(def).toMatchObject({ variables: { region: 'eu' }, permissions: ['commands:execute'], limits: { overlap: 'skip' } });
    def = setFlowSettings(def, { variables: {}, permissions: [], limits: {} });
    expect(def).toEqual(emptyDefinition());
  });
});

describe('upstreamOf and availableVariables', () => {
  it('finds every node that can run before another, through cycles too', () => {
    const def = sample();
    expect([...upstreamOf(def, 'command')].sort()).toEqual(['if', 'trigger']);
    expect([...upstreamOf(def, 'trigger')]).toEqual([]);
    const loop = connect(def, 'command', 'out', 'if', C);
    expect([...upstreamOf(loop, 'if')].sort()).toEqual(['command', 'trigger']);
  });

  const paths = (def: FlowDefinition, id: string) => availableVariables(def, id, C).map(v => v.path);

  it('offers the trigger’s output by trigger type', () => {
    expect(paths(sample(), 'if')).toEqual(['trigger.input']);
    expect(paths(changeTrigger(sample(), 'trigger.event', C), 'if')).toEqual(['trigger.data', 'trigger.event', 'trigger.id', 'trigger.source', 'trigger.correlationId']);
    expect(paths(changeTrigger(sample(), 'trigger.schedule', C), 'if')).toEqual(['trigger.scheduledAt']);
  });

  it('offers secrets only in a step type whose catalog entry allows them', () => {
    const catalog = C.map(e => (e.type === 'action.command' ? { ...e, secrets: true } : e));
    const def = sample();
    expect(availableVariables(def, 'command', catalog, 'Secrets').map(v => v.path)).toContain('secrets.name');
    expect(availableVariables(def, 'command', catalog, 'Secrets').find(v => v.path === 'secrets.name')!.label).toBe('Secrets');
    expect(availableVariables(def, 'if', catalog, 'Secrets').map(v => v.path)).not.toContain('secrets.name');
    expect(availableVariables(def, 'command', C, 'Secrets').map(v => v.path)).not.toContain('secrets.name');
  });

  it('offers outputs of the nodes that can run before, with their output schema one level deep, and not later ones', () => {
    let def = connect(sample(), 'command', 'out', 'set', C);
    const p = paths(def, 'set');
    expect(p).toContain('steps.if.output');
    expect(p).toContain('steps.if.output.result');
    expect(p).toContain('steps.command.output');
    expect(p).toContain('steps.command.output.exitCode');
    expect(p).toContain('steps.command.output.text');
    expect(paths(def, 'command')).not.toContain('steps.set.output');
    expect(paths(def, 'command')).not.toContain('steps.command.output');
    expect(paths(def, 'if').some(x => x.startsWith('steps.'))).toBe(false);
    def = changeTrigger(def, 'trigger.event', C);
    expect(paths(def, 'set')).toContain('trigger.data');
  });

  it('offers vars from the flow and from earlier control.set nodes', () => {
    let def = setFlowSettings(sample(), { variables: { region: 'eu' } });
    def = updateConfig(def, 'set', { values: { total: '1', label: 'x' } }, C);
    def = addNode(def, 'action.notify', at, C);
    def = connect(def, 'set', 'out', 'notify', C);
    expect(paths(def, 'notify')).toEqual(expect.arrayContaining(['vars.region', 'vars.total', 'vars.label']));
    expect(paths(def, 'if')).toContain('vars.region');
    expect(paths(def, 'if')).not.toContain('vars.total');
  });

  it('labels an output with the node’s display name', () => {
    const def = connect(setName(sample(), 'command', 'Tell sales'), 'command', 'out', 'set', C);
    expect(availableVariables(def, 'set', C).find(v => v.path === 'steps.command.output')?.label).toBe('Tell sales');
  });
});

describe('nodeSummary', () => {
  const s = (type: string, config: Record<string, unknown>) => nodeSummary({ id: 'n', type, config });
  it('is one line about what the node does', () => {
    expect(s('control.if', { condition: 'data.total > 100' })).toBe('data.total > 100');
    expect(s('action.command', { command: 'echo hi' })).toBe('echo hi');
    expect(s('action.http', { method: 'POST', url: 'https://x/y' })).toBe('POST https://x/y');
    expect(s('action.http', { url: 'https://x/y' })).toBe('GET https://x/y');
    expect(s('action.http', {})).toBe('');
    expect(s('action.publishEvent', { event: 'a:b' })).toBe('a:b');
    expect(s('trigger.event', { event: 'store:order.created' })).toBe('store:order.created');
    expect(s('trigger.schedule', { cron: '0 9 * * *' })).toBe('0 9 * * *');
    expect(s('control.set', { values: { a: 1, b: 2 } })).toBe('a, b');
    expect(s('control.wait', { duration: '5m' })).toBe('5m');
    expect(s('messaging.send', { channel: 'email', to: 'a@b.c' })).toBe('email');
    expect(s('x.y', {})).toBe('');
  });

  it('collapses white space and cuts long text', () => {
    expect(s('action.command', { command: 'a\n   b' })).toBe('a b');
    expect(s('action.command', { command: 'x'.repeat(200) })).toHaveLength(80);
  });
});

describe('triggerOf', () => {
  it('finds the trigger node', () => {
    expect(triggerOf(sample())?.id).toBe('trigger');
    expect(triggerOf({ schema: 1, nodes: [{ id: 't', type: 'trigger.event', config: {} }], edges: [] }, C)?.id).toBe('t');
    expect(triggerOf({ schema: 1, nodes: [], edges: [] })).toBeUndefined();
  });
});

describe('addNode and the permissions a step needs', () => {
  it('adds the step\u2019s required permissions to the flow once', () => {
    const catalog = [{ type: 'trigger.manual', title: 'M', group: 'trigger', ports: ['out'], configSchema: {}, requiredPermissions: [], available: true, plugin: 'flows' }, { type: 'jobs.trigger', title: 'J', group: 'action', ports: ['out'], configSchema: {}, requiredPermissions: ['jobs:manage'], available: true, plugin: 'flows' }] as never;
    const base = { schema: 1 as const, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }], edges: [] };
    const once = addNode(base, 'jobs.trigger', { x: 0, y: 0 }, catalog);
    expect(once.permissions).toEqual(['jobs:manage']);
    expect(addNode(once, 'jobs.trigger', { x: 0, y: 100 }, catalog).permissions).toEqual(['jobs:manage']);
  });
});
