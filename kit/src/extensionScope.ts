/**
 * The style scope of a Console extension, shared by the Tailwind preset (build time) and the overlays (run time); it
 * imports nothing, so the preset's bundle stays free of React.
 *
 * Every module's stylesheet carries the same utilities (`.hidden`, `.sm\:table-cell`, ...), so a scope that is only a
 * class would let a later module's `.hidden` beat an earlier module's `sm:table-cell`. The Console therefore marks the
 * element it mounts an extension into with the class and the extension's id, and the module's stylesheet applies only
 * inside its own marks (`extensionScope`).
 */

/** The class on every element the Console mounts an extension (or an Overview card) into. */
export const EXTENSION_SCOPE = 'qcli-extension';

/** The attribute carrying the extension's id (the id it is registered with) next to the class. */
export const EXTENSION_ID_ATTRIBUTE = 'data-qcli-ext';

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The Tailwind `important` selector of an extension registered under `ids` (one, or several when one build is
 * registered more than once, as the users module is `users` and `account`):
 *
 * `:is(.qcli-extension[data-qcli-ext="flows"], .qcli-extension:not([data-qcli-ext]))`
 *
 * The first part is the extension's own mounts; the second keeps the styles working on a Console older than this
 * attribute, which sets the class alone. Tailwind prefixes every utility and variant with it, so
 * `sm:table-cell` becomes `@media (min-width: 640px) { <selector> .sm\:table-cell { ... } }`.
 */
export function extensionScope(ids: string | readonly string[]): string {
  const list = typeof ids === 'string' ? [ids] : [...ids];
  if (list.length === 0) throw new Error('extensionScope needs at least one extension id');
  for (const id of list) {
    if (!ID.test(id)) throw new Error(`"${id}" is not an extension id (lowercase letters, digits and dashes, at most 40)`);
  }
  const own = list.map(id => `.${EXTENSION_SCOPE}[${EXTENSION_ID_ATTRIBUTE}="${id}"]`);
  return `:is(${[...own, `.${EXTENSION_SCOPE}:not([${EXTENSION_ID_ATTRIBUTE}])`].join(', ')})`;
}
