import type { KitApi } from '../connections/api';
import type { Paged } from '../connections/types';

export const SECRETS_API = '/api/v1/qcli/secrets';

/** An entry of `GET /secrets`: metadata only, never a value. */
export interface SecretSummary {
  name: string;
  description?: string;
  owner?: string;
  managed?: boolean;
  readable?: boolean;
  usedBy?: unknown;
  updatedAt?: string;
}

/** `GET /secrets` (permission `secrets:read`): paged, `q` filters by name. Managed secrets are left out unless asked for. */
export function listSecrets(api: KitApi, params: { page?: number; size?: number; q?: string; managed?: boolean } = {}): Promise<Paged<SecretSummary>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(key, String(value));
  const text = query.toString();
  return api.get<Paged<SecretSummary>>(`${SECRETS_API}${text ? `?${text}` : ''}`);
}
