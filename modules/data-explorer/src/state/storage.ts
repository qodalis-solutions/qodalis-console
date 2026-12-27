/** The prefix of every key this module keeps in local storage. */
export const STORAGE_PREFIX = 'qodalis-console.data-explorer.';

/** A stored JSON value, or undefined when it is missing, not JSON or storage is blocked. */
export function readJson(key: string): unknown {
  try {
    const text = localStorage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Stores a JSON value; never throws (storage full, blocked or the value not serializable). False when it was not kept. */
export function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
