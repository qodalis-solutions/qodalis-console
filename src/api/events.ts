import { pageOrSlice, type PagedAnswer } from '@qodalis/console-kit';
import { apiFetch } from './client';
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
