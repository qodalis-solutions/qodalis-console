import { describe, expect, it } from 'vitest';
import type { ExtensionApi } from '@qodalis/console-kit';
import { ApiError } from '@qodalis/console-kit';
import * as flows from './api';
import type { FlowDefinition } from './types';

interface Call { method: string; path: string; body?: unknown }

/** An api that records each call and answers `{}`. */
function recorder() {
  const calls: Call[] = [];
  const handle = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, body });
    return {};
  };
  return { api: { get: handle('GET'), post: handle('POST'), put: handle('PUT'), patch: handle('PATCH'), del: handle('DELETE') } as unknown as ExtensionApi, calls };
}

const DEF: FlowDefinition = { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }], edges: [] };
const P = '/api/v1/qcli/flows';

describe('flows api: one function per route of the spec (section 11)', () => {
  const cases: [string, (api: ExtensionApi) => Promise<unknown>, Call][] = [
    ['listFlows without a query', api => flows.listFlows(api), { method: 'GET', path: P }],
    ['listFlows with every filter', api => flows.listFlows(api, { q: ' big ', enabled: false, origin: 'code', page: 2, size: 50 }), { method: 'GET', path: `${P}?q=big&enabled=false&origin=code&page=2&size=50` }],
    ['listFlows enabled', api => flows.listFlows(api, { enabled: true }), { method: 'GET', path: `${P}?enabled=true` }],
    ['createFlow', api => flows.createFlow(api, { name: 'a', title: 'A' }), { method: 'POST', path: P, body: { name: 'a', title: 'A' } }],
    ['getFlow encodes the id', api => flows.getFlow(api, 'a b'), { method: 'GET', path: `${P}/a%20b` }],
    ['updateFlow', api => flows.updateFlow(api, 'a', { title: 'T', definition: DEF, expectedRevision: 3 }), { method: 'PUT', path: `${P}/a`, body: { title: 'T', definition: DEF, expectedRevision: 3 } }],
    ['deleteFlow', api => flows.deleteFlow(api, 'a'), { method: 'DELETE', path: `${P}/a` }],
    ['listActions', api => flows.listActions(api, { q: ' tick ', page: 2, size: 50 }), { method: 'GET', path: `${P}/actions?q=tick&page=2&size=50` }],
    ['getAction by name or id', api => flows.getAction(api, 'create_ticket'), { method: 'GET', path: `${P}/actions/create_ticket` }],
    ['createAction', api => flows.createAction(api, { name: 'a', run: { type: 'command', commands: ['x'] } }), { method: 'POST', path: `${P}/actions`, body: { definition: { name: 'a', run: { type: 'command', commands: ['x'] } } } }],
    ['updateAction', api => flows.updateAction(api, 'act-a', { name: 'a', run: { type: 'flow', flow: 'f' } }, 3), { method: 'PUT', path: `${P}/actions/act-a`, body: { definition: { name: 'a', run: { type: 'flow', flow: 'f' } }, expectedRevision: 3 } }],
    ['deleteAction', api => flows.deleteAction(api, 'act-a'), { method: 'DELETE', path: `${P}/actions/act-a` }],
    ['listTasks', api => flows.listTasks(api, { status: 'open', flow: 'f', run: 'r', scope: 'all', page: 2, size: 10 }), { method: 'GET', path: `${P}/tasks?status=open&flow=f&run=r&scope=all&page=2&size=10` }],
    ['taskCount', api => flows.taskCount(api), { method: 'GET', path: `${P}/tasks/count`, body: { quiet: true } }],
    ['getTask', api => flows.getTask(api, 't1'), { method: 'GET', path: `${P}/tasks/t1` }],
    ['claimTask', api => flows.claimTask(api, 't1'), { method: 'POST', path: `${P}/tasks/t1/claim` }],
    ['releaseTask', api => flows.releaseTask(api, 't1'), { method: 'POST', path: `${P}/tasks/t1/release` }],
    ['completeTask', api => flows.completeTask(api, 't1', { outcome: 'approve', comment: 'c' }), { method: 'POST', path: `${P}/tasks/t1/complete`, body: { outcome: 'approve', comment: 'c' } }],
    ['reassignTask', api => flows.reassignTask(api, 't1', { groups: ['g'] }), { method: 'POST', path: `${P}/tasks/t1/reassign`, body: { actors: { groups: ['g'] } }, }],
    ['cancelTask', api => flows.cancelTask(api, 't1'), { method: 'POST', path: `${P}/tasks/t1/cancel` }],
    ['getWebhook', api => flows.getWebhook(api, 'a'), { method: 'GET', path: `${P}/a/webhook`, body: { quiet: true } }],
    ['rotateWebhook', api => flows.rotateWebhook(api, 'a'), { method: 'POST', path: `${P}/a/webhook/rotate` }],
    ['getStats', api => flows.getStats(api, '7d'), { method: 'GET', path: `${P}/stats?range=7d`, body: { quiet: true } }],
    ['deleteAction forced', api => flows.deleteAction(api, 'act-a', true), { method: 'DELETE', path: `${P}/actions/act-a?force=true` }],
    ['testAction', api => flows.testAction(api, 'act-a', { subject: 'x' }), { method: 'POST', path: `${P}/actions/act-a/test`, body: { input: { subject: 'x' } } }],
    ['validateAction', api => flows.validateAction(api, { name: 'a', run: { type: 'http', url: 'u' } }), { method: 'POST', path: `${P}/actions/validate`, body: { definition: { name: 'a', run: { type: 'http', url: 'u' } } } }],
    ['deleteFlow forced', api => flows.deleteFlow(api, 'a', true), { method: 'DELETE', path: `${P}/a?force=true` }],
    ['duplicateFlow', api => flows.duplicateFlow(api, 'a', { name: 'b' }), { method: 'POST', path: `${P}/a/duplicate`, body: { name: 'b' } }],
    ['validateFlow the draft', api => flows.validateFlow(api, 'a'), { method: 'POST', path: `${P}/a/validate`, body: {} }],
    ['validateFlow a definition', api => flows.validateFlow(api, 'a', DEF), { method: 'POST', path: `${P}/a/validate`, body: { definition: DEF } }],
    ['publishFlow', api => flows.publishFlow(api, 'a', 'first'), { method: 'POST', path: `${P}/a/publish`, body: { note: 'first' } }],
    ['publishFlow without a note', api => flows.publishFlow(api, 'a'), { method: 'POST', path: `${P}/a/publish`, body: {} }],
    ['enableFlow', api => flows.enableFlow(api, 'a'), { method: 'POST', path: `${P}/a/enable` }],
    ['disableFlow', api => flows.disableFlow(api, 'a'), { method: 'POST', path: `${P}/a/disable` }],
    ['listVersions', api => flows.listVersions(api, 'a', { page: 3, size: 10 }), { method: 'GET', path: `${P}/a/versions?page=3&size=10` }],
    ['getVersion', api => flows.getVersion(api, 'a', 4), { method: 'GET', path: `${P}/a/versions/4` }],
    ['restoreVersion', api => flows.restoreVersion(api, 'a', 4), { method: 'POST', path: `${P}/a/versions/4/restore` }],
    ['runFlow', api => flows.runFlow(api, 'a', { input: { n: 1 }, version: 'draft' }), { method: 'POST', path: `${P}/a/run`, body: { input: { n: 1 }, version: 'draft' } }],
    ['runFlow with no input', api => flows.runFlow(api, 'a'), { method: 'POST', path: `${P}/a/run`, body: {} }],
    ['listRuns', api => flows.listRuns(api, { flow: 'a', status: 'failed', from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z', page: 1, size: 20 }), { method: 'GET', path: `${P}/runs?flow=a&status=failed&from=2026-12-01T00%3A00%3A00Z&to=2026-12-02T00%3A00%3A00Z&page=1&size=20` }],
    ['listRuns by what it waits for', api => flows.listRuns(api, { waitingFor: ['task', 'event'], waitingOver: '1h', sort: 'waiting', debug: false, page: 1, size: 20 }), { method: 'GET', path: `${P}/runs?waitingFor=task%2Cevent&waitingOver=1h&debug=false&sort=waiting&page=1&size=20` }],
    ['runFlow as a debug run', api => flows.runFlow(api, 'a', { version: 'draft', debug: true, pause: 'first', breakpoints: ['b'], mocks: { c: { port: 'out', output: { x: 1 } } }, fromRun: 'r1' }), { method: 'POST', path: `${P}/a/run`, body: { version: 'draft', debug: true, pause: 'first', breakpoints: ['b'], mocks: { c: { port: 'out', output: { x: 1 } } }, fromRun: 'r1' } }],
    ['debugRun', api => flows.debugRun(api, 'r1', { action: 'step', breakpoints: ['b'] }), { method: 'POST', path: `${P}/runs/r1/debug`, body: { action: 'step', breakpoints: ['b'] } }],
    ['listRuns without a query', api => flows.listRuns(api), { method: 'GET', path: `${P}/runs` }],
    ['getRun', api => flows.getRun(api, 'r1'), { method: 'GET', path: `${P}/runs/r1` }],
    ['listRunSteps', api => flows.listRunSteps(api, 'r1', { page: 2, size: 5 }), { method: 'GET', path: `${P}/runs/r1/steps?page=2&size=5` }],
    ['cancelRun', api => flows.cancelRun(api, 'r1'), { method: 'POST', path: `${P}/runs/r1/cancel` }],
    ['retryRun', api => flows.retryRun(api, 'r1'), { method: 'POST', path: `${P}/runs/r1/retry` }],
    ['getSteps', api => flows.getSteps(api), { method: 'GET', path: `${P}/steps` }],
    ['getSchema', api => flows.getSchema(api), { method: 'GET', path: `${P}/schema` }],
    ['checkYaml', api => flows.checkYaml(api, 'name: a'), { method: 'POST', path: `${P}/yaml/check`, body: { yaml: 'name: a' } }],
    ['exportYaml by ids', api => flows.exportYaml(api, { ids: ['a', 'b'] }), { method: 'POST', path: `${P}/yaml`, body: { ids: ['a', 'b'] } }],
    ['exportYaml a definition', api => flows.exportYaml(api, { name: 'a', definition: DEF }), { method: 'POST', path: `${P}/yaml`, body: { name: 'a', definition: DEF } }],
    ['importYaml', api => flows.importYaml(api, 'name: a'), { method: 'POST', path: `${P}/import`, body: { yaml: 'name: a' } }],
    ['importYaml overwriting', api => flows.importYaml(api, 'name: a', true), { method: 'POST', path: `${P}/import`, body: { yaml: 'name: a', overwrite: true } }],
    ['listSources', api => flows.listSources(api), { method: 'GET', path: `${P}/sources` }],
    ['reloadSource', api => flows.reloadSource(api, 'files'), { method: 'POST', path: `${P}/sources/files/reload` }],
  ];

  it.each(cases)('%s', async (_name, call, expected) => {
    const { api, calls } = recorder();
    await call(api);
    expect(calls).toEqual([expected]);
  });

  it('covers every exported route function', () => {
    const exported = Object.entries(flows).filter(([, v]) => typeof v === 'function').map(([k]) => k).filter(k => !['queryString', 'errorCode', 'enc', 'errorMessage'].includes(k)).sort();
    const covered = new Set(cases.map(([name]) => name.split(' ')[0]));
    expect(exported.filter(k => !covered.has(k))).toEqual([]);
  });
});

describe('helpers', () => {
  it('queryString leaves out what is empty, false or missing', () => {
    expect(flows.queryString({ a: '', b: undefined, c: null, d: false, e: 0, f: true, g: ' x ' })).toBe('?e=0&f=true&g=x');
    expect(flows.queryString({})).toBe('');
  });

  it('errorCode reads the code of an error body', () => {
    expect(flows.errorCode(new ApiError(409, 'x', { error: 'has_active_runs' }))).toBe('has_active_runs');
    expect(flows.errorCode(new ApiError(500, 'x'))).toBeUndefined();
    expect(flows.errorCode(new Error('x'))).toBeUndefined();
  });

  it('errorMessage prefers the server’s message over the error code', () => {
    expect(flows.errorMessage(new ApiError(409, 'has_active_runs', { error: 'has_active_runs', message: '2 runs are active' }))).toBe('2 runs are active');
    expect(flows.errorMessage(new ApiError(500, 'Boom'))).toBe('Boom');
    expect(flows.errorMessage(new Error('Failed to fetch'))).toBe('Failed to fetch');
  });

  it('the name pattern is the spec’s', () => {
    expect(['a', 'big-orders', 'a1-b2', 'a'.repeat(60)].every(n => flows.NAME_PATTERN.test(n))).toBe(true);
    expect(['', 'A', '1a', '-a', 'a_b', 'a b', 'a'.repeat(61)].some(n => flows.NAME_PATTERN.test(n))).toBe(false);
  });
});
