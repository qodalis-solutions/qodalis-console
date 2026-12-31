/**
 * The Console-side "data changed" signal: the assistant changed something, so what is on screen should read its data
 * again. Only explicit `onDataChanged` subscriptions are on this bus (the kit's `useLiveReload` / `useServerEvents`
 * make one, bypassing their `filter`); raw `onServerEvent` listeners are not, since they may ignore the signal.
 */
type Entry = { owner: symbol; page: boolean; handler: () => void };
const entries = new Set<Entry>();

/** Registers a handler of the context `owner`; `page` marks the context of the routed page (what counts as "heard"). */
export function listenForDataChanged(owner: symbol, page: boolean, handler: () => void): () => void {
  const entry = { owner, page, handler };
  entries.add(entry);
  return () => void entries.delete(entry);
}

/**
 * Runs every handler except the sender's own (one that throws is skipped); true when the routed page in view has at
 * least one, so it refetches by itself. Panels and widgets of other pages are told but do not count.
 */
export function notifyDataChanged(sender: symbol): boolean {
  let heard = false;
  for (const entry of [...entries]) {
    if (entry.owner === sender) continue;
    try {
      entry.handler();
    } catch {
      // A page's failing handler must not stop the others, nor the caller
    }
    if (entry.page) heard = true;
  }
  return heard;
}
