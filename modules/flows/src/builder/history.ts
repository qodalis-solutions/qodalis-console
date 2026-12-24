/** Undo and redo over snapshots of a value. Pushes with the same key within `window` ms (dragging a node) are one entry. */
export interface History<T> {
  /** The current value. */
  readonly present: T;
  /** Records a new value; `key` marks changes that may merge with the previous push (the same key within 500 ms). */
  push(value: T, key?: string): void;
  undo(): T | undefined;
  redo(): T | undefined;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Starts again from `value`: nothing to undo or redo. */
  reset(value: T): void;
}

export const COALESCE_MS = 500;

export function createHistory<T>(initial: T, limit = 100, now: () => number = Date.now): History<T> {
  let past: T[] = [];
  let future: T[] = [];
  let present = initial;
  let lastKey: string | undefined;
  let lastAt = 0;
  return {
    get present() {
      return present;
    },
    push(value, key) {
      const at = now();
      const merge = key !== undefined && key === lastKey && at - lastAt <= COALESCE_MS && past.length > 0;
      if (!merge) {
        past.push(present);
        if (past.length > limit) past = past.slice(past.length - limit);
      }
      present = value;
      future = [];
      lastKey = key;
      lastAt = at;
    },
    undo() {
      if (past.length === 0) return undefined;
      future.push(present);
      present = past.pop()!;
      lastKey = undefined;
      return present;
    },
    redo() {
      if (future.length === 0) return undefined;
      past.push(present);
      present = future.pop()!;
      lastKey = undefined;
      return present;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    reset(value) {
      past = [];
      future = [];
      present = value;
      lastKey = undefined;
    },
  };
}
