// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useEffect, useState } from 'react';
import {
  RECONNECT_MAX_MS,
  STABLE_CONNECTION_MS,
  WebSocketProvider,
  V2_PATIENCE_MS,
  matchesPattern,
  reconnectDelay,
  useWebSocket,
  type EventEnvelope,
  type WsState,
} from './WebSocketContext';
import { setToken } from '../api/client';
import { FakeWebSocket } from '../test/fakes';

/** A consumer that re-subscribes and re-renders, like the pages do. */
function Consumer({ onEvent }: { onEvent: (e: EventEnvelope) => void }) {
  const { subscribe } = useWebSocket();
  const [, setTick] = useState(0);
  useEffect(() => subscribe('job:*', e => {
    onEvent(e);
    setTick(t => t + 1);
  }), [subscribe, onEvent]);
  return null;
}

const sockets = () => FakeWebSocket.instances;
const last = () => sockets()[sockets().length - 1];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  localStorage.clear();
  setToken('good-token');
  FakeWebSocket.install();
  // Servers without the users plugin: no ticket endpoint, legacy token parameter
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Lets the async ticket request and the socket creation run. */
const flush = () => advance(0);

describe('reconnectDelay', () => {
  it('doubles from 1s and caps at 30s', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 50].map(reconnectDelay)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
    expect(RECONNECT_MAX_MS).toBe(30000);
  });
});

describe('WebSocketProvider', () => {
  it('reconnects with exponential backoff, capped, while the server keeps dropping the socket', async () => {
    render(<WebSocketProvider><Consumer onEvent={() => {}} /></WebSocketProvider>);
    await flush();
    expect(sockets()).toHaveLength(1);

    const expected = [1000, 2000, 4000, 8000, 16000, 30000, 30000];
    for (const delay of expected) {
      // Accepted, then dropped right away: no reset of the backoff
      act(() => last().open());
      act(() => last().drop());
      const before = sockets().length;
      await advance(delay - 1);
      expect(sockets()).toHaveLength(before);
      await advance(1);
      expect(sockets()).toHaveLength(before + 1);
    }
  });

  it('starts the backoff over after a stable connection', async () => {
    render(<WebSocketProvider><Consumer onEvent={() => {}} /></WebSocketProvider>);
    await flush();

    // Two quick failures: next delay would be 4s
    act(() => last().drop());
    await advance(1000);
    act(() => last().drop());
    await advance(2000);
    expect(sockets()).toHaveLength(3);

    // This one stays up long enough
    act(() => last().open());
    await advance(STABLE_CONNECTION_MS);
    act(() => last().drop());
    await advance(1000);
    expect(sockets()).toHaveLength(4);
  });

  it('keeps one socket while consumers re-render and re-subscribe, and dispatches to them', async () => {
    const received: unknown[] = [];
    const onEvent = (e: Record<string, unknown>) => received.push(e.type);
    const { rerender } = render(<WebSocketProvider><Consumer onEvent={onEvent} /></WebSocketProvider>);
    await flush();
    act(() => last().open());

    for (let i = 0; i < 5; i++) {
      rerender(<WebSocketProvider><Consumer onEvent={(e) => onEvent(e)} /></WebSocketProvider>);
      act(() => last().emit({ type: 'job:started', jobId: String(i) }));
    }
    rerender(<WebSocketProvider><></></WebSocketProvider>);
    act(() => last().emit({ type: 'job:started' }));

    expect(sockets()).toHaveLength(1);
    expect(received).toHaveLength(5);
  });

  it('closes the socket and stops reconnecting when disabled (signed out)', async () => {
    const { rerender } = render(<WebSocketProvider enabled><></></WebSocketProvider>);
    await flush();
    act(() => last().open());

    rerender(<WebSocketProvider enabled={false}><></></WebSocketProvider>);
    expect(last().readyState).toBe(FakeWebSocket.CLOSED);
    await advance(60000);
    expect(sockets()).toHaveLength(1);
  });

  it('tells close listeners the close code (1012: the server restarts)', async () => {
    const codes: number[] = [];
    function Listener() {
      const { onClose } = useWebSocket();
      useEffect(() => onClose(code => codes.push(code)), [onClose]);
      return null;
    }
    render(<WebSocketProvider><Listener /></WebSocketProvider>);
    await flush();
    act(() => last().open());
    act(() => last().drop(1012));
    await advance(1000);
    act(() => last().drop(1006));
    expect(codes).toEqual([1012, 1006]);
  });

  it('reconnects at once on reconnect(), with the backoff started over, and keeps an open socket', async () => {
    const handle: { api: ReturnType<typeof useWebSocket> | null } = { api: null };
    function Handle() {
      const api = useWebSocket();
      useEffect(() => {
        handle.api = api;
      });
      return null;
    }
    render(<WebSocketProvider><Handle /></WebSocketProvider>);
    await flush();
    act(() => last().open()); // v2 was there: a later failure is a server that is down
    // Down for a while: the next attempt is 8s away
    for (const delay of [1000, 2000, 4000]) {
      act(() => last().drop());
      await advance(delay);
    }
    act(() => last().drop());
    expect(sockets()).toHaveLength(4);

    act(() => handle.api!.reconnect());
    await flush();
    expect(sockets()).toHaveLength(5);
    // The scheduled attempt was cancelled
    await advance(8000);
    expect(sockets()).toHaveLength(5);

    act(() => last().open());
    act(() => handle.api!.reconnect());
    await flush();
    expect(sockets()).toHaveLength(5);
    // Backoff started over: a drop now retries after 1s
    act(() => last().drop());
    await advance(1000);
    expect(sockets()).toHaveLength(6);
  });

  it('does not open a socket after unmount while the ticket request is in flight', async () => {
    const { unmount } = render(<WebSocketProvider><></></WebSocketProvider>);
    unmount();
    await flush();
    expect(sockets()).toHaveLength(0);
  });
});

/** Exposes the context to a test. */
let ctx!: WsState;
function Probe() {
  const value = useWebSocket();
  useEffect(() => { ctx = value; });
  return null;
}
const open = async () => { await flush(); await act(async () => { last().open(); }); };
const frames = (op: string) => last().sent.filter(f => f.op === op);
const envelope = (type: string, data: Record<string, unknown> = {}, extra: Partial<EventEnvelope> = {}): EventEnvelope => ({ id: `e-${type}`, type, time: '2026-12-25T10:00:00Z', source: 'test', data, ...extra });
const event = (ev: EventEnvelope, subs: string[]) => act(() => last().emit({ op: 'event', subs, event: ev }));

describe('protocol v2', () => {
  it('connects to /ws/v2/qcli/events and subscribes the narrow patterns of its consumers, never `*`', async () => {
    const seen: EventEnvelope[] = [];
    render(<WebSocketProvider><Probe /><Consumer onEvent={e => seen.push(e)} /></WebSocketProvider>);
    await open();
    expect(last().url).toContain('/ws/v2/qcli/events');
    expect(frames('subscribe')).toEqual([{ op: 'subscribe', id: 'p1', patterns: ['job:*'] }]);
    await event(envelope('job:started', { jobId: 'a' }), ['p1']);
    expect(seen).toEqual([envelope('job:started', { jobId: 'a' })]);
    expect(ctx.protocol).toBe(2);
  });

  it('merges identical patterns into one server subscription, and unsubscribes when the last handler leaves', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await open();
    const a: string[] = []; const b: string[] = [];
    let offA!: () => void; let offB!: () => void;
    act(() => { offA = ctx.subscribe(['job:*', 'flow:run-failed'], e => a.push(e.type)); offB = ctx.subscribe('job:*', e => b.push(e.type)); });
    expect(frames('subscribe')).toHaveLength(2); // job:* once, flow:run-failed once
    const id = (pattern: string) => (frames('subscribe').find(f => (f.patterns as string[])[0] === pattern) as { id: string }).id;
    await event(envelope('job:started'), [id('job:*')]);
    await event(envelope('flow:run-failed'), [id('flow:run-failed')]);
    expect(a).toEqual(['job:started', 'flow:run-failed']);
    expect(b).toEqual(['job:started']);
    act(() => offA());
    expect(frames('unsubscribe')).toEqual([{ op: 'unsubscribe', id: id('flow:run-failed') }]);
    act(() => offB());
    expect(frames('unsubscribe')).toHaveLength(2);
    await event(envelope('job:started'), [id('job:*')]);
    expect(b).toEqual(['job:started']);
  });

  it('sends every subscription again after a reconnect', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await open();
    act(() => { ctx.subscribe('job:*', () => {}); ctx.subscribe('config:changed', () => {}); });
    const first = last();
    act(() => first.drop(1006));
    await advance(1000);
    await act(async () => { last().open(); });
    expect(last()).not.toBe(first);
    expect(frames('subscribe').map(f => f.patterns)).toEqual([['job:*'], ['config:changed']]);
  });

  it('surfaces lagged, answers the server’s ping, and pings the server', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await open();
    await act(async () => { last().emit({ op: 'lagged', dropped: 5 }); last().emit({ op: 'lagged', dropped: 2 }); });
    expect(ctx.lagged).toBe(7);
    await act(async () => { last().emit({ op: 'ping' }); });
    expect(frames('pong')).toHaveLength(1);
  });

  it('a handler that throws does not stop the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await open();
    const seen: string[] = [];
    act(() => { ctx.subscribe('job:*', () => { throw new Error('boom'); }); ctx.subscribe('job:*', e => seen.push(e.type)); });
    await event(envelope('job:started'), ['p1']);
    expect(seen).toEqual(['job:started']);
    expect(error).toHaveBeenCalled();
  });
});

describe('an older server (no v2 upgrade)', () => {
  it('falls back to v1 at once, with the flat messages as envelopes matched by pattern in the browser', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await flush();
    const first = last();
    expect(first.url).toContain('/ws/v2/');
    act(() => first.drop(1006)); // closed before it ever opened
    await advance(0);
    expect(last()).not.toBe(first);
    expect(last().url).toContain('/ws/v1/qcli/events');
    await act(async () => { last().open(); });
    expect(ctx.protocol).toBe(1);
    const seen: EventEnvelope[] = []; const other: string[] = [];
    act(() => { ctx.subscribe('job:*', e => seen.push(e)); ctx.subscribe('flow:*', e => other.push(e.type)); });
    expect(last().sent).toEqual([]); // v1 has no subscribe frames
    await act(async () => { last().emit({ type: 'job:started', jobId: 'a', timestamp: '2026-12-25T10:00:00Z' }); last().emit({ type: 'user:created', username: 'x' }); });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ type: 'job:started', time: '2026-12-25T10:00:00Z', data: { jobId: 'a' } });
    expect(other).toEqual([]);
  });
});

describe('a server that leaves the v2 upgrade hanging', () => {
  it('says Connecting, lets v2 go after a second (a browser opens one socket per host at a time) and tries v1', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await flush();
    expect(ctx.status).toBe('connecting');
    const v2 = last();
    expect(v2.url).toContain('/ws/v2/');
    await advance(V2_PATIENCE_MS - 10);
    expect(sockets()).toHaveLength(1); // not yet
    await advance(20);
    expect(v2.readyState).toBe(FakeWebSocket.CLOSED);
    expect(sockets()).toHaveLength(2);
    expect(last().url).toContain('/ws/v1/qcli/events');
    expect(ctx.status).toBe('connecting');
    await act(async () => { last().open(); });
    expect(ctx.protocol).toBe(1);
    expect(ctx.status).toBe('connected');
  });

  it('tries v2 first again after a v1 connection ends, so an updated server is found', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await flush();
    await advance(V2_PATIENCE_MS + 10);
    await act(async () => { last().open(); });
    act(() => last().drop(1006));
    await advance(1000);
    expect(last().url).toContain('/ws/v2/');
    await act(async () => { last().open(); });
    expect(ctx.protocol).toBe(2);
  });

  it('does not touch v1 when v2 opens within the second, and keeps v2 after a later failure', async () => {
    render(<WebSocketProvider><Probe /></WebSocketProvider>);
    await open();
    await advance(V2_PATIENCE_MS * 3);
    expect(sockets()).toHaveLength(1);
    expect(ctx.protocol).toBe(2);
    act(() => last().drop(1006));
    await advance(1000);
    expect(last().url).toContain('/ws/v2/');
    await advance(V2_PATIENCE_MS * 3); // the server is down: still v2, never v1
    expect(sockets().every(sk => sk.url.includes('/ws/v2/'))).toBe(true);
  });
});

describe('matchesPattern', () => {
  it('is the bus’s rule: `*`, a prefix before a trailing `*`, or the exact type', () => {
    expect(matchesPattern('*', 'a:b')).toBe(true);
    expect(matchesPattern('job:*', 'job:started')).toBe(true);
    expect(matchesPattern('job:*', 'jobs:x')).toBe(false);
    expect(matchesPattern('flow:run-failed', 'flow:run-failed')).toBe(true);
    expect(matchesPattern('flow:run-failed', 'flow:run-failed2')).toBe(false);
  });
});
