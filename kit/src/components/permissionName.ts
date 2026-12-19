/** A permission name: lower case letters and digits, with `.`, `_`, `:` and `-` inside (`files:read`, `jobs.run`). */
const PERMISSION_NAME = /^[a-z0-9][a-z0-9._:-]*$/;
/** A wildcard: everything (`*`) or a whole prefix (`jobs:*`). */
const PERMISSION_WILDCARD = /^(\*|[a-z0-9][a-z0-9._:-]*:\*)$/;

/** Whether `text` is a well-formed permission name (the wildcards `*` and `jobs:*` too with `allowWildcard`). */
export function isPermissionName(text: string, allowWildcard = false): boolean {
  return PERMISSION_NAME.test(text) || (allowWildcard && PERMISSION_WILDCARD.test(text));
}
