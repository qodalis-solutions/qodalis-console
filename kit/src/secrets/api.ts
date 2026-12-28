import type { KitApi } from '../connections/api';
import type { Paged } from '../connections/types';

export const SECRETS_API = '/api/v1/qcli/secrets';

const enc = encodeURIComponent;

/** The reserved segment that separates a secret's name (a path, it may contain `/`) from the action under it. */
const ACTION_SEGMENT = '-';

/**
 * The URL of a secret or of an action on it: every segment of the name URL-encoded with a literal `/` between
 * (`/secrets/prod/db/password`), the action after `/-/` (`secretPath('prod/db', 'versions', 3)` is
 * `/secrets/prod/db/-/versions/3`). Names are paths since the second round of the vault.
 */
export function secretPath(name: string, ...action: (string | number)[]): string {
  const base = `${SECRETS_API}/${name.split('/').map(enc).join('/')}`;
  return action.length ? `${base}/${ACTION_SEGMENT}/${action.map(part => enc(String(part))).join('/')}` : base;
}

export type SecretType = 'text' | 'login' | 'keyvalue' | 'json' | 'certificate' | 'file';
export const SECRET_TYPES: readonly SecretType[] = ['text', 'login', 'keyvalue', 'json', 'certificate', 'file'];
export type SecretStatus = 'ok' | 'due_soon' | 'overdue' | 'expired';
export type OnExpiry = 'warn' | 'block';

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
  /** The second round of the vault (an older server leaves these out): the type, its field names and the dates that decide the status. */
  type?: SecretType;
  fields?: string[];
  expiresAt?: string;
  rotateEveryDays?: number;
  rotationDueAt?: string;
  onExpiry?: OnExpiry;
  status?: SecretStatus;
  lastUsedAt?: string;
  /** A certificate's parsed public part. */
  certificate?: { subject: string; issuer: string; notBefore: string; notAfter: string; fingerprint256: string };
  /** A file's name, type and size in bytes. */
  file?: { fileName: string; contentType: string; size: number };
}

/** `GET /overview`: the counts of the page header. */
export interface SecretsOverview {
  total: number;
  byType: Record<SecretType, number>;
  byStatus: Record<SecretStatus, number>;
  unreadable: number;
  neverUsed: number;
  plainTextSettings: number;
  mounts: unknown[];
  key: { keySource: SecretsStatus['keySource']; kid?: string; needsRekey: boolean | number };
}

/** `GET /folders`: a folder that exists or is implied by a secret's path. */
export interface SecretFolder {
  path: string;
  description?: string;
  /** The secrets below it, in its subfolders too. */
  count: number;
  /** The two folders of managed secrets. */
  builtin?: 'settings' | 'connections';
}

/** One entry of `GET /{name}/-/versions`. Never a value. */
export interface SecretVersion {
  version: number;
  createdAt: string;
  createdBy?: string;
  comment?: string;
  current: boolean;
  fields: string[];
  changedFields: string[];
  readable: boolean;
}

export interface GenerateOptions {
  kind: 'password' | 'token' | 'hex' | 'base64' | 'uuid' | 'passphrase';
  length?: number;
  upper?: boolean;
  lower?: boolean;
  digits?: boolean;
  symbols?: boolean;
  excludeAmbiguous?: boolean;
  words?: number;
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

function query(params: object): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params as Record<string, string | number | boolean | undefined>)) if (value !== undefined && (value !== '' || key === 'folder')) out.set(key, String(value));
  const text = out.toString();
  return text ? `?${text}` : '';
}

/** `GET /secrets` (permission `secrets:read`): paged, `q` filters by name. Managed secrets are left out unless asked for. */
export interface ListSecretsParams {
  page?: number;
  size?: number;
  q?: string;
  managed?: boolean;
  owner?: string;
  /** The folder and everything below it; with `direct`, only its own secrets (`folder=` is the root). */
  folder?: string;
  direct?: boolean;
  type?: SecretType;
  status?: SecretStatus;
  readable?: boolean;
  neverUsed?: boolean;
  sort?: 'name' | 'updatedAt' | 'lastUsedAt' | 'expiresAt';
  dir?: 'asc' | 'desc';
}

export function listSecrets(api: KitApi, params: ListSecretsParams = {}): Promise<Paged<SecretSummary>> {
  return api.get<Paged<SecretSummary>>(`${SECRETS_API}${query(params)}`);
}

/** `GET /secrets/status`. */
export function getSecretsStatus(api: KitApi): Promise<SecretsStatus> {
  return api.get<SecretsStatus>(`${SECRETS_API}/status`);
}

/** `GET /secrets/{name}`: the metadata and who uses it (`usedBy` is a list here). */
export function getSecret(api: KitApi, name: string): Promise<Omit<SecretSummary, 'usedBy'> & { usedBy?: SecretUsage[] }> {
  return api.get(secretPath(name));
}

export interface SecretWrite {
  /** A new value (type `text`); a body without it changes only the metadata. */
  value?: string;
  /**
   * The fields of the other types. A field left out keeps its stored value, `null` removes it; a `json` document is
   * `{ $: <any JSON> }`, a `file` is `{ content: <base64>, fileName, contentType }`.
   */
  fields?: Record<string, unknown>;
  type?: SecretType;
  description?: string;
  owner?: string | null;
  expiresAt?: string | null;
  rotateEveryDays?: number | null;
  onExpiry?: OnExpiry;
  /** The comment of the version this write makes. */
  comment?: string;
  /** The version the person saw: a newer one answers 409 `version_conflict`. */
  expectedVersion?: number;
}

/** `PUT /secrets/{name}` (`secrets:write`): creates or replaces. */
export function putSecret(api: KitApi, name: string, body: SecretWrite): Promise<SecretSummary> {
  return api.put<SecretSummary>(secretPath(name), body);
}

/** `DELETE /secrets/{name}` (409 `in_use` unless `force`; 409 `managed` for a managed one). */
export function deleteSecret(api: KitApi, name: string, force = false): Promise<unknown> {
  return api.del(`${secretPath(name)}${force ? '?force=true' : ''}`);
}

/** `POST /secrets/{name}/reveal` (`secrets:reveal`): the value, for a reason of 3 to 200 characters. */
export function revealSecret(api: KitApi, name: string, reason: string): Promise<{ value: string }> {
  return api.post<{ value: string }>(`${secretPath(name)}/reveal`, { reason });
}

/** `GET /overview` (an older server answers 404: it has the first-round vault only). */
export function getSecretsOverview(api: KitApi): Promise<SecretsOverview> {
  return api.get<SecretsOverview>(`${SECRETS_API}/overview`);
}

/** `GET /folders`. */
export function listSecretFolders(api: KitApi): Promise<SecretFolder[]> {
  return api.get<SecretFolder[]>(`${SECRETS_API}/folders`);
}

/** `POST /{name}/-/reveal`: one field of the secret (or the text), audited and rate limited (429 `rate_limited`). */
export function revealSecretField(api: KitApi, name: string, field?: string): Promise<{ value: string }> {
  return api.post<{ value: string }>(secretPath(name, 'reveal'), field ? { field } : {});
}

/** `GET /{name}/-/versions`: the history, newest first, paged. */
export function listSecretVersions(api: KitApi, name: string, params: { page?: number; size?: number } = {}): Promise<Paged<SecretVersion>> {
  return api.get<Paged<SecretVersion>>(`${secretPath(name, 'versions')}${query(params)}`);
}

/** `POST /{name}/-/versions/{v}/reveal`. */
export function revealSecretVersion(api: KitApi, name: string, version: number, field?: string): Promise<{ value: string }> {
  return api.post<{ value: string }>(secretPath(name, 'versions', version, 'reveal'), field ? { field } : {});
}

/** `POST /{name}/-/versions/{v}/restore`: makes a new version with that value. */
export function restoreSecretVersion(api: KitApi, name: string, version: number): Promise<SecretSummary> {
  return api.post<SecretSummary>(secretPath(name, 'versions', version, 'restore'), {});
}

/** `DELETE /{name}/-/versions/{v}` (`secrets:admin`). */
export function deleteSecretVersion(api: KitApi, name: string, version: number): Promise<unknown> {
  return api.del(secretPath(name, 'versions', version));
}

/** `POST /generate`: a new random value made on the server (nothing is stored or logged). */
export function generateSecret(api: KitApi, options: GenerateOptions): Promise<{ value: string; entropyBits: number }> {
  return api.post<{ value: string; entropyBits: number }>(`${SECRETS_API}/generate`, options);
}

/** `POST /{name}/-/rotate`: a new version, with a value generated on the server or one given; the answer has no value. */
export function rotateSecret(api: KitApi, name: string, body: { generate?: GenerateOptions; field?: string; value?: string; comment?: string }): Promise<SecretSummary> {
  return api.post<SecretSummary>(secretPath(name, 'rotate'), body);
}

/** `POST /secrets/migrate` (`secrets:admin`): moves the plain-text secret settings into the vault. */
export function migrateSecrets(api: KitApi): Promise<{ moved: number; failed: number }> {
  return api.post<{ moved: number; failed: number }>(`${SECRETS_API}/migrate`);
}

/** `POST /secrets/rekey` (`secrets:admin`): wraps the secrets under a previous key with the current one. */
export function rekeySecrets(api: KitApi): Promise<{ rewrapped: number; unreadable: number }> {
  return api.post<{ rewrapped: number; unreadable: number }>(`${SECRETS_API}/rekey`);
}
