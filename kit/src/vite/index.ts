import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * The Vite plugin of a Console module (`@qodalis/console-kit/vite`): the module is built for the Console's shared
 * runtime, so `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` and `@qodalis/console-kit` are not bundled
 * but read from the registry the Console provides (`globalThis[Symbol.for('qodalis.console.runtime')]`, see
 * `provideConsoleRuntime`). The module then holds only its own code and its own libraries.
 *
 * ```ts
 * import { qodalisConsoleRuntime } from '@qodalis/console-kit/vite';
 * export default defineConfig({ plugins: [react(), qodalisConsoleRuntime({ ids: ['weather'] })], ... });
 * ```
 *
 * The module needs a Console at least as new as the kit it was built with, and a Console with the runtime (3.8.0): on
 * an older one it says so, on the page, instead of failing in a way nobody can read.
 */

/** What a module imports that the Console gives. */
const SPECIFIERS = ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@qodalis/console-kit'] as const;
type Specifier = (typeof SPECIFIERS)[number];

export interface QodalisConsoleRuntimeOptions {
    /**
     * The ids the module's stylesheet is scoped to (`data-qd-ext`), the same the Tailwind config is given
     * (`extensionScope(ids)`); the module's `defineExtension` passes them to the Console's kit.
     */
    ids?: readonly string[];
    /** The folder the module's own React is resolved from, for the export names (default: the Vite root). */
    root?: string;
}

const PREFIX = 'virtual:qd-runtime/';
const GUARD = `${PREFIX}guard`;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** The kit's package folder (the one with the package.json named `@qodalis/console-kit`), from this file upward. */
export function kitRoot(from: string = dirname(fileURLToPath(import.meta.url))): string {
    let dir = from;
    for (;;) {
        const file = join(dir, 'package.json');
        if (existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { name?: string }).name === '@qodalis/console-kit') return dir;
        const up = dirname(dir);
        if (up === dir) throw new Error('@qodalis/console-kit: its package folder was not found');
        dir = up;
    }
}

/** The version of the kit a module is built against. */
export function kitVersion(root: string = kitRoot()): string {
    return (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
}

/**
 * The runtime (value) exports of the kit's entry, as an ES module bundler sees them: type-only exports are gone. From
 * `dist/runtime-exports.json` in the published kit; in this repo computed from the sources.
 */
export async function kitExports(root: string = kitRoot()): Promise<string[]> {
    const source = join(root, 'src/index.ts');
    if (!existsSync(source)) {
        const list = JSON.parse(readFileSync(join(root, 'dist/runtime-exports.json'), 'utf8')) as { exports: string[] };
        return list.exports;
    }
    return exportsOf(source);
}

/** The exports of an ES module entry with every package import left external (esbuild's metafile: types are erased). */
export async function exportsOf(entry: string): Promise<string[]> {
    const { build } = await import('esbuild');
    const out = join(dirname(entry), '.runtime-exports.js');
    const result = await build({
        entryPoints: [entry],
        bundle: true,
        write: false,
        metafile: true,
        format: 'esm',
        outfile: out,
        packages: 'external',
        jsx: 'automatic',
        logLevel: 'silent',
    });
    const output = Object.values(result.metafile.outputs)[0];
    return [...output.exports].filter((name) => name !== 'default').sort();
}

/** The export names of an installed package as the module's bundler sees them (its CommonJS keys: React is not ESM); React's private `__…` internals are not passed on. */
function packageExports(specifier: string, root: string): string[] {
    const require = createRequire(join(root, 'noop.js'));
    const loaded = require(specifier) as Record<string, unknown>;
    return Object.keys(loaded).filter((name) => name !== 'default' && !name.startsWith('__') && IDENTIFIER.test(name)).sort();
}

/** The code every shim starts from: the registry, checked. Its messages are those of `needsRuntimeMessage`. */
export function guardSource(builtWith: string): string {
    return `
const runtime = globalThis[Symbol.for('qodalis.console.runtime')];
const builtWith = ${JSON.stringify(builtWith)};
const parts = (v) => String(v).split(/[-+]/)[0].split('.').map((p) => Number.parseInt(p, 10) || 0);
const older = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d !== 0) return d < 0; } return false; };
if (!runtime || typeof runtime.api !== 'number' || runtime.api < 2) throw new Error('This page needs Qodalis Console 3.8.0 or newer.');
if (older(runtime.kitVersion, builtWith)) throw new Error('This page needs Qodalis Console ' + builtWith + ' or newer (this one is ' + runtime.kitVersion + ').');
export const modules = runtime.modules;
`;
}

/** The module that re-exports `specifier` from the registry, name by name (ES exports are static). */
export function shimSource(specifier: Specifier, names: readonly string[], ids: readonly string[]): string {
    const lines = [`import { modules } from '${GUARD}';`, `const ns = modules[${JSON.stringify(specifier)}];`];
    const wrapped: Record<string, string> = {};
    if (specifier === '@qodalis/console-kit') {
        // The module's stylesheet is scoped to its own ids, which the shared kit cannot know
        const list = JSON.stringify(ids);
        wrapped.defineExtension = `(App, options) => ns.defineExtension(App, { ...options, scopeIds: options && options.scopeIds ? options.scopeIds : ${list} })`;
        wrapped.mountConfigEditor = `(Editor, scopeIds) => ns.mountConfigEditor(Editor, scopeIds || ${list})`;
    }
    for (const name of names) {
        if (!IDENTIFIER.test(name)) continue;
        lines.push(name in wrapped ? `export const ${name} = ${wrapped[name]};` : `export const ${name} = ns.${name};`);
    }
    for (const name of Object.keys(wrapped)) if (!names.includes(name)) lines.push(`export const ${name} = ${wrapped[name]};`);
    lines.push('export default ns.default === undefined ? ns : ns.default;');
    return lines.join('\n');
}

export function qodalisConsoleRuntime(options: QodalisConsoleRuntimeOptions = {}): Plugin {
    const ids = options.ids ?? [];
    const root = kitRoot();
    const builtWith = kitVersion(root);
    const names = new Map<Specifier, string[]>();
    let projectRoot = options.root ?? process.cwd();
    return {
        name: 'qd-console-runtime',
        enforce: 'pre',
        configResolved(config) {
            if (!options.root) projectRoot = config.root;
        },
        resolveId(id) {
            if (id === GUARD) return `\0${GUARD}`;
            if ((SPECIFIERS as readonly string[]).includes(id)) return `\0${PREFIX}${id}`;
            return null;
        },
        async load(id) {
            if (id === `\0${GUARD}`) return guardSource(builtWith);
            if (!id.startsWith(`\0${PREFIX}`)) return null;
            const specifier = id.slice(`\0${PREFIX}`.length) as Specifier;
            let list = names.get(specifier);
            if (!list) {
                list = specifier === '@qodalis/console-kit' ? await kitExports(root) : packageExports(specifier, projectRoot);
                names.set(specifier, list);
            }
            return shimSource(specifier, list, ids);
        },
    };
}
