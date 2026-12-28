import { describe, expect, it } from 'vitest';
import { parseConnectionString } from './connectionString';
import type { ConnectionType } from './types';

const f = (key: string, type: 'string' | 'number' | 'boolean' | 'secret' | 'enum' = 'string', extra: Partial<ConnectionType['fields'][number]> = {}) => ({ key, label: key, type, ...extra });
const type = (id: string, kind: string, ...keys: ReturnType<typeof f>[]): ConnectionType => ({ id, title: id, kind, fields: keys });
const SQL_FIELDS = [f('host'), f('port', 'number'), f('database'), f('username'), f('password', 'secret'), f('ssl', 'enum', { validation: { options: ['off', 'require'] } })];
const POSTGRES = type('postgres', 'sql', ...SQL_FIELDS);
const MYSQL = type('mysql', 'sql', ...SQL_FIELDS);
const SQLSERVER = type('sqlserver', 'sql', f('host'), f('port', 'number'), f('database'), f('username'), f('password', 'secret'), f('encrypt', 'boolean'), f('trustServerCertificate', 'boolean'));
const SQLITE = type('sqlite', 'sql', f('file'));
const MONGO = type('mongodb', 'mongodb', f('host'), f('port', 'number'), f('database'), f('username'), f('password', 'secret'), f('tls', 'boolean'));
const ELASTIC = type('elasticsearch', 'elasticsearch', f('host'), f('port', 'number'), f('username'), f('password', 'secret'), f('tls', 'boolean'));
const REDIS = type('redis', 'redis', f('host'), f('port', 'number'), f('database'), f('password', 'secret'), f('tls', 'boolean'));
const RABBIT = type('rabbitmq', 'messaging', f('host'), f('port', 'number'), f('vhost'), f('username'), f('password', 'secret'), f('tls', 'boolean'));

const values = (t: ConnectionType, text: string) => {
  const r = parseConnectionString(t, text);
  return r && { ...r.values, ...(r.password !== undefined ? { password: `secret:${r.password}` } : {}) };
};

describe('parseConnectionString: URLs', () => {
  it('reads host, port, database, user and password of a PostgreSQL URL', () => {
    expect(values(POSTGRES, 'postgres://app:s3cret@db.local:5433/orders')).toEqual({ host: 'db.local', port: 5433, database: 'orders', username: 'app', password: 'secret:s3cret' });
    expect(values(POSTGRES, 'postgresql://app@db.local/orders')).toEqual({ host: 'db.local', database: 'orders', username: 'app' });
  });

  it('turns ?sslmode=require (and ssl=true) into the ssl field', () => {
    expect(values(POSTGRES, 'postgres://u@h/d?sslmode=require')).toMatchObject({ ssl: 'require' });
    expect(values(MYSQL, 'mysql://u@h/d?ssl=true')).toMatchObject({ ssl: 'require' });
  });

  it('decodes percent-escapes in the user and the password', () => {
    const r = values(POSTGRES, 'postgres://my%40user:p%40ss%3Aw%2Ford%3F%23%3B@h:5432/d');
    expect(r).toMatchObject({ username: 'my@user', password: 'secret:p@ss:w/ord?#;' });
  });

  it('takes the last @ as the end of the user info, so a raw @ in a password works', () => {
    expect(values(POSTGRES, 'postgres://u:p@ss@db.local/d')).toMatchObject({ username: 'u', password: 'secret:p@ss', host: 'db.local', database: 'd' });
  });

  it('keeps a raw : ; # in the password (only the first : splits)', () => {
    expect(values(POSTGRES, 'postgres://u:a:b;c#d@h/d')).toMatchObject({ username: 'u', password: 'secret:a:b;c#d', host: 'h' });
  });

  it('reads an IPv6 host with and without a port', () => {
    expect(values(POSTGRES, 'postgres://u:p@[::1]:5433/d')).toMatchObject({ host: '::1', port: 5433 });
    expect(values(REDIS, 'redis://[2001:db8::1]/2')).toMatchObject({ host: '2001:db8::1', database: '2' });
    expect(values(REDIS, 'redis://[2001:db8::1]')).toEqual({ host: '2001:db8::1' });
  });

  it('does not make up values that are not in the string', () => {
    expect(values(POSTGRES, 'postgres://h')).toEqual({ host: 'h' });
  });

  it('rejects a port that is not a number in range', () => {
    expect(parseConnectionString(POSTGRES, 'postgres://h:99999/d')).toBeNull();
    expect(parseConnectionString(POSTGRES, 'postgres://h:abc/d')).toBeNull();
  });

  it('rejects a string of another scheme or without a host', () => {
    expect(parseConnectionString(POSTGRES, 'mysql://h/d')).toBeNull();
    expect(parseConnectionString(POSTGRES, 'postgres:///d')).toBeNull();
    expect(parseConnectionString(POSTGRES, 'not a connection string')).toBeNull();
    expect(parseConnectionString(POSTGRES, '   ')).toBeNull();
  });

  it('reads Redis: empty user, password only, database index, rediss means TLS', () => {
    expect(values(REDIS, 'redis://:p%40ss@cache:6380/3')).toEqual({ host: 'cache', port: 6380, database: '3', password: 'secret:p@ss' });
    expect(values(REDIS, 'rediss://cache')).toEqual({ host: 'cache', tls: true });
  });

  it('reads MongoDB, including +srv and a host list (the first host is kept)', () => {
    expect(values(MONGO, 'mongodb://u:p@h1:27017,h2:27018/app?tls=true&replicaSet=rs0')).toMatchObject({ host: 'h1', port: 27017, database: 'app', username: 'u', tls: true });
    expect(parseConnectionString(MONGO, 'mongodb://u:p@h1:27017,h2:27018/app')?.notes).toContain('hosts');
    expect(values(MONGO, 'mongodb+srv://u:p@cluster0.example.net/app')).toMatchObject({ host: 'cluster0.example.net', tls: true });
  });

  it('reads Elasticsearch: https means TLS and the default port is left out', () => {
    expect(values(ELASTIC, 'https://elastic:pw@es.local:9243')).toEqual({ host: 'es.local', port: 9243, username: 'elastic', tls: true, password: 'secret:pw' });
    expect(values(ELASTIC, 'http://es.local:9200')).toEqual({ host: 'es.local', port: 9200 });
  });

  it('reads RabbitMQ: the virtual host is the decoded path, amqps means TLS', () => {
    expect(values(RABBIT, 'amqp://guest:guest@mq:5672/%2F')).toMatchObject({ host: 'mq', vhost: '/', username: 'guest' });
    expect(values(RABBIT, 'amqps://u:p@mq/orders')).toMatchObject({ vhost: 'orders', tls: true });
  });

  it('only fills fields the type has', () => {
    const r = parseConnectionString(SQLITE_LIKE_WITHOUT_PORT, 'postgres://u:p@h:5432/d');
    expect(r?.values).toEqual({ host: 'h', database: 'd' });
    expect(r?.password).toBeUndefined();
  });

  it('lists what it filled, by field key, in a stable order, with the password last', () => {
    expect(parseConnectionString(POSTGRES, 'postgres://u:p@h:1/d')?.filled).toEqual(['host', 'port', 'database', 'username', 'password']);
  });
});
const SQLITE_LIKE_WITHOUT_PORT = type('postgres', 'sql', f('host'), f('database'));

describe('parseConnectionString: ADO.NET strings', () => {
  it('reads Server, Database, User Id, Password, Encrypt and TrustServerCertificate (case and spaces do not matter)', () => {
    expect(values(SQLSERVER, 'Server=tcp:sql.local,1434;Database=orders;User Id=sa;Password=s3cret;Encrypt=True;TrustServerCertificate=true;')).toEqual({
      host: 'sql.local', port: 1434, database: 'orders', username: 'sa', password: 'secret:s3cret', encrypt: true, trustServerCertificate: true,
    });
    expect(values(SQLSERVER, 'data source = sql.local ; initial catalog = o ; uid = u ; pwd = p')).toMatchObject({ host: 'sql.local', database: 'o', username: 'u', password: 'secret:p' });
  });

  it('reads a password in braces, with ; and } inside (a closing brace is doubled)', () => {
    expect(values(SQLSERVER, 'Server=h;Database=d;User Id=u;Password={a;b}}c};Encrypt=false')).toMatchObject({ password: 'secret:a;b}c', encrypt: false });
  });

  it('reads quoted values, with the quote doubled inside', () => {
    expect(values(SQLSERVER, `Server=h;Password='it''s;ok';User Id="a;b"`)).toMatchObject({ password: "secret:it's;ok", username: 'a;b' });
  });

  it('reads host\\instance and host:port, and an IPv6 host', () => {
    expect(values(SQLSERVER, 'Server=sql\\SQLEXPRESS;Database=d')).toMatchObject({ host: 'sql\\SQLEXPRESS' });
    expect(values(SQLSERVER, 'Server=[::1],1433;Database=d')).toMatchObject({ host: '::1', port: 1433 });
    expect(values(SQLSERVER, 'Server=tcp:db.example.com,1433')).toMatchObject({ host: 'db.example.com', port: 1433 });
  });

  it('keeps an = inside a value', () => {
    expect(values(SQLSERVER, 'Server=h;Password=a=b=c')).toMatchObject({ password: 'secret:a=b=c' });
  });

  it('rejects a string without a server', () => {
    expect(parseConnectionString(SQLSERVER, 'Database=d;User Id=u')).toBeNull();
    expect(parseConnectionString(SQLSERVER, 'just words')).toBeNull();
  });

  it('reads a MySQL ADO-style string too', () => {
    expect(values(MYSQL, 'Server=h;Port=3307;Database=d;Uid=u;Pwd=p;SslMode=Required')).toMatchObject({ host: 'h', port: 3307, database: 'd', username: 'u', password: 'secret:p', ssl: 'require' });
  });
});

describe('parseConnectionString: SQLite', () => {
  it('reads Data Source=, sqlite:// and file: forms and a plain path', () => {
    expect(values(SQLITE, 'Data Source=/var/data/app.db;Mode=ReadWrite')).toEqual({ file: '/var/data/app.db' });
    expect(values(SQLITE, 'sqlite:///var/data/app.db')).toEqual({ file: '/var/data/app.db' });
    expect(values(SQLITE, 'sqlite:relative/app.db')).toEqual({ file: 'relative/app.db' });
    expect(values(SQLITE, 'file:/tmp/x.db?mode=ro')).toEqual({ file: '/tmp/x.db' });
    expect(values(SQLITE, '/var/data/app.db')).toEqual({ file: '/var/data/app.db' });
  });
  it('rejects text that is not a path', () => {
    expect(parseConnectionString(SQLITE, 'postgres://h/d')).toBeNull();
    expect(parseConnectionString(SQLITE, '')).toBeNull();
  });
});

describe('parseConnectionString: never logs the value', () => {
  it('does not write to the console, with or without a result', () => {
    const calls: unknown[] = [];
    const original = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
    for (const k of Object.keys(original) as (keyof typeof original)[]) console[k] = (...a: unknown[]) => { calls.push(a); };
    try {
      parseConnectionString(POSTGRES, 'postgres://u:topsecret@h/d');
      parseConnectionString(POSTGRES, 'garbage topsecret');
    } finally {
      Object.assign(console, original);
    }
    expect(calls).toEqual([]);
  });
});
