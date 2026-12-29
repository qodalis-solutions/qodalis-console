/**
 * The keys of a request body, from a fixed list. The servers refuse a key a route does not take (400 `invalid`, `fields.<key>`), so every
 * call to a route that does so sends its body through {@link pick} with the route's list (cli-server-node `refuseUnknownKeys`): a field
 * read back from an answer, or left over in a form, can never reach the wire.
 */
export function pick<T extends object>(body: T, keys: readonly string[]): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if ((body as Record<string, unknown>)[key] !== undefined) out[key] = (body as Record<string, unknown>)[key];
  return out as Partial<T>;
}
