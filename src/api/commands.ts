import { fetchAllPages, pageOrSlice, type PagedAnswer } from '@qodalis/console-kit';
import { apiFetch } from './client';
import type { CommandDescriptor, CommandStatsResponse } from '../types';
import { matchesCommandSearch } from '../pages/commands/commandInfo';

/** Every command, as the server answers without paging (the old call; the web CLI's plugins read it). */
export function getCommands(): Promise<CommandDescriptor[]> {
  return apiFetch<CommandDescriptor[]>('/api/v1/qcli/commands');
}

/**
 * One page of the commands, by name (`page` 1-based, `size` 1..100); `q` searches name, description and aliases on the
 * server. A server that does not page yet answers every command: filtered, sorted and cut here.
 */
export async function getCommandsPage({ page, size, q = '' }: { page: number; size: number; q?: string }): Promise<PagedAnswer<CommandDescriptor>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (q.trim()) query.set('q', q.trim());
  const answer = await apiFetch<unknown>(`/api/v1/qcli/commands?${query}`);
  const paged = answer as { items?: unknown; total?: unknown } | null;
  if (paged && !Array.isArray(paged) && Array.isArray(paged.items) && typeof paged.total === 'number') return answer as PagedAnswer<CommandDescriptor>;
  const rows = (Array.isArray(answer) ? (answer as CommandDescriptor[]) : [])
    .filter(cmd => matchesCommandSearch(cmd, q))
    .sort((a, b) => a.command.localeCompare(b.command));
  return pageOrSlice<CommandDescriptor>(rows, page, size);
}

/** Every command matching `q` (pages of 100), for a view that sorts them by something the server does not (runs, failures). */
export function getAllCommands(q = ''): Promise<CommandDescriptor[]> {
  return fetchAllPages(({ page, size }) => getCommandsPage({ page, size, q }));
}

/** Executions of each command since the server started (servers since 1.0.0-beta.19). */
export function getCommandStats(): Promise<CommandStatsResponse> {
  return apiFetch<CommandStatsResponse>('/api/v1/qcli/commands/stats');
}
