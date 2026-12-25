import { apiFetch } from './client';
import { ApiError } from './client';
import type { ServiceHealth, ServerAttentionItem, ServerStatusResponse, CapabilitiesResponse, StatusHistoryResponse } from '../types';

export function getStatus(): Promise<ServerStatusResponse> {
  return apiFetch<ServerStatusResponse>('/api/v1/qcli/status');
}

export function getCapabilities(): Promise<CapabilitiesResponse> {
  return apiFetch<CapabilitiesResponse>('/api/v1/qcli/capabilities');
}

/** The admin plugin's samples of the status, oldest first (servers since 1.0.0-beta.19). */
export function getStatusHistory(minutes = 60): Promise<StatusHistoryResponse> {
  return apiFetch<StatusHistoryResponse>(`/api/v1/qcli/status/history?minutes=${minutes}`);
}

/** An endpoint of a newer server: null when the server does not have it (404/405/501), so its cards are simply absent. */
async function optional<T>(path: string): Promise<T | null> {
  try {
    return await apiFetch<T>(path);
  } catch (err) {
    if (err instanceof ApiError && [404, 405, 501].includes(err.status)) return null;
    throw err;
  }
}

/** The outside services the host depends on (servers since 1.0.0-beta.49); null on older servers. */
export async function getServiceHealth(): Promise<ServiceHealth[] | null> {
  const response = await optional<{ items?: ServiceHealth[] }>('/api/v1/qcli/status/services');
  return response && Array.isArray(response.items) ? response.items : null;
}

/** The server's own "Needs attention" items (servers since 1.0.0-beta.49); null on older servers. */
export async function getAttention(): Promise<ServerAttentionItem[] | null> {
  const response = await optional<{ items?: ServerAttentionItem[] }>('/api/v1/qcli/attention');
  return response && Array.isArray(response.items) ? response.items : null;
}

/** The server's version (`GET /version`); null on a server without the route. */
export async function getServerVersion(): Promise<string | null> {
  const response = await optional<{ version?: string }>('/api/v1/qcli/version');
  return response && typeof response.version === 'string' ? response.version : null;
}
