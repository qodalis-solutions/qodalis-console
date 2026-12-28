import { vi } from 'vitest';
import { createApi, type ExtensionApi } from '../extension/defineExtension';
import { json } from '../testing';
import type { Connection, ConnectionType } from './types';

export interface Call { method: string; path: string; body?: unknown }

/** An API over a fake server: `routes` maps "METHOD /path" (query string ignored) to a body or a function of the request. */
export function fakeApi(routes: Record<string, unknown | ((call: Call) => unknown)>): { api: ExtensionApi; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const call: Call = { method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    calls.push(call);
    const key = `${method} ${path.split('?')[0]}`;
    if (!(key in routes)) return json({ error: `no route ${key}` }, 404);
    const answer = routes[key];
    const value = typeof answer === 'function' ? (answer as (c: Call) => unknown)(call) : answer;
    return value instanceof Response ? value : json(value);
  });
  return { api: createApi(fetcher as never), calls };
}

export const POSTGRES: ConnectionType = {
  id: 'postgres', title: 'PostgreSQL', kind: 'sql', testable: true,
  fields: [
    { key: 'host', label: 'Host', type: 'string', validation: { required: true } },
    { key: 'port', label: 'Port', type: 'number', default: 5432, validation: { min: 1, max: 65535 } },
    { key: 'database', label: 'Database', type: 'string', validation: { required: true } },
    { key: 'username', label: 'User name', type: 'string' },
    { key: 'password', label: 'Password', type: 'secret' },
    { key: 'ssl', label: 'SSL', type: 'enum', default: 'off', validation: { options: ['off', 'require', 'verify-full'] } },
    { key: 'connectionString', label: 'Connection string', type: 'secret' },
  ],
};
export const SQLITE: ConnectionType = {
  id: 'sqlite', title: 'SQLite', kind: 'sql',
  fields: [{ key: 'file', label: 'File', type: 'string', validation: { required: true } }],
};
export const REDIS: ConnectionType = {
  id: 'redis', title: 'Redis', kind: 'redis',
  fields: [{ key: 'host', label: 'Host', type: 'string', validation: { required: true } }, { key: 'tls', label: 'Use TLS', type: 'boolean', default: false }],
};

export function connection(patch: Partial<Connection> = {}): Connection {
  return {
    name: 'main', type: 'postgres', kind: 'sql', description: 'Main database',
    settings: { host: 'db.local', port: 5432, database: 'app', username: 'app', ssl: 'off' },
    secrets: { password: { isSet: true }, connectionString: { isSet: false } },
    isDefault: false, origin: 'stored', version: 3, ...patch,
  };
}
