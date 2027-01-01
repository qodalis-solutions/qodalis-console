declare const __QD_KIT_VERSION__: string | undefined;

/**
 * The version of this kit, which is the Console's version (every Qodalis package shares one): put into the bundle at
 * build time (`define` of the kit's and the Console's Vite configs from their package.json).
 */
export const KIT_VERSION: string = typeof __QD_KIT_VERSION__ === 'undefined' ? '0.0.0' : __QD_KIT_VERSION__;
