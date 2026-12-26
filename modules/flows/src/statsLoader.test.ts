// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backoff, startStatsLoader } from './statsLoader';

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const visibility = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('stats loader', () => {
  it('asks every 30 s after the last answer', async () => {
    const load = vi.fn().mockResolvedValue(true);
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(2);
    loader.stop();
  });

  it('a burst of events asks once, not within 10 s of the last ask', async () => {
    const load = vi.fn().mockResolvedValue(true);
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) loader.poke();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    loader.poke();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(3);
    loader.stop();
  });

  it('never overlaps: an event during an ask waits for its answer', async () => {
    let finish: (ok: boolean) => void = () => {};
    let running = 0;
    let most = 0;
    const load = vi.fn(() => new Promise<boolean>(resolve => {
      running += 1;
      most = Math.max(most, running);
      finish = ok => { running -= 1; resolve(ok); };
    }));
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(30_000);
    loader.poke();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(1);
    finish(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(2);
    finish(true);
    expect(most).toBe(1);
    loader.stop();
  });

  it('waits longer after failures and goes back to 30 s with an answer', async () => {
    expect([backoff(30_000, 0), backoff(30_000, 1), backoff(30_000, 2), backoff(30_000, 9)]).toEqual([30_000, 60_000, 120_000, 120_000]);
    const load = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockResolvedValue(true);
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(3);
    loader.stop();
  });

  it('an event never asks while the poller backs off after an error', async () => {
    const load = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(1);
    // The next ask is due in 60 s: events at 10 s, 20 s and 50 s do not bring it forward
    for (const wait of [10_000, 10_000, 30_000]) {
      loader.poke();
      await vi.advanceTimersByTimeAsync(wait);
    }
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(2);
    // An answer ends the back-off: events work again
    loader.poke();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(3);
    loader.stop();
  });

  it('an event during an ask that then fails does not ask again either', async () => {
    let finish: (ok: boolean) => void = () => {};
    const load = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(30_000);
    loader.poke();
    finish(false);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(load).toHaveBeenCalledTimes(1);
    loader.stop();
  });

  it('a rejection counts as a failure', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(true);
    const loader = startStatsLoader(load);
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(2);
    loader.stop();
  });

  it('pauses in a hidden tab and asks once it is visible again', async () => {
    const load = vi.fn().mockResolvedValue(true);
    const loader = startStatsLoader(load);
    visibility('hidden');
    await vi.advanceTimersByTimeAsync(120_000);
    loader.poke();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(load).not.toHaveBeenCalled();
    visibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);
    loader.stop();
  });

  it('stops asking after stop', async () => {
    const load = vi.fn().mockResolvedValue(true);
    const loader = startStatsLoader(load);
    loader.poke();
    loader.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(load).not.toHaveBeenCalled();
  });
});
