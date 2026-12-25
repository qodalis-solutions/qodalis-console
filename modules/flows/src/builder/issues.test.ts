import { describe, expect, it } from 'vitest';
import type { FlowDefinition } from '../types';
import { CATALOG, GONE_STEP } from '../test/catalog';
import { addNode, emptyDefinition, updateConfig, updatePolicy } from './definition';
import { hasErrors, invalidLimits, invalidNodes, issuesByNode, localIssues, mergeIssues, unavailableNodes } from './issues';

const C = [...CATALOG, GONE_STEP];
const at = { x: 0, y: 0 };

describe('localIssues', () => {
  it('a manual trigger alone has none', () => {
    expect(localIssues(emptyDefinition(), C)).toEqual([]);
  });

  it('reports a missing required setting and an invalid one, by field', () => {
    let def = addNode(emptyDefinition(), 'action.http', at, C);
    def = addNode(def, 'trigger.event' as never, at, C);
    expect(localIssues(def, C)).toEqual([expect.objectContaining({ nodeId: 'http', field: 'url', code: 'missing_field', severity: 'error', local: true })]);
    def = updateConfig(def, 'http', { url: 'x', expectStatus: 'abc' }, C);
    expect(localIssues(def, C).map(i => [i.field, i.code])).toEqual([['expectStatus', 'invalid_field']]);
    def = updateConfig(def, 'http', { url: 'https://x', method: 'GET' }, C);
    expect(localIssues(def, C)).toEqual([]);
  });

  it('a port with no edge is not an issue', () => {
    let def = addNode(emptyDefinition(), 'control.if', at, C);
    def = updateConfig(def, 'if', { condition: 'true' }, C);
    expect(localIssues(def, C)).toEqual([]);
  });

  it('checks the id pattern, and that the trigger is called trigger', () => {
    const def: FlowDefinition = { schema: 1, nodes: [{ id: 'start', type: 'trigger.manual', config: {} }, { id: 'Bad-Id', type: 'control.end', config: {} }, { id: 'trigger', type: 'control.end', config: {} }], edges: [] };
    expect(localIssues(def, C).map(i => [i.nodeId, i.code])).toEqual([['start', 'invalid_id'], ['Bad-Id', 'invalid_id'], ['trigger', 'invalid_id']]);
  });

  it('reports a type the server does not list, or lists as unavailable', () => {
    const def: FlowDefinition = { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }, { id: 'a', type: 'mystery.thing', config: {} }, { id: 'b', type: 'legacy.thing', config: {} }], edges: [] };
    expect(localIssues(def, C).map(i => [i.nodeId, i.code])).toEqual([['a', 'unknown_type'], ['b', 'unknown_type']]);
    expect(unavailableNodes(def, C).map(n => n.id)).toEqual(['a', 'b']);
  });

  it('checks the policy', () => {
    let def = addNode(emptyDefinition(), 'action.command', at, C);
    def = updateConfig(def, 'command', { command: 'echo' }, C);
    def = updatePolicy(def, 'command', { retries: 11, retryDelay: 'soon', timeout: '5m' });
    expect(localIssues(def, C).map(i => i.field).sort()).toEqual(['policy.retries', 'policy.retryDelay']);
    expect(invalidNodes(def, C).map(n => n.id)).toEqual(['command']);
  });
});

describe('invalidNodes', () => {
  it('lists the nodes with a setting that is missing or invalid, not those with a type problem', () => {
    const def: FlowDefinition = { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }, { id: 'a', type: 'action.command', config: {} }, { id: 'b', type: 'mystery.x', config: {} }], edges: [] };
    expect(invalidNodes(def, C).map(n => n.id)).toEqual(['a']);
  });
});

describe('mergeIssues and issuesByNode', () => {
  const server = [{ nodeId: 'a', field: 'command', code: 'missing_field', message: 'command is required', severity: 'error' as const }, { code: 'no_trigger', message: 'no trigger', severity: 'error' as const }, { nodeId: 'b', code: 'unreachable', message: 'unreachable', severity: 'warning' as const }];
  const local = [{ nodeId: 'a', field: 'command', code: 'missing_field', message: '', severity: 'error' as const, local: true as const }, { nodeId: 'c', field: 'url', code: 'missing_field', message: '', severity: 'error' as const, local: true as const }];

  it('keeps the server’s text where both say the same, and the local ones the server did not', () => {
    const merged = mergeIssues(local, server);
    expect(merged).toHaveLength(4);
    expect(merged.find(i => i.nodeId === 'a')!.message).toBe('command is required');
    expect(merged.some(i => i.nodeId === 'c' && i.local)).toBe(true);
  });

  it('groups by node, the flow’s own under an empty key', () => {
    const by = issuesByNode(mergeIssues(local, server));
    expect([...by.keys()].sort()).toEqual(['', 'a', 'b', 'c']);
    expect(by.get('')![0].code).toBe('no_trigger');
  });

  it('hasErrors ignores warnings', () => {
    expect(hasErrors([server[2]])).toBe(false);
    expect(hasErrors(server)).toBe(true);
    expect(hasErrors([])).toBe(false);
  });
});

describe('invalidLimits', () => {
  it('is false without limits and for limits in range', () => {
    expect(invalidLimits(emptyDefinition())).toBe(false);
    expect(invalidLimits({ ...emptyDefinition(), limits: { maxConcurrentRuns: 100, maxQueued: 1, overlap: 'skip' } })).toBe(false);
  });

  it('is true for a limit out of range', () => {
    expect(invalidLimits({ ...emptyDefinition(), limits: { maxConcurrentRuns: 0 } })).toBe(true);
    expect(invalidLimits({ ...emptyDefinition(), limits: { maxConcurrentRuns: 500 } })).toBe(true);
    expect(invalidLimits({ ...emptyDefinition(), limits: { maxQueued: 100001 } })).toBe(true);
  });
});
