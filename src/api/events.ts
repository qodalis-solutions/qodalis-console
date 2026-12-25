import { pageOrSlice, type PagedAnswer } from '@qodalis/console-kit';
import { ApiError, apiFetch } from './client';
import type { WsClientInfo, WsClientsResponse } from '../types';

/** The connected event clients. Node and Python send the list; .NET sends `{ clients, total }`. */
export function wsClientsOf(response: WsClientsResponse | { clients?: WsClientInfo[] } | null | undefined): WsClientInfo[] {
  if (Array.isArray(response)) return response;
  return Array.isArray(response?.clients) ? response.clients : [];
}

/** A client matches a search when its id, address or type contains the text (what the server compares). */
function matchesClient(client: WsClientInfo, q: string): boolean {
  const text = q.trim().toLowerCase();
  return !text || [client.id, client.remoteAddress, client.type].some(v => String(v ?? '').toLowerCase().includes(text));
}

/**
 * One page of the connected event clients, newest connection first (`page` 1-based, `size` 1..100, `q` searches id,
 * address and type). A server that does not page yet answers every client: filtered and cut here.
 */
export async function getWsClientsPage({ page, size, q = '' }: { page: number; size: number; q?: string }): Promise<PagedAnswer<WsClientInfo>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (q.trim()) query.set('q', q.trim());
  const answer = await apiFetch<unknown>(`/api/v1/qcli/ws/clients?${query}`);
  const paged = answer as { items?: unknown; total?: unknown } | null;
  if (paged && !Array.isArray(paged) && Array.isArray(paged.items) && typeof paged.total === 'number') return answer as PagedAnswer<WsClientInfo>;
  const all = wsClientsOf(answer as WsClientsResponse).filter(c => matchesClient(c, q)).sort((a, b) => Date.parse(b.connectedAt) - Date.parse(a.connectedAt));
  return pageOrSlice<WsClientInfo>(all, page, size);
}

// --- Catalog, transport and dead letters (events transport contract, sections 4.4, 9 and 10) ---

export interface EventCatalogItem {
  type: string;
  description?: string;
  group?: string;
  source?: string;
  permission?: string;
  schema?: unknown;
  sample?: unknown;
  local?: boolean;
  publishable?: boolean;
}

/** One page of the event catalog (`page` 1-based, `size` 1..100, `q` searches type and description). */
export function getEventCatalog({ page, size, q = '' }: { page: number; size: number; q?: string }): Promise<PagedAnswer<EventCatalogItem>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (q.trim()) query.set('q', q.trim());
  return apiFetch<PagedAnswer<EventCatalogItem>>(`/api/v1/qcli/events/catalog?${query}`);
}

export interface EventGroupStats {
  group: string;
  pattern: string;
  source: string;
  pending: number;
  inFlight: number;
  dead: number;
  lastDeliveredAt?: string;
}

export interface EventTransportInfo {
  name: string;
  durable: boolean;
  instanceId: string;
  instances?: number;
  groups: EventGroupStats[];
}

/** The transport, or null on a server that does not have the route (404, an older one) or when the user may not read it (403). */
export const getEventTransport = () =>
  apiFetch<EventTransportInfo>('/api/v1/qcli/events/transport').catch((error: unknown) => {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  });

export interface DeadLetter {
  id: string;
  group: string;
  event: { id?: string; type?: string; timestamp?: string; data?: unknown } & Record<string, unknown>;
  attempts: number;
  error: string;
  failedAt: string;
}

export function getDeadLetters({ group, page, size }: { group: string; page: number; size: number }): Promise<PagedAnswer<DeadLetter>> {
  const query = new URLSearchParams({ group, page: String(page), size: String(size) });
  return apiFetch<PagedAnswer<DeadLetter>>(`/api/v1/qcli/events/dead-letters?${query}`);
}

/** `ids` omitted: every dead letter of the group. */
export const replayDeadLetters = (group: string, ids?: string[]) =>
  apiFetch<{ replayed: number }>('/api/v1/qcli/events/dead-letters/replay', { method: 'POST', body: JSON.stringify(ids ? { group, ids } : { group }) });
export const discardDeadLetters = (group: string, ids?: string[]) =>
  apiFetch<{ discarded: number }>('/api/v1/qcli/events/dead-letters/discard', { method: 'POST', body: JSON.stringify(ids ? { group, ids } : { group }) });
