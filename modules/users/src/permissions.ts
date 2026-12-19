import type { CliPermission } from '@qodalis/console-kit';

/** The catalog by its groups, in the server's order. */
export function groupPermissions(entries: readonly CliPermission[]): { group: string; entries: CliPermission[] }[] {
  const groups = new Map<string, CliPermission[]>();
  for (const entry of entries) {
    const list = groups.get(entry.group) ?? [];
    list.push(entry);
    groups.set(entry.group, list);
  }
  return [...groups].map(([group, list]) => ({ group, entries: list }));
}

/** A user may change their own password here: the Console signs them in with one, and the server stores it. */
export const canChangePassword = (authMode: 'password' | 'external' | undefined, usersReadOnly: boolean) =>
  authMode === 'password' && !usersReadOnly;
