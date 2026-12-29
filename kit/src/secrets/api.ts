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
  /** A base secret: the environments that have a value of their own. */
  environments?: string[];
  /** An answer for `?env=`: the environment whose own value this is (the base value has none). */
  environment?: string;
  /** An answer for `?env=&resolved=true`: the environment has no value of its own, this is the base value it uses. */
  fallback?: boolean;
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
  /** The server's own environment (`null`: it has none) and the environments it knows. */
  environment?: string | null;
  environments?: string[];
}

/** `GET /folders`: a folder that exists or is implied by a secret's path. */
export interface SecretFolder {
  path: string;
  description?: string;
  /** The secrets below it, in its subfolders too. */
  count: number;
  /** The folder has a record of its own (description, rules); without it the folder is only a path that secrets share. */
  explicit?: boolean;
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
  /** With `env`: what the environment resolves to, every secret (an own value is marked `environment`, the base's `fallback`). */
  resolved?: boolean;
}

export function listSecrets(api: KitApi, params: ListSecretsParams = {}): Promise<Paged<SecretSummary>> {
  return api.get<Paged<SecretSummary>>(`${SECRETS_API}${query(params)}`);
}

/** `GET /secrets/status`. */
export function getSecretsStatus(api: KitApi): Promise<SecretsStatus> {
  return api.get<SecretsStatus>(`${SECRETS_API}/status`);
}

/** `GET /secrets/{name}`: the metadata and who uses it (`usedBy` is a list here). */
export function getSecret(api: KitApi, name: string, env?: string, resolved = false): Promise<Omit<SecretSummary, 'usedBy'> & { usedBy?: SecretUsage[] }> {
  return api.get(withEnv(secretPath(name), env) + (env && resolved ? '&resolved=true' : ''));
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
export function deleteSecret(api: KitApi, name: string, force = false, env?: string): Promise<unknown> {
  return api.del(withEnv(`${secretPath(name)}${force ? '?force=true' : ''}`, env));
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
export function deleteSecretVersion(api: KitApi, name: string, version: number, env?: string): Promise<unknown> {
  return api.del(withEnv(secretPath(name, 'versions', version), env));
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

/** Who a rule is about; `label` is read-only (the name of the user, the group, ...), never sent back. */
export interface AccessSubject { kind: AccessSubjectKind; id: string; label?: string }
/** A rule as stored on a folder or a secret: who, and what they may do. */
export interface AccessRule {
  subject: AccessSubject;
  actions: AccessAction[];
}
/** A rule that applies to a secret, with where it is set: on the secret itself, on a folder above or on the root (path `''`). */
export interface EffectiveRule extends AccessRule {
  origin: { kind: 'folder' | 'secret'; path: string };
}

/** `GET /{name}/-/access`: the rules that apply, whether the secret takes the rules above, and the chain they come from (the secret first). */
export interface SecretAccess {
  inherit: boolean;
  rules: EffectiveRule[];
  effective: string[];
  /** Where the chain of rules is cut (a folder that does not inherit). */
  cutAt?: string;
}
export async function getSecretAccess(api: KitApi, name: string): Promise<SecretAccess> {
  const answer = await api.get<Partial<SecretAccess> | null>(secretPath(name, 'access'));
  return { inherit: answer?.inherit !== false, rules: answer?.rules ?? [], effective: answer?.effective ?? [], ...(answer?.cutAt ? { cutAt: answer.cutAt } : {}) };
}

/** `PUT /{name}/-/rules` (`secrets:admin` or the admin right): the secret's own rules and whether the rules above count. Takes no environment. */
export function setSecretRules(api: KitApi, name: string, body: { rules: AccessRule[]; inherit: boolean }): Promise<Partial<SecretSummary> & { access?: SecretAccess }> {
  return api.put(secretPath(name, 'rules'), body);
}

export type AccessReason = 'admin' | 'no_person_rules' | 'denied' | 'rule' | 'managed' | 'owner' | 'cut' | 'baseline';
export interface AccessDecision {
  name: string;
  action: AccessAction;
  allowed: boolean;
  /** Why; a code a newer server adds is shown as it is. */
  reason: AccessReason | (string & {});
  effective: string[];
  subject: AccessSubject;
}
/** `GET /-/access/check?name=&subject=kind:id&action=`: may the subject do the action with the secret (a name that does not exist yet is judged by its path). */
export function checkSecretAccess(api: KitApi, params: { name: string; subject: { kind: AccessSubjectKind; id: string }; action: AccessAction }): Promise<AccessDecision> {
  return api.get<AccessDecision>(`${SECRETS_API}/-/access/check${query({ name: params.name, subject: `${params.subject.kind}:${params.subject.id}`, action: params.action })}`);
}

export type ActivityKind = 'audit' | 'usage';
export type SecretActivityItem =
  | { kind: 'usage'; at: string; consumer: string; firstUsedAt?: string; lastUsedAt?: string; count: number }
  /** `event` is the audit event (`secrets.rotate`), `details` the line the server wrote: the name, a version, a reason. Never a value. */
  | { kind: 'audit'; at: string; event: string; actor?: string; details?: string };

/** `GET /{name}/-/activity?kind=&page=&size=`: the audit entries of the secret merged with its usage per consumer, newest first. Never a value. */
export function getSecretActivity(api: KitApi, name: string, params: { kind?: ActivityKind; page?: number; size?: number; env?: string } = {}): Promise<Paged<SecretActivityItem>> {
  return api.get<Paged<SecretActivityItem>>(`${secretPath(name, 'activity')}${query(params)}`);
}

/** A folder's record: `GET /folders/{path}`. `count` is its secrets, `explicit` that it has a record of its own. */
export interface SecretFolderRecord {
  path: string;
  description?: string;
  rules: AccessRule[];
  /** False: the chain of rules from above stops at this folder. */
  inherit: boolean;
  /** The rules that come from above (the folders up to the root), nearest first, each with its origin. */
  inherited?: EffectiveRule[];
  count: number;
  explicit?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/** The root folder's record (the rules that apply to everything) is at `/folders/-/root`. */
export const ROOT_FOLDER = '';
const ROOT_SEGMENT = '-/root';

/** A folder's route: `/folders/<path>` (the root, `''`, is `/folders/-/root`); an action goes after `/-/` (`rename`). */
function folderPath(path: string, ...action: string[]): string {
  const base = `${SECRETS_API}/folders/${path === ROOT_FOLDER ? ROOT_SEGMENT : path.split('/').map(enc).join('/')}`;
  return action.length ? `${base}/${ACTION_SEGMENT}/${action.map(enc).join('/')}` : base;
}

export function getSecretFolder(api: KitApi, path: string): Promise<SecretFolderRecord> {
  return api.get<SecretFolderRecord>(folderPath(path));
}
/** `POST /folders` `{ path, description? }`: creates a folder (201). */
export function createSecretFolder(api: KitApi, path: string, description?: string): Promise<SecretFolderRecord> {
  return api.post<SecretFolderRecord>(`${SECRETS_API}/folders`, { path, ...(description ? { description } : {}) });
}
/** `PUT /folders/{path}` (the root: `''`): changes a folder; only what is sent changes. Rules need `secrets:admin` or the admin right on it. */
export function putSecretFolder(api: KitApi, path: string, body: { description?: string | null; rules?: AccessRule[]; inherit?: boolean }): Promise<SecretFolderRecord> {
  return api.put<SecretFolderRecord>(folderPath(path), body);
}
/** What a rename did: the secrets moved, the references rewritten, and what still mentions an old name (to change by hand). */
export interface SecretFolderRename {
  renamed: number;
  from: string;
  to: string;
  references: { updated: number; settings?: number; connections?: number };
  unrewritten: { kind: string; name: string; id?: string }[];
}
/** `POST /folders/{path}/-/rename` `{ to }` (`secrets:admin`): the secrets below and the references to them move in one operation. */
export function renameSecretFolder(api: KitApi, path: string, to: string): Promise<SecretFolderRename> {
  return api.post<SecretFolderRename>(folderPath(path, 'rename'), { to });
}
/** `DELETE /folders/{path}`: only a folder with a record, and only an empty one (409 `not_empty`). */
export function deleteSecretFolder(api: KitApi, path: string): Promise<unknown> {
  return api.del(folderPath(path));
}

/** The environment of the server and the ones it knows. */
export interface SecretEnvironments {
  /** The server's own environment; left out when it has none (the answer says `null`). */
  current?: string;
  known: string[];
}
/**
 * `GET /environments`: the environment of the server and the known ones; `null` when the server lacks the route (it reads `environments` as
 * the name of a secret and answers 404), which is then the overview's business: {@link environmentsOfOverview}.
 */
export async function getSecretEnvironments(api: KitApi): Promise<SecretEnvironments | null> {
  try {
    const answer = await api.get<SecretEnvironments | null>(`${SECRETS_API}/environments`);
    return answer && Array.isArray(answer.known) ? { ...(answer.current ? { current: answer.current } : {}), known: answer.known } : null;
  } catch {
    return null;
  }
}
/** The same facts in `GET /overview` (`environment`, `environments`), for a server without `GET /environments`. */
export function environmentsOfOverview(overview: Pick<SecretsOverview, 'environment' | 'environments'> | null | undefined): SecretEnvironments {
  return { ...(overview?.environment ? { current: overview.environment } : {}), known: overview?.environments ?? [] };
}

/** One row of an import or restore preview: never a value. A secret with values for several environments has a row for each. */
export interface TransferRow {
  name: string;
  environment?: string;
  action: 'create' | 'update' | 'same' | 'invalid';
  reason?: string;
  type: SecretType;
  fields: string[];
}
export interface TransferCounts {
  create: number;
  update: number;
  same: number;
  invalid: number;
}
export interface ImportRequest {
  format: 'env' | 'json';
  content: string;
  folder?: string;
  env?: string;
  /** `keyvalue`: the whole file becomes one secret, named `name`; default `text`: one secret per entry. */
  type?: 'text' | 'keyvalue';
  name?: string;
  /** Names as written in the file, not turned into lower case paths. */
  keepNames?: boolean;
}
export interface TransferPreview {
  /** The rows (the server's `items`). */
  items: TransferRow[];
  counts: TransferCounts;
}
export interface TransferResult {
  created: number;
  updated: number;
  same: number;
  total: number;
  items: { name: string; environment?: string; action: string }[];
  /** A restore brings back the current value only: `false`. */
  historyRestored?: boolean;
}

const emptyCounts = (): TransferCounts => ({ create: 0, update: 0, same: 0, invalid: 0 });
function previewOf(answer: Partial<TransferPreview> | null): TransferPreview {
  const items = answer?.items ?? [];
  const counts = emptyCounts();
  for (const row of items) counts[row.action] += 1;
  return { items, counts: answer?.counts ?? counts };
}

/** `POST /import/preview` (`secrets:write`): what each entry would do. Nothing is written; the file is read, judged and dropped. */
export async function previewImport(api: KitApi, body: ImportRequest): Promise<TransferPreview> {
  return previewOf(await api.post<Partial<TransferPreview>>(`${SECRETS_API}/import/preview`, body));
}
/** `POST /import`: the same body with the `names` chosen and a `comment`. */
export function runImport(api: KitApi, body: ImportRequest & { names: string[]; comment?: string }): Promise<TransferResult> {
  return api.post<TransferResult>(`${SECRETS_API}/import`, body);
}
/**
 * `POST /export` (`secrets:admin`, a passphrase of 12 characters, 3 an hour): the answer is the encrypted FILE itself (`application/vnd.qcli.secrets`),
 * not a JSON document. A `KitApi` hands over what it parsed; a host that wants the file's own name reads `Content-Disposition` itself.
 */
export function exportSecrets(api: KitApi, body: { paths?: string[]; passphrase: string; history?: boolean }): Promise<unknown> {
  return api.post(`${SECRETS_API}/export`, body);
}
export interface RestorePreview extends TransferPreview {
  /** The rows that would replace what exists. */
  overwrites: number;
  total: number;
  exportedAt?: string;
  /** A restore brings back the current value only: the server says `false` (or leaves it out). */
  historyRestored?: boolean;
}
/** `POST /restore/preview` (`secrets:admin`): the file's text and its passphrase (400 `invalid_export_file` when either is wrong; 20 tries an hour). */
export async function previewRestore(api: KitApi, body: { file: string; passphrase: string }): Promise<RestorePreview> {
  const answer = await api.post<Partial<RestorePreview>>(`${SECRETS_API}/restore/preview`, body);
  const preview = previewOf(answer);
  return { ...preview, overwrites: answer?.overwrites ?? preview.counts.update, total: answer?.total ?? preview.items.length, ...(answer?.exportedAt ? { exportedAt: answer.exportedAt } : {}), ...(answer?.historyRestored !== undefined ? { historyRestored: answer.historyRestored } : {}) };
}
/** `POST /restore`: writes the chosen entries (by name) under this server's key. */
export function runRestore(api: KitApi, body: { file: string; passphrase: string; names: string[]; comment?: string }): Promise<TransferResult> {
  return api.post<TransferResult>(`${SECRETS_API}/restore`, body);
}
