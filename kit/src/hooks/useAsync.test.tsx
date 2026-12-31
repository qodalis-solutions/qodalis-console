// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useAsync, type AsyncResult } from './useAsync';

afterEach(cleanup);

/** A request the test answers when it wants to. */
function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

describe('useAsync', () => {
  it('is loading from the render its deps change in, until the request for those deps settles', async () => {
    const renders: Array<{ dep: string; result: AsyncResult<string> }> = [];
    const second = held<string>();
    const { rerender } = renderHook(
      ({ dep }) => {
        const result = useAsync(() => (dep === 'one' ? Promise.resolve('first') : second.promise), [dep]);
        renders.push({ dep, result });
        return result;
      },
      { initialProps: { dep: 'one' } },
    );
    await waitFor(() => expect(renders.at(-1)!.result.data).toBe('first'));
    expect(renders.at(-1)!.result.loading).toBe(false);

    const mark = renders.length;
    rerender({ dep: 'two' });
    // Let the effect, and anything it sets, commit
    await act(async () => {});
    const after = renders.slice(mark);
    expect(after.length).toBeGreaterThan(0);
    for (const r of after) expect(r.result.loading).toBe(true);

    await act(async () => second.resolve('second'));
    await waitFor(() => expect(renders.at(-1)!.result.loading).toBe(false));
    expect(renders.at(-1)!.result.data).toBe('second');
  });

  it('a quiet refresh keeps the data and never turns loading on; refetch does', async () => {
    let value = 'a';
    const renders: Array<AsyncResult<string>> = [];
    const gate = { current: held<string>() };
    const { result } = renderHook(() => {
      const r = useAsync(() => (value === 'a' ? Promise.resolve('a') : gate.current.promise), []);
      renders.push(r);
      return r;
    });
    await waitFor(() => expect(result.current.data).toBe('a'));
    expect(result.current.loading).toBe(false);

    value = 'b';
    const mark = renders.length;
    let done!: Promise<boolean>;
    act(() => { done = result.current.refresh(); });
    await act(async () => {});
    expect(renders.slice(mark).every(r => !r.loading && r.data === 'a')).toBe(true);
    await act(async () => { gate.current.resolve('b'); await done; });
    expect(result.current.data).toBe('b');
    expect(result.current.loading).toBe(false);

    gate.current = held<string>();
    act(() => result.current.refetch());
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBe('b');
    await act(async () => gate.current.resolve('c'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBe('c');
  });

  it('only the latest request updates the state', async () => {
    const first = held<string>();
    const second = held<string>();
    const { result, rerender } = renderHook(({ dep }) => useAsync(() => (dep === 1 ? first.promise : second.promise), [dep]), { initialProps: { dep: 1 } });
    rerender({ dep: 2 });
    await act(async () => first.resolve('stale'));
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => second.resolve('fresh'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBe('fresh');
  });
});
