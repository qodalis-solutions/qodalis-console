import { useCallback, useEffect, useRef, useState } from 'react';
import { readStored, writeStored } from './useStoredState';

function read<T>(key: string, validate: (value: unknown) => T | undefined, fallback: T): T {
  const stored = readStored(key);
  if (stored === null) return fallback;
  try {
    const value = validate(JSON.parse(stored));
    return value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

/**
 * A structured value remembered per viewer in localStorage (query tabs, saved layouts). It is read on mount and again
 * whenever `key` changes (before anything is written, so a key that is not known yet cannot overwrite another one), and
 * checked by `validate`, which returns the typed value or `undefined` for anything it does not accept (`null` is a
 * value); corrupt JSON, a refused value and blocked storage all give `fallback`. The setter stores the value under the
 * current key and never throws; it takes the new value or a function of the current one. Another window that changes the
 * stored value under the same key is followed (the `storage` event).
 */
export function useStoredJson<T>(key: string, validate: (value: unknown) => T | undefined, fallback: T): [T, (next: T | ((previous: T) => T)) => void] {
  const [state, setState] = useState(() => ({ key, value: read(key, validate, fallback) }));
  const latest = useRef({ validate, fallback });
  useEffect(() => { latest.current = { validate, fallback }; });
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key || (e.storageArea && e.storageArea !== window.localStorage)) return;
      setState({ key, value: read(key, latest.current.validate, latest.current.fallback) });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);
  let current = state;
  if (state.key !== key) {
    // "Adjust state on a prop change": the render that sees the new key reads from it right away
    current = { key, value: read(key, validate, fallback) };
    setState(current);
  }
  const valueRef = useRef(current.value);
  useEffect(() => { valueRef.current = current.value; });
  const set = useCallback((update: T | ((previous: T) => T)) => {
    const next = typeof update === 'function' ? (update as (previous: T) => T)(valueRef.current) : update;
    valueRef.current = next;
    setState({ key, value: next });
    try {
      writeStored(key, JSON.stringify(next));
    } catch {
      // Not serializable (a cycle, a BigInt): kept for this visit only
    }
  }, [key]);
  return [current.value, set];
}
