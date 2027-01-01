import { KIT_VERSION } from './version';

/**
 * The Console's shared runtime ("Console API 2"): the Console gives React and this kit to the modules it loads, once,
 * instead of every module bundling its own copy. The Console publishes them in a registry on `globalThis`
 * (`provideConsoleRuntime`); a module built with `@qodalis/console-kit/vite` reads them from it (`consoleRuntime`).
 * A module built without that plugin bundles its own React and kit and never looks at the registry.
 */

/** The API number of the runtime: 2 (1 was the bundled modules). */
export const CONSOLE_RUNTIME_API = 2;

/** The modules the runtime gives, by the name a module imports them under. */
export const RUNTIME_SPECIFIERS = ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@qodalis/console-kit'] as const;
export type RuntimeSpecifier = (typeof RUNTIME_SPECIFIERS)[number];

export { KIT_VERSION };

export interface ConsoleRuntime {
    readonly api: number;
    /** The version of the Console (and so of the kit it gives). */
    readonly kitVersion: string;
    /** Each module's exports as a frozen shallow copy of its namespace. */
    readonly modules: Readonly<Record<RuntimeSpecifier, Readonly<Record<string, unknown>>>>;
}

const KEY = Symbol.for('qodalis.console.runtime');

/**
 * The Console calls this once, when it starts loading modules. The slot is set once and then read-only (not writable,
 * not configurable, not enumerable), like the code editor host: a module loaded later cannot replace React or the kit
 * for the others. Returns whether it was taken (false when one is there already, or the modules are incomplete).
 */
export function provideConsoleRuntime(modules: Record<RuntimeSpecifier, Record<string, unknown>>, kitVersion: string = KIT_VERSION): boolean {
    const slots = globalThis as Record<symbol, unknown>;
    if (Object.prototype.hasOwnProperty.call(slots, KEY)) return false;
    if (RUNTIME_SPECIFIERS.some((name) => typeof modules?.[name] !== 'object' || modules[name] === null)) return false;
    const frozen = Object.fromEntries(RUNTIME_SPECIFIERS.map((name) => [name, Object.freeze({ ...modules[name] })])) as ConsoleRuntime['modules'];
    const runtime: ConsoleRuntime = Object.freeze({ api: CONSOLE_RUNTIME_API, kitVersion, modules: Object.freeze(frozen) });
    Object.defineProperty(slots, KEY, { value: runtime, writable: false, configurable: false, enumerable: false });
    return true;
}

/** The runtime the Console provides, if any (a Console before 3.8.0 gives none; a module opened outside a Console has none). */
export function consoleRuntime(): ConsoleRuntime | undefined {
    return (globalThis as Record<symbol, unknown>)[KEY] as ConsoleRuntime | undefined;
}

function versionParts(version: string): number[] {
    return version.split(/[-+]/)[0].split('.').map((part) => Number.parseInt(part, 10) || 0);
}

/** Whether version `a` is older than version `b` (numbers of `major.minor.patch`; a pre-release tag is ignored). */
export function isOlderVersion(a: string, b: string): boolean {
    const x = versionParts(a);
    const y = versionParts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d !== 0) return d < 0;
    }
    return false;
}

/**
 * What a module built for the runtime says when the Console cannot serve it, or `null` when it can: no runtime or an
 * `api` below 2 (a Console before 3.8.0), or a Console older than the kit the module was built with. It is shown to
 * the person as it is (not translated).
 */
export function needsRuntimeMessage(builtWith: string, runtime: ConsoleRuntime | null | undefined = consoleRuntime()): string | null {
    if (!runtime || typeof runtime.api !== 'number' || runtime.api < CONSOLE_RUNTIME_API) {
        return 'This page needs Qodalis Console 3.8.0 or newer.';
    }
    if (isOlderVersion(runtime.kitVersion, builtWith)) {
        return `This page needs Qodalis Console ${builtWith} or newer (this one is ${runtime.kitVersion}).`;
    }
    return null;
}
