/** Wire types of `/api/v1/qcli/connections` (spec 2.1, 2.2, 2.4). */

export type ConnectionFieldType = 'string' | 'number' | 'boolean' | 'enum' | 'secret';

export interface ConnectionFieldOption {
  value: string;
  label?: string;
}

/** A field of a connection type: the server's setting definition shape. */
export interface ConnectionField {
  key: string;
  label: string;
  description?: string;
  type: ConnectionFieldType;
  default?: string | number | boolean | null;
  placeholder?: string;
  /** Shown under "Advanced" in the dialog (SSL and the like are advanced without this, by their key). */
  advanced?: boolean;
  /** The group the field sits in (`advanced` is collapsed). */
  group?: string;
  /** Where the connection goes (host, port, url, TLS…): changing it on a saved connection asks for the secrets again. */
  endpoint?: boolean;
  /** Shown only while the field `key` has this value (a backend's form; the connection types do not use it). */
  visibleWhen?: { key: string; equals: string | number | boolean };
  /** A long text (a certificate) gets a text area. */
  editor?: 'textarea';
  validation?: {
    required?: boolean;
    min?: number;
    max?: number;
    pattern?: string;
    /** Choices of an `enum`; plain strings or `{ value, label }`. */
    options?: ReadonlyArray<string | ConnectionFieldOption>;
  };
}

/** A connection type as `GET /connections/types` describes it. */
export interface ConnectionType {
  /** The type's id (`postgres`, …). */
  id: string;
  /** Its name for people (the server's `title`; older answers called it `label`). */
  title: string;
  /** Older name of `title`. */
  label?: string;
  /** The SQL dialect of a `sql` type. */
  dialect?: string;
  description?: string;
  /** What consumers ask for (`sql`, `mongodb`, …). */
  kind: string;
  fields: ConnectionField[];
  /** A tester is registered (without one the server only checks that the host answers). */
  testable?: boolean;
}

export interface LastTest {
  ok: boolean;
  at?: string;
  message?: string;
}

/** A secret field of a record: only whether it is set, and the shared secret it points at. */
export interface ConnectionSecretState {
  isSet: boolean;
  secretRef?: string;
}

export type ConnectionOrigin = 'stored' | 'code' | 'plugin';

export interface Connection {
  name: string;
  type: string;
  kind: string;
  description?: string;
  settings: Record<string, unknown>;
  secrets: Record<string, ConnectionSecretState>;
  isDefault: boolean;
  origin: ConnectionOrigin;
  opaque?: boolean;
  version: number | string;
  createdAt?: string;
  updatedAt?: string;
  lastTest?: LastTest;
  /** The list answers the counts, `GET /{name}` the users one by one. */
  usedBy?: ConnectionUsedByCounts | ConnectionUsage[];
  /** The default of this kind is fixed by the host's code: it cannot be changed here. Set on the default record. */
  defaultInCode?: boolean;
}

/** `usedBy` of a list item. */
export interface ConnectionUsedByCounts {
  total: number;
  settings: number;
  sources: number;
}

/** One user of a connection, from `GET /{name}` and the 409 `in_use` answer. */
export interface ConnectionUsage {
  kind: 'setting' | 'source' | 'plugin';
  provider?: string;
  section?: string;
  key?: string;
  source?: string;
  plugin?: string;
  requiresRestart?: boolean;
}

/** An entry of `GET /connections/choices`, for pickers. */
export interface ConnectionChoice {
  name: string;
  type: string;
  kind: string;
  description?: string;
  isDefault: boolean;
  /** Not in the contract; shown when a server sends it. */
  lastTest?: LastTest;
}

/** The value of one secret field in a request: a new value, a shared secret, or `null` to clear it. */
export type SecretFieldValue = string | { secretRef: string } | null;

export type ConnectionSettings = Record<string, string | number | boolean | SecretFieldValue>;

export interface ConnectionTestResult {
  ok: boolean;
  /** `reachable`: only the host was checked (no tester for the type). */
  level?: string;
  message?: string;
  serverVersion?: string;
  latencyMs?: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
}
