import { afterEach, describe, expect, it, vi } from 'vitest';
import { discardAllDead, replayAllDead, wsClientsOf } from './events';

const client = { id: 'c1', connectedAt: '2026-11-06T18:34:19.571Z', remoteAddress: '::1', type: 'events' };

describe('wsClientsOf', () => {
  it('reads the list (Node, Python) and the .NET object alike', () => {
    expect(wsClientsOf([client])).toEqual([client]);
    expect(wsClientsOf({ clients: [client], total: 1 } as never)).toEqual([client]);
  });

  it('reads anything else as no clients', () => {
    expect(wsClientsOf(null)).toEqual([]);
    expect(wsClientsOf({} as never)).toEqual([]);
  });
});

describe('replayAllDead and discardAllDead', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the first call sends no query, a repeat sends before, and confirm stays with a system group', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ group: 'g', count: 0, more: false }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await replayAllDead('demo.always-fails');
    await replayAllDead('identity.links', true);
    await discardAllDead('demo.always-fails', false, '2026-12-26T09:30:00.000Z');
    await discardAllDead('identity.links', true, '2026-12-26T09:30:00.000Z');
    const urls = fetchMock.mock.calls.map(call => String(call[0]));
    expect(urls[0]).toMatch(/\/dead-letters\/replay-all$/);
    expect(urls[1]).toMatch(/\/dead-letters\/replay-all\?confirm=identity\.links$/);
    expect(urls[2]).toMatch(/\/dead-letters\/discard-all\?before=2026-12-26T09%3A30%3A00\.000Z$/);
    expect(urls[3]).toMatch(/\/dead-letters\/discard-all\?confirm=identity\.links&before=2026-12-26T09%3A30%3A00\.000Z$/);
  });
});
