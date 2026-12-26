// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAsync } from '@qodalis/console-kit';
import { MAX_BACKOFF_MS, nextDelay, startPolling, usePoll } from './usePoll';

/** A fake server: every ask takes `latency` ms and answers with its own number, or fails while `failing`. */
function fakeServer() {
  const server = { latency: 0, failing: false, started: 0, active: 0, maxActive: 0, answers: [] as number[] };
  const ask = async () => {
    const n = ++server.started;
    server.active += 1;
    server.maxActive = Math.max(server.maxActive, server.active);
    if (server.latency > 0) await new Promise(resolve => setTimeout(resolve, server.latency));
    server.active -= 1;
    if (server.failing) throw new Error('down');
    server.answers.push(n);
    return n;
  };
  return { server, ask };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('nextDelay', () => {
  it('doubles after every failure, up to a minute', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 30].map(n => nextDelay(5000, n))).toEqual([5000, 10000, 20000, 40000, 60000, 60000, 60000, 60000]);
    expect(nextDelay(120_000, 3)).toBe(120_000);
    expect(MAX_BACKOFF_MS).toBe(60_000);
  });
});

describe('startPolling', () => {
  it('never asks while the previous ask is still in flight', async () => {
    const { server, ask } = fakeServer();
    server.latency = 12_000; // slower than the 5 s interval
    const polling = startPolling(ask, 5000);
    await vi.advanceTimersByTimeAsync(60_000);
    polling.stop();
    expect(server.maxActive).toBe(1);
    // 5 s wait + 12 s answer = one ask per 17 s: asks at 5, 22, 39 and 56 s; the last one is still unanswered
    expect(server.started).toBe(4);
    expect(server.answers).toEqual([1, 2, 3]);
    expect(server.active).toBe(1);
  });

  it('backs off after errors and recovers with the first answer', async () => {
    const { server, ask } = fakeServer();
    server.failing = true;
    const polling = startPolling(ask, 5000);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(0); // the failed answer arrives
    expect(server.started).toBe(1);
    await vi.advanceTimersByTimeAsync(9999);
    expect(server.started).toBe(1); // waits 10 s now
    await vi.advanceTimersByTimeAsync(1);
    expect(server.started).toBe(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.started).toBe(3);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(server.started).toBe(4);
    await vi.advanceTimersByTimeAsync(60_000); // capped at a minute
    expect(server.started).toBe(5);
    server.failing = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.started).toBe(6);
    await vi.advanceTimersByTimeAsync(0);
    expect(server.answers).toEqual([6]);
    await vi.advanceTimersByTimeAsync(5000); // back to the interval
    expect(server.started).toBe(7);
    polling.stop();
  });

  it('counts a `false` result, or a list holding one, as a failure', async () => {
    let calls = 0;
    const results: unknown[] = [false, [true, false], true];
    const polling = startPolling(() => results[calls++], 1000);
    await vi.advanceTimersByTimeAsync(1000); // fails
    await vi.advanceTimersByTimeAsync(2000); // fails
    await vi.advanceTimersByTimeAsync(4000); // answers
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(4);
    polling.stop();
  });

  it('stops for good', async () => {
    const { server, ask } = fakeServer();
    const polling = startPolling(ask, 1000);
    await vi.advanceTimersByTimeAsync(2500);
    polling.stop();
    const seen = server.started;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.started).toBe(seen);
  });

  it('asks once at the start when immediate', async () => {
    const { server, ask } = fakeServer();
    const polling = startPolling(ask, 5000, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(server.started).toBe(1);
    polling.stop();
  });
});

describe('usePoll', () => {
  const setHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  afterEach(() => setHidden(false));

  it('uses the latest callback and stops on unmount', async () => {
    const calls: string[] = [];
    const { rerender, unmount } = renderHook(({ tag }) => usePoll(() => { calls.push(tag); }, 5), { initialProps: { tag: 'a' } });
    rerender({ tag: 'b' });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(calls).toEqual(['b']);
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(calls).toEqual(['b']);
  });

  it('does not ask while the tab is hidden and asks at once when it is visible again', async () => {
    let calls = 0;
    renderHook(() => usePoll(() => { calls += 1; }, 5));
    setHidden(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(calls).toBe(0);
    await act(async () => { setHidden(false); await vi.advanceTimersByTimeAsync(0); });
    expect(calls).toBe(1);
  });

  it('does nothing when disabled or at 0 seconds', async () => {
    let calls = 0;
    renderHook(() => usePoll(() => { calls += 1; }, 0));
    renderHook(() => usePoll(() => { calls += 1; }, 5, false));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(calls).toBe(0);
  });
});

describe('usePoll with useAsync', () => {
  it('shows the latest answer of a server slower than the interval, with one request at a time', async () => {
    const { server, ask } = fakeServer();
    server.latency = 8000;
    const { result } = renderHook(() => {
      const data = useAsync(ask, []);
      usePoll(() => data.refresh(), 5);
      return data;
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); }); // the first load
    expect(result.current.data).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(server.maxActive).toBe(1);
    expect(result.current.data).toBe(server.answers[server.answers.length - 1]);
    expect(result.current.data).toBeGreaterThan(2);
  });

  it('keeps the last answer on errors, backs off and recovers', async () => {
    const { server, ask } = fakeServer();
    const { result } = renderHook(() => {
      const data = useAsync(ask, []);
      usePoll(() => data.refresh(), 5);
      return data;
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.data).toBe(1);
    server.failing = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000 + 10_000 + 20_000); });
    expect(server.started).toBe(4); // asks at 5, 15 and 35 s
    expect(result.current.data).toBe(1);
    server.failing = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
    expect(result.current.data).toBe(5);
    expect(result.current.error).toBeNull();
  });
});
