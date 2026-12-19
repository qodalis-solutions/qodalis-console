import { permissionCatalogPath, type CliPermission } from '@qodalis/console-kit';
import { apiFetch, type ApiFetchOptions } from './client';

/** The catalog's entries (`GET /api/v1/qcli/permissions`); the type and the route come from the kit, which also owns the extensions' fetch (`usePermissionCatalog`). */
export type { CliPermission };

/**
 * The permissions the signed-in user holds, in the server's order; every catalog entry with `all` (needs
 * `users:read`). Servers before 1.0.0-beta.29 answer 404. `quiet`: a 401 is an error instead of a redirect to sign-in.
 */
export function getPermissions(all = false, options: Pick<ApiFetchOptions, 'quiet'> = {}): Promise<CliPermission[]> {
  return apiFetch<CliPermission[]>(permissionCatalogPath(all), options);
}
