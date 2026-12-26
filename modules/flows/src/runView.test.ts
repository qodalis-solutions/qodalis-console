import { describe, expect, it } from 'vitest';
import { canCancel, canRetry, durationOf, formatDuration, isCached, isFinished, latestRowByNode, shownValue, statusByNode, takenEdges } from './runView';
import { sampleDefinition, stepOf } from './test/fixtures';
import type { FlowDefinition } from './types';

const rows = (...r: ReturnType<typeof stepOf>[]) => r;

describe('statusByNode', () => {
  it('is the status of the latest row of each node; nodes with no row are absent', () => {
    const out = statusByNode(rows(stepOf('r', 1, 'check', { status: 'completed' }), stepOf('r', 2, 'tell', { status: 'running' })));
    expect(out).toEqual({ check: 'completed', tell: 'running' });
  });

  it('a node visited again shows its newest row, whatever the order of the rows', () => {
    const out = statusByNode(rows(stepOf('r', 3, 'tell', { status: 'failed', visit: 2 }), stepOf('r', 1, 'tell', { status: 'completed' })));
    expect(out).toEqual({ tell: 'failed' });
    expect(latestRowByNode(rows(stepOf('r', 3, 'tell'), stepOf('r', 1, 'tell'))).get('tell')!.seq).toBe(3);
  });

  it('knows every status', () => {
    const out = statusByNode(rows(
      stepOf('r', 1, 'a', { status: 'completed' }), stepOf('r', 2, 'b', { status: 'failed' }), stepOf('r', 3, 'c', { status: 'waiting' }),
      stepOf('r', 4, 'd', { status: 'running' }), stepOf('r', 5, 'e', { status: 'skipped' }),
    ));
    expect(out).toEqual({ a: 'completed', b: 'failed', c: 'waiting', d: 'running', e: 'skipped' });
  });

  it('is empty without rows', () => expect(statusByNode([])).toEqual({}));
});

describe('takenEdges', () => {
  const def = sampleDefinition();

  it('the trigger’s edge is taken once the node after it has a row; an edge is taken when its port was left through', () => {
    expect([...takenEdges(def, rows(stepOf('r', 1, 'check', { port: 'true' }), stepOf('r', 2, 'tell', { port: 'out' })))].sort()).toEqual(['e1', 'e2']);
  });

  it('an edge out of a port the run did not leave through is not taken', () => {
    expect([...takenEdges(def, rows(stepOf('r', 1, 'check', { port: 'false' })))]).toEqual(['e1']);
  });

  it('a row without a port (a failed or end step) takes no edge; a running row neither', () => {
    expect([...takenEdges(def, rows(stepOf('r', 1, 'check', { port: undefined, status: 'running' })))]).toEqual(['e1']);
  });

  it('the error port’s edge is taken when the step branched on failure', () => {
    const withError: FlowDefinition = { ...def, nodes: [...def.nodes, { id: 'oops', type: 'action.notify', config: {} }], edges: [...def.edges, { id: 'e3', from: 'tell', to: 'oops', port: 'error' }] };
    expect([...takenEdges(withError, rows(stepOf('r', 1, 'check', { port: 'true' }), stepOf('r', 2, 'tell', { status: 'failed', port: 'error' }), stepOf('r', 3, 'oops')))].sort()).toEqual(['e1', 'e2', 'e3']);
  });

  it('nothing is taken before the run has any row', () => expect(takenEdges(def, []).size).toBe(0));
});

describe('durationOf and formatDuration', () => {
  it('measures between two times, and has none while the end is missing or wrong', () => {
    expect(durationOf('2026-12-24T09:00:01Z', '2026-12-24T09:00:03.500Z')).toBe(2500);
    expect(durationOf('2026-12-24T09:00:01Z')).toBeNull();
    expect(durationOf(undefined, '2026-12-24T09:00:01Z')).toBeNull();
    expect(durationOf('2026-12-24T09:00:05Z', '2026-12-24T09:00:01Z')).toBeNull();
    expect(durationOf('nope', 'also nope')).toBeNull();
  });

  it('writes it short', () => {
    expect(formatDuration(120)).toBe('120 ms');
    expect(formatDuration(3500)).toBe('3.5 s');
    expect(formatDuration(2000)).toBe('2 s');
    expect(formatDuration(125000)).toBe('2 m 5 s');
    expect(formatDuration(3780000)).toBe('1 h 3 m');
  });
});

describe('what may be done with a run', () => {
  it('cancel while it has not ended, retry only when it failed or timed out', () => {
    for (const s of ['queued', 'running', 'waiting'] as const) expect([canCancel(s), canRetry(s), isFinished(s)]).toEqual([true, false, false]);
    for (const s of ['failed', 'timed_out'] as const) expect([canCancel(s), canRetry(s), isFinished(s)]).toEqual([false, true, true]);
    for (const s of ['completed', 'cancelled'] as const) expect([canCancel(s), canRetry(s), isFinished(s)]).toEqual([false, false, true]);
  });
});

describe('shownValue', () => {
  it('is JSON, or the preview of a value the server cut', () => {
    expect(shownValue({ a: 1 })).toEqual({ text: '{\n  "a": 1\n}', truncated: false });
    expect(shownValue('x')).toEqual({ text: '"x"', truncated: false });
    expect(shownValue({ truncated: true, preview: '{"big": [1, 2' })).toEqual({ text: '{"big": [1, 2', truncated: true });
    expect(shownValue({ truncated: false, preview: 'p' }).truncated).toBe(false);
    expect(shownValue(undefined)).toEqual({ text: '', truncated: false });
  });
});

describe('isCached', () => {
  it('needs cached: true in the output and the cache option on the step', () => {
    const output = { text: 'hi', cached: true };
    expect(isCached(output, { cache: { key: 'k', ttlSeconds: 60 } })).toBe(true);
    expect(isCached(output, { command: 'echo' })).toBe(false);
    expect(isCached(output, undefined)).toBe(false);
    expect(isCached({ text: 'hi' }, { cache: { key: 'k', ttlSeconds: 60 } })).toBe(false);
  });
});
