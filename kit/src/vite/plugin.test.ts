import { describe, expect, it } from 'vitest';
import { kitExports, kitRoot, guardSource, shimSource } from './index';
import { needsRuntimeMessage, type ConsoleRuntime } from '../runtime';

/** Runs the guard against a fake registry and returns what it exports, or the error it throws. */
function runGuard(runtime: Partial<ConsoleRuntime> | undefined, builtWith: string): { error?: string } {
    const key = Symbol.for('qodalis.console.runtime');
    const fake = { [key]: runtime } as unknown;
    const source = guardSource(builtWith).replace('export const modules', 'const modules');
    try {
        new Function('globalThis', source)(fake);
        return {};
    } catch (error) {
        return { error: (error as Error).message };
    }
}

const runtime = (api: number, kitVersion: string) => ({ api, kitVersion, modules: {} }) as unknown as ConsoleRuntime;

describe('the runtime plugin: what the kit shim re-exports', () => {
    it('is every value export of the kit and none of its types', async () => {
        const names = await kitExports();
        expect(names).toContain('defineExtension');
        expect(names).toContain('Modal');
        expect(names).toContain('provideConsoleRuntime');
        expect(names).not.toContain('ConsoleExtension');
        expect(names).not.toContain('ConsoleRuntime');
        expect(new Set(names).size).toBe(names.length);
    });

    it('is the same list the runtime gives at run time (the kit\'s index, whole)', async () => {
        const Kit = await import('../index');
        expect((await kitExports()).sort()).toEqual(Object.keys(Kit).sort());
    });

    it('re-exports each name from the registry, and a default', () => {
        const code = shimSource('react', ['useState', 'createElement'], []);
        expect(code).toContain('export const useState = ns.useState;');
        expect(code).toContain('export const createElement = ns.createElement;');
        expect(code).toContain('export default ns.default === undefined ? ns : ns.default;');
        expect(code).toContain('"react"');
    });

    it('wraps defineExtension and mountConfigEditor of the kit with the module\'s ids (its style scope)', () => {
        const code = shimSource('@qodalis/console-kit', ['defineExtension', 'mountConfigEditor', 'Modal'], ['users', 'account']);
        expect(code).toContain('export const Modal = ns.Modal;');
        expect(code).toMatch(/export const defineExtension = \(App, options\) => ns\.defineExtension\(App, \{ \.\.\.options, scopeIds: options && options\.scopeIds \? options\.scopeIds : \["users","account"\] \}\);/);
        expect(code).toContain('export const mountConfigEditor = (Editor, scopeIds) => ns.mountConfigEditor(Editor, scopeIds || ["users","account"]);');
        // only once, even when the kit's list has them
        expect(code.match(/export const defineExtension/g)).toHaveLength(1);
    });

    it('finds the kit\'s folder', () => {
        expect(kitRoot()).toMatch(/kit$/);
    });
});

describe('the runtime plugin: the guard every shim starts with', () => {
    it('throws the "needs Qodalis Console 3.7.0" message without a registry or with api 1', () => {
        expect(runGuard(undefined, '3.7.0').error).toBe('This page needs Qodalis Console 3.7.0 or newer.');
        expect(runGuard(runtime(1, '3.6.1'), '3.7.0').error).toBe('This page needs Qodalis Console 3.7.0 or newer.');
    });

    it('throws the "needs Qodalis Console <built with>" message when the Console is older than the kit the module was built with', () => {
        expect(runGuard(runtime(2, '3.7.2'), '3.8.0').error).toBe('This page needs Qodalis Console 3.8.0 or newer (this one is 3.7.2).');
    });

    it('passes a Console that is as new or newer', () => {
        expect(runGuard(runtime(2, '3.7.0'), '3.7.0')).toEqual({});
        expect(runGuard(runtime(2, '3.10.0'), '3.9.5')).toEqual({});
    });

    it('says what the kit\'s own check (needsRuntimeMessage) says, for every case', () => {
        const cases: Array<[ConsoleRuntime | undefined, string]> = [
            [undefined, '3.7.0'], [runtime(1, '3.6.1'), '3.7.0'], [runtime(2, '3.7.2'), '3.8.0'], [runtime(2, '3.8.0'), '3.8.0'], [runtime(3, '3.7.2'), '3.7.0'],
        ];
        for (const [found, builtWith] of cases) {
            expect(runGuard(found, builtWith).error ?? null).toBe(needsRuntimeMessage(builtWith, found ?? null));
        }
    });
});
