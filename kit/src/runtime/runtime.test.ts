import { describe, expect, it } from 'vitest';
import { CONSOLE_RUNTIME_API, RUNTIME_SPECIFIERS, consoleRuntime, isOlderVersion, needsRuntimeMessage, provideConsoleRuntime, type ConsoleRuntime } from './index';

const modules = () => Object.fromEntries(RUNTIME_SPECIFIERS.map((name) => [name, { marker: name }])) as Parameters<typeof provideConsoleRuntime>[0];

const runtime = (api: number, kitVersion: string): ConsoleRuntime => ({ api, kitVersion, modules: {} as ConsoleRuntime['modules'] });

describe('the Console runtime registry', () => {
    it('is empty until the Console provides it', () => {
        expect(consoleRuntime()).toBeUndefined();
    });

    it('is provided once: frozen copies, read-only and not enumerable, and not replaceable', () => {
        const original = modules();
        expect(provideConsoleRuntime(original, '3.7.0')).toBe(true);
        const found = consoleRuntime()!;
        expect(found.api).toBe(CONSOLE_RUNTIME_API);
        expect(found.kitVersion).toBe('3.7.0');
        expect(Object.keys(found.modules)).toEqual([...RUNTIME_SPECIFIERS]);
        expect(found.modules.react).not.toBe(original.react);
        expect(found.modules.react).toEqual({ marker: 'react' });
        expect(Object.isFrozen(found)).toBe(true);
        expect(Object.isFrozen(found.modules)).toBe(true);
        expect(Object.isFrozen(found.modules['@qodalis/console-kit'])).toBe(true);

        const slot = Object.getOwnPropertyDescriptor(globalThis, Symbol.for('qodalis.console.runtime'))!;
        expect(slot).toMatchObject({ writable: false, configurable: false, enumerable: false });
        expect(Object.getOwnPropertySymbols(globalThis)).toContain(Symbol.for('qodalis.console.runtime'));
        expect(Object.keys(globalThis)).not.toContain(String(Symbol.for('qodalis.console.runtime')));

        // a second provider (a module loaded later) cannot take it over
        expect(provideConsoleRuntime(modules(), '9.9.9')).toBe(false);
        expect(consoleRuntime()!.kitVersion).toBe('3.7.0');
        expect(() => {
            'use strict';
            (globalThis as Record<symbol, unknown>)[Symbol.for('qodalis.console.runtime')] = {};
        }).toThrow();
    });
});

describe('what a module built for the runtime says', () => {
    it('needs a Console with the runtime', () => {
        expect(needsRuntimeMessage('3.7.0', null)).toBe('This page needs Qodalis Console 3.7.0 or newer.');
        expect(needsRuntimeMessage('3.7.0', runtime(1, '3.6.1'))).toBe('This page needs Qodalis Console 3.7.0 or newer.');
    });

    it('needs a Console at least as new as the kit it was built with', () => {
        expect(needsRuntimeMessage('3.8.0', runtime(2, '3.7.2'))).toBe('This page needs Qodalis Console 3.8.0 or newer (this one is 3.7.2).');
        expect(needsRuntimeMessage('3.7.0', runtime(2, '3.7.0'))).toBeNull();
        expect(needsRuntimeMessage('3.7.0', runtime(2, '3.10.1'))).toBeNull();
        expect(needsRuntimeMessage('3.7.0', runtime(3, '4.0.0'))).toBeNull();
    });

    it('compares versions by number, not by text', () => {
        expect(isOlderVersion('3.9.0', '3.10.0')).toBe(true);
        expect(isOlderVersion('3.10.0', '3.9.0')).toBe(false);
        expect(isOlderVersion('3.7.0-beta.1', '3.7.0')).toBe(false);
        expect(isOlderVersion('3.7', '3.7.1')).toBe(true);
    });
});
