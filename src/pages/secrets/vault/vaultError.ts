/** What the vault's errors carry: `{ error, code, fields?, retryAfterSeconds? }` and the HTTP status. */
export interface VaultError {
  status?: number;
  /** `invalid`, `managed`, `unreadable`, `version_conflict`, `type_change`, `too_large`, `rate_limited`, ... */
  code?: string;
  message: string;
  retryAfterSeconds?: number;
  /** The server's problems by field name. */
  fields?: Record<string, string>;
}

/** Reads a failed request (the Console's or the kit's `ApiError`, whose body is the server's JSON) into a {@link VaultError}. */
export function vaultError(error: unknown): VaultError {
  const e = error as { status?: unknown; body?: unknown; message?: unknown } | null;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : String(error);
  const status = e && typeof e.status === 'number' ? e.status : undefined;
  let body: unknown = e?.body;
  if (typeof body === 'string' && body.trim().startsWith('{')) {
    try {
      body = JSON.parse(body);
    } catch {
      body = undefined;
    }
  } else if (typeof body !== 'object') {
    body = undefined;
  }
  const json = (body ?? {}) as { error?: unknown; code?: unknown; retryAfterSeconds?: unknown; fields?: unknown };
  const fields = json.fields && typeof json.fields === 'object'
    ? Object.fromEntries(Object.entries(json.fields as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string>
    : undefined;
  return {
    ...(status !== undefined ? { status } : {}),
    ...(typeof json.code === 'string' ? { code: json.code } : {}),
    message: typeof json.error === 'string' ? json.error : message,
    ...(typeof json.retryAfterSeconds === 'number' ? { retryAfterSeconds: json.retryAfterSeconds } : {}),
    ...(fields && Object.keys(fields).length ? { fields } : {}),
  };
}
