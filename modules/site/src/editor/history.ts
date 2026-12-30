/** An immutable undo/redo history. Every function returns a new value (or the same one when nothing changes). */
export interface History<T> {
  readonly present: T;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly past: readonly T[];
  readonly future: readonly T[];
  /** JSON of the last saved value. */
  readonly saved: string;
  readonly limit: number;
  readonly lastKey: string | null;
  readonly lastAt: number;
}

const json = (value: unknown) => JSON.stringify(value);

function make<T>(h: Pick<History<T>, 'present' | 'past' | 'future' | 'saved' | 'limit' | 'lastKey' | 'lastAt'>): History<T> {
  return { ...h, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}

export function createHistory<T>(initial: T, limit = 100): History<T> {
  return make({ present: initial, past: [], future: [], saved: json(initial), limit: Math.max(1, limit), lastKey: null, lastAt: 0 });
}

/**
 * Makes `next` the present. A value equal to the present (same reference or same JSON) is ignored. A push with the same non-empty
 * `coalesceKey` as the previous push, within 1000 ms, replaces the present instead of adding an entry (typing in a field is one step).
 * A push after an undo drops the redo stack.
 */
export function push<T>(history: History<T>, next: T, coalesceKey?: string, now: number = Date.now()): History<T> {
  if (next === history.present || json(next) === json(history.present)) return history;
  const key = coalesceKey ? coalesceKey : null;
  const coalesce = key !== null && key === history.lastKey && now - history.lastAt <= 1000 && history.past.length > 0;
  if (coalesce) return make({ ...history, present: next, future: [], lastAt: now });
  const past = [...history.past, history.present];
  if (past.length > history.limit) past.splice(0, past.length - history.limit);
  return make({ ...history, present: next, past, future: [], lastKey: key, lastAt: now });
}

export function undo<T>(history: History<T>): History<T> {
  if (!history.canUndo) return history;
  const past = history.past.slice(0, -1);
  return make({ ...history, present: history.past[history.past.length - 1], past, future: [history.present, ...history.future], lastKey: null, lastAt: 0 });
}

export function redo<T>(history: History<T>): History<T> {
  if (!history.canRedo) return history;
  const [present, ...future] = history.future;
  return make({ ...history, present, past: [...history.past, history.present], future, lastKey: null, lastAt: 0 });
}

/** Marks the present as the saved state. */
export function markSaved<T>(history: History<T>): History<T> {
  const saved = json(history.present);
  return saved === history.saved ? history : { ...history, saved, lastKey: null, lastAt: 0 };
}

/** Whether the present differs from the saved state (undoing back to it is not dirty). */
export const isDirty = <T>(history: History<T>): boolean => json(history.present) !== history.saved;
