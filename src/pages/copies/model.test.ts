import { describe, expect, it } from 'vitest';
import type { CopiesAnswer, CopyInfo, CopyProblem } from '../../api/copies';
import { consumersOf, copyNames, problemGroup, problemPath, problemText, roleKey } from './model';

const copy = (over: Partial<CopyInfo>): CopyInfo => ({ instanceId: 'abc', self: false, role: 'all', version: '1', startedAt: '2026-12-26T10:00:00Z', host: 'h1', heartbeatAge: 1, plugins: [], runs: { jobs: null, flows: null, outbox: null, groups: [] }, health: [], status: { cpu: null, memory: null }, ...over });
const problem = (over: Partial<CopyProblem>): CopyProblem => ({ kind: 'versions', key: 'versions', title: 'T', detail: 'D', since: '2026-12-26T10:00:00Z', ...over });
const t = (key: string, params?: Record<string, string | number>) => `${key}${params ? JSON.stringify(params) : ''}`;

describe('copyNames', () => {
  it('is the host, with the start of the id when two copies share a host', () => {
    const names = copyNames([copy({ instanceId: 'copy-a', host: 'same' }), copy({ instanceId: 'copy-b', host: 'same' }), copy({ instanceId: '0123456789abcdef', host: 'other' }), copy({ instanceId: '0123456789abcdef-x', host: '' })]);
    expect(names.get('copy-a')).toBe('same · copy-a');
    expect(names.get('copy-b')).toBe('same · copy-b');
    expect(names.get('0123456789abcdef')).toBe('other');
    expect(names.get('0123456789abcdef-x')).toBe('01234567');
  });
});

describe('consumersOf', () => {
  it('lists the copies whose heartbeat names the group; none without a copies answer', () => {
    const answer = { items: [copy({ instanceId: 'a', runs: { jobs: null, flows: null, outbox: null, groups: ['g1', 'g2'] } }), copy({ instanceId: 'b', runs: { jobs: null, flows: null, outbox: null, groups: ['g2'] } })] } as CopiesAnswer;
    expect(consumersOf(answer, 'g2').map(c => c.instanceId)).toEqual(['a', 'b']);
    expect(consumersOf(answer, 'g1').map(c => c.instanceId)).toEqual(['a']);
    expect(consumersOf(answer, 'none')).toEqual([]);
    expect(consumersOf(null, 'g1')).toEqual([]);
  });
});

describe('problems', () => {
  it('names the group of a no_consumer problem, and links to the group page; the others to System', () => {
    const p = problem({ kind: 'no_consumer', key: 'no_consumer:demo.always-fails' });
    expect(problemGroup(p)).toBe('demo.always-fails');
    expect(problemPath(p)).toBe('/events/subscribers/demo.always-fails?from=queues');
    expect(problemPath(problem({ kind: 'jobs_not_run', key: 'jobs_not_run' }))).toBe('/system/server');
    expect(problemGroup(problem({ kind: 'versions' }))).toBeNull();
  });

  it('says a known problem in the Console\'s words and a version or plugin list as the server wrote it', () => {
    expect(problemText(problem({ kind: 'no_consumer', key: 'no_consumer:g' }), t)).toEqual({ title: 'copies.problemNoConsumer{"group":"g"}', detail: 'copies.problemNoConsumerDetail{"group":"g"}' });
    expect(problemText(problem({ kind: 'jobs_not_run', key: 'jobs_not_run', detail: 'english' }), t)).toEqual({ title: 'copies.problem_jobs_not_run', detail: 'copies.problemDetail_jobs_not_run' });
    expect(problemText(problem({ kind: 'versions', detail: '1.0.0, 1.0.1' }), t)).toEqual({ title: 'copies.problem_versions', detail: '1.0.0, 1.0.1' });
  });

  it('shows a problem of a newer server as it wrote it', () => {
    expect(problemText(problem({ kind: 'something_new', key: 'something_new', title: 'New thing', detail: 'Words' }), t)).toEqual({ title: 'New thing', detail: 'Words' });
  });

  it('reads a role it does not know as all', () => {
    expect(roleKey('worker')).toBe('role_worker');
    expect(roleKey('web')).toBe('role_web');
    expect(roleKey('???')).toBe('role_all');
  });
});
