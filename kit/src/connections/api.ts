import { pick } from '../requestKeys';
import type { ExtensionApi } from '../extension/defineExtension';
import type {
  Connection, ConnectionChoice, ConnectionSettings, ConnectionTestResult, ConnectionType, Paged,
} from './types';

/** What the clients need of an API: the Console's `useApi()` or the app's own. */
export type KitApi = Pick<ExtensionApi, 'get' | 'post' | 'put' | 'del'>;

export const CONNECTIONS_API = '/api/v1/qcli/connections';

const enc = encodeURIComponent;

function query(params: Record<string, string | number | boolean | undefined | readonly string[]>): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    out.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = out.toString();
  return text ? `?${text}` : '';
}

/** `GET /types`: the descriptors the dialog builds its fields from. */
export async function listConnectionTypes(api: KitApi): Promise<ConnectionType[]> {
  const answer = await api.get<ConnectionType[] | { items: ConnectionType[] }>(`${CONNECTIONS_API}/types`);
  const list = Array.isArray(answer) ? answer : (answer?.items ?? []);
  return list.map(type => ({ ...type, title: type.title ?? type.label ?? type.id }));
}

// One request for the types per API object, shared by every select and dialog on a page
const typeCache = new WeakMap<object, Promise<ConnectionType[]>>();

/** {@link listConnectionTypes}, asked once per API (a failure is not kept). */
export function loadConnectionTypes(api: KitApi): Promise<ConnectionType[]> {
  let found = typeCache.get(api);
  if (!found) {
    found = listConnectionTypes(api);
    typeCache.set(api, found);
    found.catch(() => typeCache.delete(api));
  }
  return found;
}

/** `GET /choices?kind=&types=`: the connections a picker offers, with the default marked. */
export async function listConnectionChoices(api: KitApi, filter: { kind?: string; types?: readonly string[] } = {}): Promise<ConnectionChoice[]> {
  const answer = await api.get<ConnectionChoice[] | { items: ConnectionChoice[] }>(
    `${CONNECTIONS_API}/choices${query({ kind: filter.kind, types: filter.types?.length ? filter.types : undefined })}`,
  );
  return Array.isArray(answer) ? answer : (answer?.items ?? []);
}

/** `GET /`: paged list of the records. */
export function listConnections(api: KitApi, params: { page?: number; size?: number; q?: string; kind?: string; type?: string } = {}): Promise<Paged<Connection>> {
  return api.get<Paged<Connection>>(`${CONNECTIONS_API}${query(params)}`);
}

/** `GET /{name}`: the record with its users listed. */
export function getConnection(api: KitApi, name: string): Promise<Connection> {
  return api.get<Connection>(`${CONNECTIONS_API}/${enc(name)}`);
}

export interface NewConnection {
  name: string;
  type: string;
  description?: string;
  settings: ConnectionSettings;
  default?: boolean;
}

/** `POST /`. */
export function createConnection(api: KitApi, body: NewConnection): Promise<Connection> {
  return api.post<Connection>(CONNECTIONS_API, pick(body, ['name', 'type', 'description', 'settings', 'default']));
}

/** What follows a change that needs a restart: the consumers that read the connection at start. */
export interface RestartNeeded {
  kind: string;
  provider?: string;
  section?: string;
  key?: string;
  plugin?: string;
  source?: string;
}

export interface ConnectionChange {
  description?: string;
  /** A secret key left out stays as it is, `null` clears it, `{ secretRef }` points it at a shared secret. */
  settings: ConnectionSettings;
  expectedVersion: number | string;
}

/** `PUT /{name}`. */
export function updateConnection(api: KitApi, name: string, body: ConnectionChange): Promise<Connection & { restartNeeded?: RestartNeeded[] }> {
  return api.put<Connection & { restartNeeded?: RestartNeeded[] }>(`${CONNECTIONS_API}/${enc(name)}`, pick(body, ['description', 'settings', 'expectedVersion']));
}

/** `DELETE /{name}` (409 `in_use` unless `force`). */
export function deleteConnection(api: KitApi, name: string, force = false): Promise<unknown> {
  return api.del(`${CONNECTIONS_API}/${enc(name)}${force ? '?force=true' : ''}`);
}

/** `PUT /{name}/default`. */
export function setDefaultConnection(api: KitApi, name: string): Promise<unknown> {
  return api.put(`${CONNECTIONS_API}/${enc(name)}/default`);
}

/**
 * `POST /{name}/test` for a stored connection, `POST /test` for an unsaved body (`{ type, settings, name? }`; with
 * `name` the secret keys left out come from the stored record).
 */
export function testConnection(api: KitApi, target: { name: string } | { type: string; settings: ConnectionSettings; name?: string }): Promise<ConnectionTestResult> {
  if ('type' in target) return api.post<ConnectionTestResult>(`${CONNECTIONS_API}/test`, pick(target, ['type', 'settings', 'name']));
  return api.post<ConnectionTestResult>(`${CONNECTIONS_API}/${enc(target.name)}/test`);
}
