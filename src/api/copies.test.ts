// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCopies, getCopiesQuietly } from './copies';
import { setToken } from './client';
import { json } from '../test/fakes';

beforeEach(() => setToken('t'));
afterEach(() => vi.unstubAllGlobals());

const copy = { instanceId: 'a', self: true, role: 'all', version: '1', startedAt: '2026-12-26T10:00:00Z', host: 'h', heartbeatAge: 0, plugins: [], runs: { jobs: true, flows: null, outbox: null, groups: [] }, health: [], status: { cpu: 1, memory: 2 } };

describe('getCopies', () => {
  it('reads the copies and the problems', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ instanceId: 'a', transport: 'database', heartbeatSeconds: 15, keptSeconds: 120, droppedHeartbeats: 0, items: [copy], problems: [{ kind: 'versions', key: 'versions', title: 'x', detail: '1, 2', since: '2026-12-26T10:00:00Z' }] })));
    const answer = await getCopies();
    expect(answer?.items).toHaveLength(1);
    expect(answer?.problems[0].kind).toBe('versions');
  });

  it('is null on a server without the route (404, 405, 501), and for a body that is not a copies answer', async () => {
    for (const status of [404, 405, 501]) {
      vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'nope' }, status)));
      expect(await getCopies()).toBeNull();
    }
    vi.stubGlobal('fetch', vi.fn(async () => json({ hello: 'world' })));
    expect(await getCopies()).toBeNull();
  });

  it('throws a server error, but the quiet variant swallows it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'boom' }, 500)));
    await expect(getCopies()).rejects.toBeTruthy();
    expect(await getCopiesQuietly()).toBeNull();
  });

  it('treats a missing problems list as none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ items: [copy] })));
    expect((await getCopies())?.problems).toEqual([]);
  });
});
