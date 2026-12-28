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
  /** The environments that have a value of their own (a list shows the secret once); the others use the base value. */
  environments?: string[];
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

/** `url` with `?env=` (or `&env=`) when an environment is given: the secret routes take it (spec 1b.6). */
function withEnv(url: string, env?: string): string {
  return env ? `${url}${url.includes('?') ? '&' : '?'}env=${enc(env)}` : url;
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
  /** The environment whose values are listed (default: the server's own). */
  env?: string;
}

export function listSecrets(api: KitApi, params: ListSecretsParams = {}): Promise<Paged<SecretSummary>> {
  return api.get<Paged<SecretSummary>>(`${SECRETS_API}${query(params)}`);
}

/** `GET /secrets/status`. */
export function getSecretsStatus(api: KitApi): Promise<SecretsStatus> {
  return api.get<SecretsStatus>(`${SECRETS_API}/status`);
}

/** `GET /secrets/{name}`: the metadata and who uses it (`usedBy` is a list here). */
export function getSecret(api: KitApi, name: string, env?: string): Promise<Omit<SecretSummary, 'usedBy'> & { usedBy?: SecretUsage[] }> {
  return api.get(withEnv(secretPath(name), env));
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
export function putSecret(api: KitApi, name: string, body: SecretWrite, env?: string): Promise<SecretSummary> {
  return api.put<SecretSummary>(withEnv(secretPath(name), env), body);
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
export function revealSecretField(api: KitApi, name: string, field?: string, env?: string): Promise<{ value: string }> {
  return api.post<{ value: string }>(withEnv(secretPath(name, 'reveal'), env), field ? { field } : {});
}

/** `GET /{name}/-/versions`: the history, newest first, paged. */
export function listSecretVersions(api: KitApi, name: string, params: { page?: number; size?: number; env?: string } = {}): Promise<Paged<SecretVersion>> {
  return api.get<Paged<SecretVersion>>(`${secretPath(name, 'versions')}${query(params)}`);
}

/** `POST /{name}/-/versions/{v}/reveal`. */
export function revealSecretVersion(api: KitApi, name: string, version: number, field?: string, env?: string): Promise<{ value: string }> {
  return api.post<{ value: string }>(withEnv(secretPath(name, 'versions', version, 'reveal'), env), field ? { field } : {});
}

/** `POST /{name}/-/versions/{v}/restore`: makes a new version with that value. */
export function restoreSecretVersion(api: KitApi, name: string, version: number, env?: string): Promise<SecretSummary> {
  return api.post<SecretSummary>(withEnv(secretPath(name, 'versions', version, 'restore'), env), {});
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
export function rotateSecret(api: KitApi, name: string, body: { generate?: GenerateOptions; field?: string; value?: string; comment?: string }, env?: string): Promise<SecretSummary> {
  return api.post<SecretSummary>(withEnv(secretPath(name, 'rotate'), env), body);
}

/** `POST /secrets/migrate` (`secrets:admin`): moves the plain-text secret settings into the vault. */
export function migrateSecrets(api: KitApi): Promise<{ moved: number; failed: number }> {
  return api.post<{ moved: number; failed: number }>(`${SECRETS_API}/migrate`);
}

/** `POST /secrets/rekey` (`secrets:admin`): wraps the secrets under a previous key with the current one. */
export function rekeySecrets(api: KitApi): Promise<{ rewrapped: number; unreadable: number }> {
  return api.post<{ rewrapped: number; unreadable: number }>(`${SECRETS_API}/rekey`);
}

// ---- The vault, part two: access rules, activity, folders, environments, import, export (spec 1b.4 to 1b.7) ----

export type AccessSubjectKind = 'user' | 'group' | 'plugin' | 'flow' | 'token';
export const ACCESS_SUBJECT_KINDS: readonly AccessSubjectKind[] = ['user', 'group', 'plugin', 'flow', 'token'];
export type AccessAction = 'use' | 'read' | 'reveal' | 'write' | 'admin';
export const ACCESS_ACTIONS: readonly AccessAction[] = ['use', 'read', 'reveal', 'write', 'admin'];

/** A rule as stored on a folder: who, and what they may do. */
export interface AccessRule {
  subject: { kind: AccessSubjectKind; id: string };
  actions: AccessAction[];
}
/** A rule that applies to a secret or folder, with where it comes from (a folder above, or the secret itself). */
export interface EffectiveRule extends AccessRule {
  origin: { kind: 'folder' | 'secret'; path: string };
}

/** `GET /{name}/-/access`: the effective rules. (An array is accepted too.) */
export async function getSecretAccess(api: KitApi, name: string): Promise<EffectiveRule[]> {
  const answer = await api.get<EffectiveRule[] | { rules?: EffectiveRule[]; items?: EffectiveRule[] }>(secretPath(name, 'access'));
  return Array.isArray(answer) ? answer : (answer?.rules ?? answer?.items ?? []);
}

export type ActivityKind = 'audit' | 'usage';
export type SecretActivityItem =
  | { kind: 'usage'; at: string; consumer: string; firstUsedAt?: string; lastUsedAt?: string; count: number }
  | { kind: 'audit'; at: string; event: string; actor?: string; details?: Record<string, unknown> };

/** `GET /{name}/-/activity?kind=&page=&size=`: the audit entries of the secret merged with its usage per consumer, newest first. Never a value. */
export function getSecretActivity(api: KitApi, name: string, params: { kind?: ActivityKind; page?: number; size?: number; env?: string } = {}): Promise<Paged<SecretActivityItem>> {
  return api.get<Paged<SecretActivityItem>>(`${secretPath(name, 'activity')}${query(params)}`);
}

/** A folder's record: `GET /folders/{path}` (the root is `/folders/-/root`). `inherited` are the rules of the folders above. */
export interface SecretFolderRecord {
  path: string;
  description?: string;
  rules: AccessRule[];
  /** False: the chain of rules from above stops at this folder. */
  inherit: boolean;
  inherited?: EffectiveRule[];
}

function folderPath(path: string, ...action: string[]): string {
  const base = path === '' ? `${SECRETS_API}/folders/-/root` : `${SECRETS_API}/folders/${path.split('/').map(enc).join('/')}`;
  return action.length ? `${base}/-/${action.map(enc).join('/')}` : base;
}

export function getSecretFolder(api: KitApi, path: string): Promise<SecretFolderRecord> {
  return api.get<SecretFolderRecord>(folderPath(path));
}
/** `POST /folders` `{ path, description? }`. */
export function createSecretFolder(api: KitApi, body: { path: string; description?: string }): Promise<unknown> {
  return api.post(`${SECRETS_API}/folders`, body);
}
/** `PUT /folders/{path}` `{ description?, rules, inherit }` (`secrets:admin`). */
export function saveSecretFolder(api: KitApi, path: string, body: { description?: string; rules: AccessRule[]; inherit: boolean }): Promise<SecretFolderRecord> {
  return api.put<SecretFolderRecord>(folderPath(path), body);
}
/** `POST /folders/{path}/-/rename` `{ to }`: the secrets below and the references to them move in one operation. */
export function renameSecretFolder(api: KitApi, path: string, to: string): Promise<unknown> {
  return api.post(folderPath(path, 'rename'), { to });
}
/** `DELETE /folders/{path}`: 409 `not_empty` unless the folder is empty (the server decides). */
export function deleteSecretFolder(api: KitApi, path: string): Promise<unknown> {
  return api.del(folderPath(path));
}

/** `GET /environments`: the environment of the server and the known ones. */
export interface SecretEnvironments {
  current?: string;
  known: string[];
}
export async function getSecretEnvironments(api: KitApi): Promise<SecretEnvironments> {
  const answer = await api.get<SecretEnvironments | string[]>(`${SECRETS_API}/environments`);
  return Array.isArray(answer) ? { known: answer } : { current: answer?.current, known: answer?.known ?? [] };
}

/** One row of an import or restore preview: never a value. */
export interface TransferRow {
  name: string;
  action: 'create' | 'update' | 'same' | 'invalid';
  reason?: string;
  type: SecretType;
  fields: string[];
}
export interface ImportRequest {
  format: 'env' | 'json';
  content: string;
  folder?: string;
  env?: string;
}
export interface TransferResult {
  created?: number;
  updated?: number;
}

async function rows(answer: Promise<TransferRow[] | { items: TransferRow[] }>): Promise<TransferRow[]> {
  const found = await answer;
  return Array.isArray(found) ? found : (found?.items ?? []);
}
/** `POST /import/preview`: what each entry would do. */
export function previewImport(api: KitApi, body: ImportRequest): Promise<TransferRow[]> {
  return rows(api.post(`${SECRETS_API}/import/preview`, body));
}
/** `POST /import`: the same body with the `names` chosen and a `comment`. */
export function runImport(api: KitApi, body: ImportRequest & { names: string[]; comment?: string }): Promise<TransferResult> {
  return api.post<TransferResult>(`${SECRETS_API}/import`, body);
}
/** `POST /export` (`secrets:admin`, a passphrase of 12 characters): the encrypted file, `{ format, kdf, iv, data }`. */
export function exportSecrets(api: KitApi, body: { paths?: string[]; passphrase: string; history: boolean }): Promise<unknown> {
  return api.post(`${SECRETS_API}/export`, body);
}
/** `POST /restore/preview`: the file's text and its passphrase. */
export function previewRestore(api: KitApi, body: { content: string; passphrase: string }): Promise<TransferRow[]> {
  return rows(api.post(`${SECRETS_API}/restore/preview`, body));
}
/** `POST /restore`: writes the chosen entries under this server's key. */
export function runRestore(api: KitApi, body: { content: string; passphrase: string; names: string[] }): Promise<TransferResult> {
  return api.post<TransferResult>(`${SECRETS_API}/restore`, body);
}
