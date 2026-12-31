/**
 * The Console-side "data changed" signal: the assistant changed something, so the page in view should read its data
 * again. Listeners are the ones pages registered with `onServerEvent` (what `useLiveReload` / `useServerEvents` use),
 * so they treat it like a server event of type {@link DATA_CHANGED_EVENT} and refetch, debounced as for any event.
 */
export const DATA_CHANGED_EVENT = 'console:data-changed';

type Entry = { owner: symbol; listener: (event: Record<string, unknown>) => void };
const entries = new Set<Entry>();

/** Registers a page's event listener (whatever pattern it asked for) for the signal; returns the unsubscribe function. */
export function listenForDataChanged(owner: symbol, listener: Entry['listener']): () => void {
  const entry = { owner, listener };
  entries.add(entry);
  return () => void entries.delete(entry);
}

/** Tells every listener except the sender's own; true when at least one heard it (the page refetches by itself). */
export function notifyDataChanged(sender: symbol): boolean {
  const heard = [...entries].filter(e => e.owner !== sender);
  const event = { type: DATA_CHANGED_EVENT, timestamp: new Date().toISOString() };
  heard.forEach(e => e.listener(event));
  return heard.length > 0;
}
