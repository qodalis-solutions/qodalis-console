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
export const EXTENSION_SCOPE = 'qd-extension';

/** The attribute carrying the extension's id (the id it is registered with) next to the class. */
export const EXTENSION_ID_ATTRIBUTE = 'data-qd-ext';

/** On the body-level element every kit puts its overlays into (also the kits before the id attribute). */
const OVERLAYS_ATTRIBUTE = 'data-qd-overlays';

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The Tailwind `important` selector of an extension registered under `ids` (one, or several when one build is
 * registered more than once, as the users module is `users` and `account`):
 *
 * `:is(.qd-extension[data-qd-ext="flows"], .qd-extension:not([data-qd-ext], [data-qd-overlays]))`
 *
 * The first part is the extension's own mounts (a module built with this kit marks its mounts and overlay root with its
 * id itself); the second keeps the styles working on a Console older than this attribute, which sets the class alone.
 * It leaves out an overlay root (`data-qd-overlays`), which a module built with an older kit renders its dialogs and
 * menus into without an id, so this module's rules never apply inside that module's dialogs. Tailwind prefixes every utility and variant with it, so
 * `sm:table-cell` becomes `@media (min-width: 640px) { <selector> .sm\:table-cell { ... } }`.
 */
export function extensionScope(ids: string | readonly string[]): string {
  const list = typeof ids === 'string' ? [ids] : [...ids];
  if (list.length === 0) throw new Error('extensionScope needs at least one extension id');
  for (const id of list) {
    if (!ID.test(id)) throw new Error(`"${id}" is not an extension id (lowercase letters, digits and dashes, at most 40)`);
  }
  const own = list.map(id => `.${EXTENSION_SCOPE}[${EXTENSION_ID_ATTRIBUTE}="${id}"]`);
  const fallback = `.${EXTENSION_SCOPE}:not([${EXTENSION_ID_ATTRIBUTE}], [${OVERLAYS_ATTRIBUTE}])`;
  return `:is(${[...own, fallback].join(', ')})`;
}

declare const __QD_EXTENSION_IDS__: readonly string[] | undefined;

/**
 * The ids this bundle's CSS is scoped to (`extensionScope(ids)`), put into the bundle at build time by the module's
 * Vite config (`define: { __QD_EXTENSION_IDS__ }`, from the same package.json as the Tailwind config). Empty for a
 * bundle built without it.
 */
export function builtExtensionIds(): readonly string[] {
  return typeof __QD_EXTENSION_IDS__ === 'undefined' ? [] : __QD_EXTENSION_IDS__;
}

/**
 * The value of `data-qd-ext` for a mount under `hostId` (the id the host registered the module under): the id the
 * stylesheet was built for, so the attribute and the selector cannot disagree. When the build lists several (users and
 * account), the host's id if it is one of them, else the first. A bundle without a build id keeps the host's. `ids` are
 * given by a module built on the Console's shared runtime (its kit is the Console's, with no ids of its own).
 */
export function scopeIdFor(hostId?: string | null, ids?: readonly string[]): string | null {
  const built = ids && ids.length > 0 ? ids : builtExtensionIds();
  if (built.length === 0) return hostId ?? null;
  return hostId && built.includes(hostId) ? hostId : built[0];
}
