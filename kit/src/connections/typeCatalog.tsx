import type { ReactNode } from 'react';
import type { ConnectionField, ConnectionType } from './types';

export type TypeGroup = 'databases' | 'documents' | 'cache' | 'other';
export const GROUP_ORDER: TypeGroup[] = ['databases', 'documents', 'cache', 'other'];

const BY_ID: Record<string, TypeGroup> = {
  postgres: 'databases', mysql: 'databases', sqlserver: 'databases', sqlite: 'databases',
  mongodb: 'documents', elasticsearch: 'documents',
  redis: 'cache', rabbitmq: 'cache',
};
const BY_KIND: Record<string, TypeGroup> = { sql: 'databases', mongodb: 'documents', elasticsearch: 'documents', search: 'documents', redis: 'cache', cache: 'cache', messaging: 'cache', queue: 'cache' };
/** Where the known types sit inside their group. */
const KNOWN_ORDER = ['postgres', 'mysql', 'sqlserver', 'sqlite', 'mongodb', 'elasticsearch', 'redis', 'rabbitmq'];

/** The ids a server may give one product: the Node server says `mssql` for SQL Server. */
const ALIASES: Record<string, string> = { mssql: 'sqlserver' };
const canonicalId = (id: string): string => ALIASES[id] ?? id;

export const groupOf = (type: ConnectionType): TypeGroup => BY_ID[canonicalId(type.id)] ?? BY_KIND[type.kind] ?? 'other';

/** The types by group in the dialog's order (known types first, in a fixed order; the rest as the server listed them). */
export function groupTypes(types: readonly ConnectionType[]): { group: TypeGroup; types: ConnectionType[] }[] {
  const rank = (type: ConnectionType, index: number) => (KNOWN_ORDER.includes(canonicalId(type.id)) ? KNOWN_ORDER.indexOf(canonicalId(type.id)) : 100 + index);
  return GROUP_ORDER
    .map(group => ({
      group,
      types: types.map((type, index) => ({ type, index })).filter(({ type }) => groupOf(type) === group).sort((a, b) => rank(a.type, a.index) - rank(b.type, b.index)).map(({ type }) => type),
    }))
    .filter(entry => entry.types.length > 0);
}

/** The message key of a known type's one-line description (a type the server describes uses its own text). */
export const DESCRIPTION_KEYS = {
  // (`mssql` is looked up through its canonical id, see `descriptionKey`)
  postgres: 'connections.descPostgres', mysql: 'connections.descMysql', sqlserver: 'connections.descSqlserver', sqlite: 'connections.descSqlite',
  mongodb: 'connections.descMongodb', elasticsearch: 'connections.descElasticsearch', redis: 'connections.descRedis', rabbitmq: 'connections.descRabbitmq',
} as const;

const KIND_NAMES: Record<string, string> = { sql: 'SQL', redis: 'Redis', mongodb: 'MongoDB', elasticsearch: 'Elasticsearch', rabbitmq: 'RabbitMQ', messaging: 'Messaging' };
/** The name of a kind for people: "SQL", "Redis" (product names are the same in every language). */
export const kindName = (kind: string): string => KIND_NAMES[kind] ?? kind;

const ICON_PROPS = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

/** Plain, generic glyphs (no brand marks): a drum for databases, a page for files and documents, a lens, a bolt, an envelope, a plug. */
export function TypeIcon({ type }: { type: ConnectionType }): ReactNode {
  switch (type.id) {
    case 'sqlite': // a file
      return <svg {...ICON_PROPS}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M10 13h5M10 17h5" /></svg>;
    case 'mongodb': // a document
      return <svg {...ICON_PROPS}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" /></svg>;
    case 'elasticsearch': // a lens
      return <svg {...ICON_PROPS}><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>;
    case 'redis': // a bolt
      return <svg {...ICON_PROPS}><path d="M13 3 5 13h6l-1 8 8-10h-6z" /></svg>;
    case 'rabbitmq': // an envelope
      return <svg {...ICON_PROPS}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>;
    default:
      if (groupOf(type) === 'databases') // a drum
        return <svg {...ICON_PROPS}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></svg>;
      return <svg {...ICON_PROPS}><path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0z" /><path d="M12 18v3" /></svg>;
  }
}

/** Keys of the fields that sit under "Advanced" even when the server does not mark them. */
const ADVANCED_KEYS = new Set(['ssl', 'sslmode', 'tls', 'encrypt', 'trustservercertificate', 'trustcertificate', 'usessl', 'secure']);
export const isAdvancedField = (field: ConnectionField): boolean => field.advanced === true || field.group === 'advanced' || ADVANCED_KEYS.has(field.key.toLowerCase());

/** Whether a field's current value is not what the type defaults to (the Advanced group opens by itself for it). */
export function differsFromDefault(field: ConnectionField, value: unknown): boolean {
  if (field.type === 'secret') return value !== undefined && value !== null;
  if (field.type === 'boolean') return (value === true) !== (field.default === true);
  const current = value == null ? '' : String(value).trim();
  const expected = field.default == null ? '' : String(field.default);
  return current !== expected;
}

/** A name for a new connection from its type and what it points at: `postgres-orders`, `redis-cache.local`. Valid for the server. */
export function suggestName(type: ConnectionType, pointsAt: { database?: string; file?: string; host?: string }): string {
  const file = pointsAt.file?.trim().split(/[\\/]/).pop()?.replace(/\.[^.]*$/, '');
  const base = [pointsAt.database, file, pointsAt.host].map(v => v?.trim()).find(v => v) ?? '';
  if (!base) return '';
  const slug = `${type.id}-${base}`.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 64).replace(/[-.]+$/, '');
  return slug;
}

/** The message key of a known type's description, for the id the server uses. */
export const descriptionKey = (id: string): (typeof DESCRIPTION_KEYS)[keyof typeof DESCRIPTION_KEYS] | undefined => DESCRIPTION_KEYS[canonicalId(id) as keyof typeof DESCRIPTION_KEYS];
