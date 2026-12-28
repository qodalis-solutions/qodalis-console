import type { KitApi } from '../connections/api';
import type { Paged } from '../connections/types';

export const SECRETS_API = '/api/v1/qcli/secrets';

const enc = encodeURIComponent;

/** An entry of `GET /secrets`: metadata only, never a value. */
export interface SecretSummary {
  name: string;
  description?: string;
  /** `null` (or left out): shared, anything may use it; else the id of the plugin that owns it. */
  owner?: string | null;
  /** Created by the server for a setting or a connection field; removed with its owner record. */
  managed?: boolean;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
  /** The last time the value (not the metadata) changed. */
  rotatedAt?: string;
  /** The master key that wraps its value. */
  kid?: string;
  /** False when the key it needs is missing: the secret is listed but cannot be used. */
  readable?: boolean;
  /** How many settings and connections point at it. */
  usedBy?: { settings: number; connections: number };
}

/** One user of a secret, from `GET /{name}` and the 409 `in_use` answer. */
export interface SecretUsage {
  kind: 'setting' | 'connection';
  provider?: string;
  section?: string;
  key?: string;
  /** The connection's name (kind `connection`). */
  connection?: string;
}

/** `GET /status`. */
export interface SecretsStatus {
  backend: string;
  /** `none` with `writable`: no key yet, one is generated at the first write; without it the server needs `QCLI_SECRETS_KEY`. */
  keySource: 'env' | 'file' | 'code' | 'generated' | 'none';
  kid?: string;
  previousKids?: string[];
  /** Secrets whose key is missing. */
  unreadable: number;
  /** Secrets still wrapped by a previous key. */
  needsRekey: number | boolean;
  writable: boolean;
  /** Secret settings that still hold a literal. */
  /** The settings, or only their count (an older server). */
  plainTextSettings: { provider: string; section: string; key: string }[] | number;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') out.set(key, String(value));
  const text = out.toString();
  return text ? `?${text}` : '';
}

/** `GET /secrets` (permission `secrets:read`): paged, `q` filters by name. Managed secrets are left out unless asked for. */
export function listSecrets(api: KitApi, params: { page?: number; size?: number; q?: string; managed?: boolean; owner?: string } = {}): Promise<Paged<SecretSummary>> {
  return api.get<Paged<SecretSummary>>(`${SECRETS_API}${query(params)}`);
}

/** `GET /secrets/status`. */
export function getSecretsStatus(api: KitApi): Promise<SecretsStatus> {
  return api.get<SecretsStatus>(`${SECRETS_API}/status`);
}

/** `GET /secrets/{name}`: the metadata and who uses it (`usedBy` is a list here). */
export function getSecret(api: KitApi, name: string): Promise<Omit<SecretSummary, 'usedBy'> & { usedBy?: SecretUsage[] }> {
  return api.get(`${SECRETS_API}/${enc(name)}`);
}

export interface SecretWrite {
  /** A new value; a body without it changes only the metadata. */
  value?: string;
  description?: string;
  owner?: string | null;
}

/** `PUT /secrets/{name}` (`secrets:write`): creates or replaces. */
export function putSecret(api: KitApi, name: string, body: SecretWrite): Promise<SecretSummary> {
  return api.put<SecretSummary>(`${SECRETS_API}/${enc(name)}`, body);
}

/** `DELETE /secrets/{name}` (409 `in_use` unless `force`; 409 `managed` for a managed one). */
export function deleteSecret(api: KitApi, name: string, force = false): Promise<unknown> {
  return api.del(`${SECRETS_API}/${enc(name)}${force ? '?force=true' : ''}`);
}

/** `POST /secrets/{name}/reveal` (`secrets:reveal`): the value, for a reason of 3 to 200 characters. */
export function revealSecret(api: KitApi, name: string, reason: string): Promise<{ value: string }> {
  return api.post<{ value: string }>(`${SECRETS_API}/${enc(name)}/reveal`, { reason });
}

/** `POST /secrets/migrate` (`secrets:admin`): moves the plain-text secret settings into the vault. */
export function migrateSecrets(api: KitApi): Promise<{ moved: number; failed: number }> {
  return api.post<{ moved: number; failed: number }>(`${SECRETS_API}/migrate`);
}

/** `POST /secrets/rekey` (`secrets:admin`): wraps the secrets under a previous key with the current one. */
export function rekeySecrets(api: KitApi): Promise<{ rewrapped: number; unreadable: number }> {
  return api.post<{ rewrapped: number; unreadable: number }>(`${SECRETS_API}/rekey`);
}
