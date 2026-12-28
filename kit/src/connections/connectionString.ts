import type { ConnectionField, ConnectionType } from './types';

/** What a pasted connection string gave: values by field key, the password apart (it goes in as a secret to set). */
export interface ParsedConnectionString {
  values: Record<string, string | number | boolean>;
  /** The password, when the string has one and the type has a password field. */
  password?: string;
  /** The keys of the fields it filled, in the order the form shows them (the password last). */
  filled: string[];
  /** Things it saw and did not use: `hosts` (a list of hosts: only the first was kept). */
  notes: string[];
}

type Role = 'host' | 'port' | 'vhost' | 'database' | 'username' | 'ssl' | 'trust' | 'file' | 'password';
const ORDER: Role[] = ['host', 'port', 'vhost', 'database', 'file', 'username', 'ssl', 'trust', 'password'];
const CANDIDATES: Record<Role, string[]> = {
  host: ['host', 'server', 'hostname'],
  port: ['port'],
  vhost: ['vhost', 'virtualhost'],
  database: ['database', 'db', 'dbname'],
  username: ['username', 'user', 'uid', 'login'],
  ssl: ['ssl', 'sslmode', 'tls', 'encrypt', 'usessl', 'secure'],
  trust: ['trustservercertificate', 'trustcertificate'],
  file: ['file', 'path', 'filename', 'datasource'],
  password: ['password', 'pwd'],
};

const SCHEMES: Record<string, string[]> = {
  postgres: ['postgres', 'postgresql'],
  mysql: ['mysql', 'mariadb'],
  sqlserver: ['sqlserver', 'mssql'],
  mongodb: ['mongodb', 'mongodb+srv'],
  redis: ['redis', 'rediss'],
  rabbitmq: ['amqp', 'amqps'],
  elasticsearch: ['http', 'https', 'elasticsearch'],
};
const SECURE_SCHEMES = new Set(['rediss', 'amqps', 'https', 'mongodb+srv']);
const OFF = new Set(['off', 'false', 'disable', 'disabled', 'none', 'no', 'optional']);

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

class Collector {
  readonly values: Record<string, string | number | boolean> = {};
  password?: string;
  private readonly keys = new Map<Role, ConnectionField>();
  private readonly roles: Role[] = [];
  readonly notes: string[] = [];

  constructor(type: ConnectionType) {
    for (const role of ORDER) {
      const wanted = CANDIDATES[role];
      const field = type.fields.find(candidate => wanted.includes(candidate.key.toLowerCase()) && (role === 'password' ? candidate.type === 'secret' : candidate.type !== 'secret'));
      if (field) this.keys.set(role, field);
    }
  }

  set(role: Role, raw: string | number | boolean | undefined): void {
    const field = this.keys.get(role);
    if (!field || raw === undefined || raw === '') return;
    if (role === 'password') {
      this.password = String(raw);
    } else if (role === 'ssl' || role === 'trust') {
      const value = this.flag(field, raw === true || (typeof raw === 'string' && !OFF.has(raw.toLowerCase())));
      if (value === undefined) return;
      this.values[field.key] = value;
    } else if (field.type === 'number' || role === 'port') {
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      this.values[field.key] = n;
    } else if (field.type === 'boolean') {
      this.values[field.key] = raw === true || raw === 'true';
    } else {
      this.values[field.key] = String(raw);
    }
    if (!this.roles.includes(role)) this.roles.push(role);
  }

  /** The value of a boolean, enum or text field for "on" or "off", or nothing when an off value would change nothing. */
  private flag(field: ConnectionField, on: boolean): string | boolean | undefined {
    if (field.type === 'boolean') return on;
    const options = (field.validation?.options ?? []).map(o => (typeof o === 'string' ? o : o.value));
    if (field.type === 'enum' && options.length) {
      const pick = on ? options.find(o => !OFF.has(o.toLowerCase())) : options.find(o => OFF.has(o.toLowerCase()));
      return options.includes('require') && on ? 'require' : pick;
    }
    return on ? 'require' : undefined;
  }

  has(role: Role): boolean {
    return this.keys.has(role);
  }

  get filled(): string[] {
    return ORDER.filter(role => this.roles.includes(role) && (role !== 'password' || this.password !== undefined)).map(role => this.keys.get(role)!.key);
  }

  finish(): ParsedConnectionString | null {
    if (this.password !== undefined && !this.roles.includes('password')) this.roles.push('password');
    const filled = this.filled;
    if (filled.length === 0) return null;
    return { values: this.values, ...(this.password !== undefined ? { password: this.password } : {}), filled, notes: this.notes };
  }
}

/** `host`, `host:port`, `[::1]` and `[::1]:5432` (a port that is not a number in range makes it unreadable: null). */
function splitHost(text: string): { host: string; port?: number } | null {
  let host = text.trim();
  let port: string | undefined;
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end === -1) return null;
    const rest = host.slice(end + 1);
    if (rest && !rest.startsWith(':')) return null;
    port = rest.slice(1) || undefined;
    host = host.slice(1, end);
  } else if (host.indexOf(':') !== -1 && host.indexOf(':') === host.lastIndexOf(':')) {
    [host, port] = host.split(':');
  }
  if (!host) return null;
  if (port === undefined) return { host };
  if (!/^\d+$/.test(port)) return null;
  const n = Number(port);
  return n >= 1 && n <= 65535 ? { host, port: n } : null;
}

function fromUrl(type: ConnectionType, text: string): ParsedConnectionString | null {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(.*)$/s.exec(text);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const allowed = SCHEMES[type.id];
  if (allowed && !allowed.includes(scheme)) return null;
  const rest = match[2];
  // The authority ends at the first / or ?; a / or ? inside a password has to be percent-escaped. The last @ ends the user info.
  const cut = rest.search(/[/?]/);
  const authority = cut === -1 ? rest : rest.slice(0, cut);
  const tail = cut === -1 ? '' : rest.slice(cut);
  const at = authority.lastIndexOf('@');
  const userInfo = at === -1 ? '' : authority.slice(0, at);
  const hosts = (at === -1 ? authority : authority.slice(at + 1)).split(',');
  const first = splitHost(hosts[0]);
  if (!first) return null;

  const out = new Collector(type);
  out.set('host', first.host);
  out.set('port', first.port);
  if (hosts.length > 1) out.notes.push('hosts');
  if (userInfo) {
    const colon = userInfo.indexOf(':');
    const user = decode(colon === -1 ? userInfo : userInfo.slice(0, colon));
    const password = colon === -1 ? '' : decode(userInfo.slice(colon + 1));
    out.set('username', user);
    out.set('password', password);
  }
  const hash = tail.indexOf('#');
  const noFragment = hash === -1 ? tail : tail.slice(0, hash);
  const q = noFragment.indexOf('?');
  const path = decode((q === -1 ? noFragment : noFragment.slice(0, q)).replace(/^\//, ''));
  const query = new URLSearchParams(q === -1 ? '' : noFragment.slice(q + 1));
  if (path) out.set(scheme.startsWith('amqp') ? 'vhost' : scheme.startsWith('http') ? 'host' : 'database', scheme.startsWith('http') ? undefined : path);
  let secure = SECURE_SCHEMES.has(scheme);
  for (const key of ['sslmode', 'ssl', 'tls', 'encrypt']) {
    const value = query.get(key);
    if (value !== null && !OFF.has(value.toLowerCase())) secure = true;
  }
  if (secure) out.set('ssl', true);
  return out.finish();
}

/** The `key=value;` pairs of an ADO.NET string: values may be quoted (`'a;b'`, `"a;b"`, doubled inside) or in braces (`{a;b}}c}`). */
function adoPairs(text: string): Map<string, string> | null {
  const pairs = new Map<string, string>();
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && (text[i] === ';' || /\s/.test(text[i]))) i++;
    if (i >= n) break;
    const eq = text.indexOf('=', i);
    if (eq === -1) return null;
    const key = text.slice(i, eq).trim().toLowerCase().replace(/\s+/g, ' ');
    i = eq + 1;
    while (i < n && /[ \t]/.test(text[i])) i++;
    let value = '';
    const open = text[i];
    if (open === '{') {
      i++;
      while (i < n) {
        if (text[i] === '}') {
          if (text[i + 1] === '}') { value += '}'; i += 2; continue; }
          i++;
          break;
        }
        value += text[i++];
      }
      while (i < n && text[i] !== ';') i++;
    } else if (open === "'" || open === '"') {
      i++;
      while (i < n) {
        if (text[i] === open) {
          if (text[i + 1] === open) { value += open; i += 2; continue; }
          i++;
          break;
        }
        value += text[i++];
      }
      while (i < n && text[i] !== ';') i++;
    } else {
      const end = text.indexOf(';', i);
      const stop = end === -1 ? n : end;
      value = text.slice(i, stop).trim();
      i = stop;
    }
    if (key) pairs.set(key, value);
  }
  return pairs;
}

const ADO_KEYS: Record<string, Role> = {
  server: 'host', 'data source': 'host', address: 'host', addr: 'host', 'network address': 'host', host: 'host',
  port: 'port',
  database: 'database', 'initial catalog': 'database',
  'user id': 'username', uid: 'username', user: 'username', username: 'username', 'user name': 'username',
  password: 'password', pwd: 'password',
  encrypt: 'ssl', sslmode: 'ssl', 'ssl mode': 'ssl', ssl: 'ssl',
  trustservercertificate: 'trust', 'trust server certificate': 'trust',
};

function fromAdo(type: ConnectionType, text: string): ParsedConnectionString | null {
  if (!text.includes('=')) return null;
  const pairs = adoPairs(text);
  if (!pairs) return null;
  const out = new Collector(type);
  let host: ReturnType<typeof splitHost> | undefined;
  for (const [key, raw] of pairs) {
    const role = ADO_KEYS[key];
    if (!role) continue;
    if (role === 'host') {
      let value = raw.replace(/^tcp:/i, '');
      let port: string | undefined;
      const comma = value.lastIndexOf(',');
      if (comma !== -1) { port = value.slice(comma + 1).trim(); value = value.slice(0, comma); }
      host = splitHost(value);
      if (!host) return null;
      if (port) {
        if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) return null;
        host = { host: host.host, port: Number(port) };
      }
      out.set('host', host.host);
      out.set('port', host.port);
    } else if (role === 'ssl' || role === 'trust') {
      const lower = raw.toLowerCase();
      const on = !OFF.has(lower) && lower !== '0';
      if (key === 'encrypt' || role === 'trust') out.set(role, on);
      else if (on || out.has('ssl')) out.set('ssl', on ? lower : false);
    } else {
      out.set(role, raw);
    }
  }
  if (!host) return null;
  return out.finish();
}

function fromFile(type: ConnectionType, text: string): ParsedConnectionString | null {
  const out = new Collector(type);
  let path: string | undefined;
  const lower = text.toLowerCase();
  if (lower.startsWith('data source=') || lower.startsWith('datasource=') || lower.startsWith('filename=')) {
    path = adoPairs(text)?.get(lower.startsWith('filename=') ? 'filename' : lower.startsWith('datasource=') ? 'datasource' : 'data source');
  } else if (lower.startsWith('sqlite://')) {
    path = text.slice('sqlite://'.length);
  } else if (lower.startsWith('sqlite:') || lower.startsWith('file:')) {
    path = text.slice(text.indexOf(':') + 1).replace(/^\/\/(?=\/)/, '');
  } else if (!text.includes('://') && !text.includes(';') && !text.includes('=')) {
    path = text;
  }
  if (path) path = path.replace(/\?.*$/, '');
  if (!path) return null;
  out.set('file', path);
  return out.finish();
}

/**
 * Reads a pasted connection string for `type`: a URL (`postgres://user:pass@host:5432/db?sslmode=require`, Redis, MongoDB,
 * Elasticsearch, RabbitMQ), an ADO.NET string (`Server=tcp:host,1433;Database=...;Password={...}`) or, for SQLite, a file
 * path. Only the fields the type has are filled; null when it cannot be read. It works on the text alone: nothing is logged
 * or sent anywhere.
 */
export function parseConnectionString(type: ConnectionType, input: string): ParsedConnectionString | null {
  const text = input.trim();
  if (!text) return null;
  if (type.id === 'sqlite') return fromFile(type, text);
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(text)) return fromUrl(type, text);
  if (type.kind === 'sql') return fromAdo(type, text);
  return null;
}
