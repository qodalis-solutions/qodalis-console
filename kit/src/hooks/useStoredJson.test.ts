// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useStoredJson } from './useStoredJson';

const KEY = 'test:json';
const validate = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every(x => typeof x === 'string') ? (v as string[]) : undefined);

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('useStoredJson', () => {
  it('gives the fallback when nothing is stored', () => {
    const { result } = renderHook(() => useStoredJson(KEY, validate, ['x']));
    expect(result.current[0]).toEqual(['x']);
  });

  it('reads a valid stored value once on mount', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'b']));
    const { result } = renderHook(() => useStoredJson(KEY, validate, []));
    expect(result.current[0]).toEqual(['a', 'b']);
  });

  it('gives the fallback for corrupt JSON and for a value the validator refuses', () => {
    localStorage.setItem(KEY, '{not json');
    expect(renderHook(() => useStoredJson(KEY, validate, ['f'])).result.current[0]).toEqual(['f']);
    localStorage.setItem(KEY, JSON.stringify({ a: 1 }));
    expect(renderHook(() => useStoredJson(KEY, validate, ['f'])).result.current[0]).toEqual(['f']);
  });

  it('gives the fallback when storage throws, and the setter still works and never throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { result } = renderHook(() => useStoredJson(KEY, validate, ['f']));
    expect(result.current[0]).toEqual(['f']);
    act(() => result.current[1](['n']));
    expect(result.current[0]).toEqual(['n']);
  });

  it('stores what the setter gets', () => {
    const { result } = renderHook(() => useStoredJson(KEY, validate, []));
    act(() => result.current[1](['q']));
    expect(result.current[0]).toEqual(['q']);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['q']);
  });

  it('re-reads from the new key when the key changes, before any write', () => {
    localStorage.setItem('a', JSON.stringify(['from a']));
    localStorage.setItem('b', JSON.stringify(['from b']));
    const { result, rerender } = renderHook(({ k }: { k: string }) => useStoredJson(k, validate, ['f']), { initialProps: { k: 'a' } });
    expect(result.current[0]).toEqual(['from a']);
    rerender({ k: 'b' });
    expect(result.current[0]).toEqual(['from b']);
    expect(JSON.parse(localStorage.getItem('a')!)).toEqual(['from a']);
    rerender({ k: 'missing' });
    expect(result.current[0]).toEqual(['f']);
  });

  it('writes to the current key and never overwrites the new key with the old key\'s value', () => {
    localStorage.setItem('b', JSON.stringify(['keep b']));
    const { result, rerender } = renderHook(({ k }: { k: string }) => useStoredJson(k, validate, []), { initialProps: { k: 'a' } });
    act(() => result.current[1](['new a']));
    rerender({ k: 'b' });
    expect(JSON.parse(localStorage.getItem('b')!)).toEqual(['keep b']);
    act(() => result.current[1](['new b']));
    expect(JSON.parse(localStorage.getItem('b')!)).toEqual(['new b']);
    expect(JSON.parse(localStorage.getItem('a')!)).toEqual(['new a']);
  });

  it('keeps a stored null when the validator accepts it', () => {
    localStorage.setItem(KEY, 'null');
    const nullable = (v: unknown): string | null | undefined => (v === null || typeof v === 'string' ? v : undefined);
    const { result } = renderHook(() => useStoredJson<string | null>(KEY, nullable, 'fallback'));
    expect(result.current[0]).toBeNull();
  });

  it('takes an updater function, applied to the latest value even within one render', () => {
    const { result } = renderHook(() => useStoredJson<string[]>(KEY, validate, []));
    act(() => {
      result.current[1](prev => [...prev, 'a']);
      result.current[1](prev => [...prev, 'b']);
    });
    expect(result.current[0]).toEqual(['a', 'b']);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['a', 'b']);
  });

  it('follows another window that changes the stored value (the storage event)', () => {
    const { result } = renderHook(() => useStoredJson(KEY, validate, ['f']));
    act(() => {
      localStorage.setItem(KEY, JSON.stringify(['other']));
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }));
    });
    expect(result.current[0]).toEqual(['other']);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'some:other:key', storageArea: localStorage }));
    });
    expect(result.current[0]).toEqual(['other']);
  });
});
