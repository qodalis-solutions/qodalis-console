// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useLiveReloadFrom, type ServerEvent } from './liveReload';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function bus() {
  const events: Array<(event: ServerEvent) => void> = [];
  const changed: Array<() => void> = [];
  return {
    subscribe: (_pattern: string, listener: (event: ServerEvent) => void) => {
      events.push(listener);
      return () => void events.splice(events.indexOf(listener), 1);
    },
    onDataChanged: (handler: () => void) => {
      changed.push(handler);
      return () => void changed.splice(changed.indexOf(handler), 1);
    },
    event: (event: ServerEvent) => act(() => events.forEach(l => l(event))),
    signal: () => act(() => changed.forEach(h => h())),
    count: () => changed.length,
  };
}

describe('useLiveReloadFrom and the data-changed signal', () => {
  it('reloads once, debounced, on the signal whatever the filter says; events still obey the filter', () => {
    vi.useFakeTimers();
    const b = bus();
    const reload = vi.fn();
    renderHook(() => useLiveReloadFrom(b.subscribe, 'x:*', reload, { filter: () => false, delay: 10, onDataChanged: b.onDataChanged }));
    b.event({ type: 'x:1' });
    act(() => void vi.advanceTimersByTime(20));
    expect(reload).not.toHaveBeenCalled();
    b.signal();
    b.signal();
    act(() => void vi.advanceTimersByTime(20));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the signal for later while paused, and unsubscribes on unmount', () => {
    vi.useFakeTimers();
    const b = bus();
    const reload = vi.fn();
    const { rerender, unmount } = renderHook(({ paused }) => useLiveReloadFrom(b.subscribe, 'x:*', reload, { paused, delay: 10, onDataChanged: b.onDataChanged }), { initialProps: { paused: true } });
    b.signal();
    act(() => void vi.advanceTimersByTime(20));
    expect(reload).not.toHaveBeenCalled();
    rerender({ paused: false });
    act(() => void vi.advanceTimersByTime(20));
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
    expect(b.count()).toBe(0);
  });
});
