import { useCallback, useEffect, useState } from 'react';
import { useOptionalConsole } from '../extension/defineExtension';
import { FS_API } from './api';
import type { FsFetch } from './types';

/**
 * Download tickets: `POST /api/qd/fs/ticket` gives a short-lived token that `GET /fs/download?...&ticket=` accepts instead of
 * the Authorization header, so a picture, a video or a PDF can be an element's `src` (the browser streams it with ranges and
 * caches it) although the Console's sign-in cannot travel with a plain element request. A server without the route answers
 * 404: the files then load through `fetch` into a Blob, as before.
 */
interface TicketState {
  ticket?: string;
  expiresAt: number;
  pending?: Promise<string | null>;
  /** The server has no ticket route (older server): do not ask again. */
  unsupported?: boolean;
}

/** Per `fetch` and per user: a ticket was issued to one person and must never serve another who signs in on the same page. */
const states = new WeakMap<FsFetch, Map<string, TicketState>>();
const SPARE_MS = 60_000;

function stateOf(fetch: FsFetch, user: string): TicketState {
  let perUser = states.get(fetch);
  if (!perUser) {
    perUser = new Map();
    states.set(fetch, perUser);
  }
  // Signing in as someone else drops what was issued to the others
  for (const key of perUser.keys()) if (key !== user) perUser.delete(key);
  let found = perUser.get(user);
  if (!found) {
    found = { expiresAt: 0 };
    perUser.set(user, found);
  }
  return found;
}

/**
 * A valid ticket, shared by every caller of the same `fetch`, renewed when under a minute is left (`renew`: whatever is
 * cached is dropped first, for a request that failed with it). `null`: no tickets here (older server, or the call failed).
 */
export function getTicket(fetch: FsFetch, renew = false, user = ''): Promise<string | null> {
  const state = stateOf(fetch, user);
  if (state.unsupported) return Promise.resolve(null);
  if (!renew && state.ticket && state.expiresAt - Date.now() > SPARE_MS) return Promise.resolve(state.ticket);
  if (state.pending) return state.pending;
  state.pending = (async () => {
    try {
      const res = await fetch(`${FS_API}/ticket`, { method: 'POST', headers: { Accept: 'application/json' } });
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        state.unsupported = true;
        return null;
      }
      if (!res.ok) return null;
      const body = (await res.json()) as { ticket?: string; expiresIn?: number };
      if (!body.ticket) return null;
      state.ticket = body.ticket;
      state.expiresAt = Date.now() + (body.expiresIn ?? 300) * 1000;
      return body.ticket;
    } catch {
      return null;
    } finally {
      state.pending = undefined;
    }
  })();
  return state.pending;
}

/** Forgets what is known about the server's ticket route (tests, and a server that was upgraded). */
export function resetTickets(fetch: FsFetch): void {
  states.delete(fetch);
}

/** The download URL of a file with a ticket: `<apiBase>/api/qd/fs/download?path=…&inline=1&ticket=…`. */
export function ticketUrl(apiBase: string, path: string, ticket: string): string {
  // The server accepts a ticket only with inline=1 (anything else is a 401), so the URL always carries it
  return `${apiBase}${FS_API}/download?path=${encodeURIComponent(path)}&inline=1&ticket=${encodeURIComponent(ticket)}`;
}

/**
 * The URL an element can load a file from. `undefined` while the ticket is being asked for, a string when there is one, `null`
 * when this server gives none (load the file through `fetch`). `renew()` gets a fresh ticket (call it when the element fails,
 * e.g. a video whose ticket expired mid-play); the URL then changes.
 */
export function useFileUrl(fetch: FsFetch, path: string | null, options: { apiBase?: string } = {}): { url: string | null | undefined; renew: () => Promise<string | null> } {
  const context = useOptionalConsole();
  const apiBase = options.apiBase ?? context?.apiBase ?? '';
  const user = context?.user.id ?? '';
  const [ticket, setTicket] = useState<{ fetch: FsFetch; user: string; value: string | null } | null>(null);
  useEffect(() => {
    if (path === null) return;
    let stale = false;
    void getTicket(fetch, false, user).then(value => { if (!stale) setTicket({ fetch, user, value }); });
    return () => { stale = true; };
  }, [fetch, path, user]);
  const renew = useCallback(async () => {
    const value = await getTicket(fetch, true, user);
    setTicket({ fetch, user, value });
    return value;
  }, [fetch, user]);
  const current = ticket?.fetch === fetch && ticket.user === user ? ticket.value : undefined;
  const url = path === null ? null : current === undefined ? undefined : current === null ? null : ticketUrl(apiBase, path, current);
  return { url, renew };
}
