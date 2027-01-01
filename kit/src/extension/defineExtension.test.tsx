// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { defineExtension, useConsole, useExtensionConfig } from './defineExtension';
import Modal from '../components/Modal';
import { scopeOverlays } from '../components/overlay';
import { fakeConsole, json, mountExtension } from '../testing';
import type { ConsoleExtensionConfig, ConsoleExtensionContext } from './types';

afterEach(() => {
    vi.unstubAllGlobals();
    scopeOverlays(null);
    cleanup();
    document.body.innerHTML = '';
});

const server = () => json({});

function Settings() {
    const config = useExtensionConfig<{ refreshSeconds: number; mode: string }>();
    if (config === undefined) return <p>built-in</p>;
    return <p>{`every ${config.refreshSeconds ?? 30}s, ${config.mode ?? 'compact'}`}</p>;
}

function FromContext() {
    const { config } = useConsole();
    return <p>{`context: ${JSON.stringify(config ?? null)}`}</p>;
}

describe('defineExtension: a marketplace plugin’s settings', () => {
    it('passes ctx.config on mount, and useExtensionConfig() reads it', async () => {
        const { context } = fakeConsole('kanban', { server, config: { refreshSeconds: 60, mode: 'full' } });
        expect(context.config).toEqual({ refreshSeconds: 60, mode: 'full' });
        expect(context.extension.source).toBe('marketplace');
        const unmount = await mountExtension(defineExtension(Settings), context);
        expect(screen.getByText('every 60s, full')).toBeTruthy();
        unmount();
    });

    it('renders again with new values on onConfigChange (live), through the hook and the context', async () => {
        const { context, setConfig } = fakeConsole('kanban', { server, config: { refreshSeconds: 60 } });
        const unmount = await mountExtension(defineExtension(() => (<><Settings /><FromContext /></>)), context);
        expect(screen.getByText('every 60s, compact')).toBeTruthy();
        setConfig({ refreshSeconds: 5, mode: 'full' });
        expect(screen.getByText('every 5s, full')).toBeTruthy();
        expect(screen.getByText('context: {"refreshSeconds":5,"mode":"full"}')).toBeTruthy();
        unmount();
    });

    it('stops listening when unmounted', async () => {
        const { context } = fakeConsole('kanban', { server, config: {} });
        const listeners: Array<(config: ConsoleExtensionConfig) => void> = [];
        let removed = 0;
        const counting: ConsoleExtensionContext = {
            ...context,
            onConfigChange: (fn) => {
                listeners.push(fn);
                return () => void removed++;
            },
        };
        const unmount = await mountExtension(defineExtension(Settings), counting);
        expect(listeners).toHaveLength(1);
        unmount();
        expect(removed).toBe(1);
    });

    it('gives built-in extensions undefined', async () => {
        const { context } = fakeConsole('jobs', { server });
        expect(context.config).toBeUndefined();
        expect(context.extension.source).toBeUndefined();
        const unmount = await mountExtension(defineExtension(Settings), context);
        expect(screen.getByText('built-in')).toBeTruthy();
        unmount();
    });

    it('mounts on a dashboard without settings (no config, no onConfigChange)', async () => {
        const { context } = fakeConsole('jobs', { server });
        const older = { ...context } as Partial<ConsoleExtensionContext>;
        delete older.onConfigChange;
        delete older.config;
        const unmount = await mountExtension(defineExtension(Settings), older as ConsoleExtensionContext);
        expect(screen.getByText('built-in')).toBeTruthy();
        unmount();
    });
});

describe('defineExtension: the style scope of its overlays', () => {
    it('renders a modal into a body-level element with the scope class and the id the extension is mounted under', async () => {
        const { context } = fakeConsole('flows', { server });
        const unmount = await mountExtension(defineExtension(() => <Modal open onClose={() => {}} title="Ask">x</Modal>), context);
        const scope = screen.getByRole('dialog').closest('.qd-extension');
        expect(scope?.getAttribute('data-qd-ext')).toBe('flows');
        expect(scope?.parentElement).toBe(document.body);
        unmount();
        scopeOverlays(null);
    });
});

describe('defineExtension: the id its build put in the CSS', () => {
    const modalApp = () => <Modal open onClose={() => {}} title="Ask">x</Modal>;

    async function mountUnder(hostId: string, app = modalApp) {
        const { context } = fakeConsole(hostId, { server });
        const host = document.createElement('div');
        document.body.appendChild(host);
        const ext = defineExtension(app);
        await act(async () => {
            await ext.mount(host, context);
        });
        return host;
    }

    it('is set on the mount target and on the overlay root, whatever id the host registered the module under', async () => {
        vi.stubGlobal('__QD_EXTENSION_IDS__', ['flows']);
        const host = await mountUnder('jobs-eu');
        expect(host.getAttribute('data-qd-ext')).toBe('flows');
        expect(screen.getByRole('dialog').closest('.qd-extension')?.getAttribute('data-qd-ext')).toBe('flows');
    });

    it('is the one the host mounts under when the build lists several ids and the host id is among them (users, account)', async () => {
        vi.stubGlobal('__QD_EXTENSION_IDS__', ['users', 'account']);
        const host = await mountUnder('account');
        expect(host.getAttribute('data-qd-ext')).toBe('account');
        expect(screen.getByRole('dialog').closest('.qd-extension')?.getAttribute('data-qd-ext')).toBe('account');
    });

    it('is the first listed id when the host id is none of them', async () => {
        vi.stubGlobal('__QD_EXTENSION_IDS__', ['users', 'account']);
        const host = await mountUnder('something-else');
        expect(host.getAttribute('data-qd-ext')).toBe('users');
    });

    it('falls back to the host id when the build carries no id (a module built without it)', async () => {
        const host = await mountUnder('flows');
        expect(host.getAttribute('data-qd-ext')).toBe('flows');
    });
});

describe('defineExtension: one kit serving several mounts (the Console\'s shared runtime)', () => {
    const app = (title: string) => () => <Modal open onClose={() => {}} title={title}>x</Modal>;

    it('puts each mount\'s overlays in its own scope, the ids given by the module\'s build', async () => {
        const a = document.createElement('div');
        const b = document.createElement('div');
        document.body.append(a, b);
        // two modules built for the runtime: the kit has no ids of its own, each build passes its own
        const first = defineExtension(app('First'), { scopeIds: ['alpha'] });
        const second = defineExtension(app('Second'), { scopeIds: ['beta', 'gamma'] });
        await act(async () => {
            await first.mount(a, fakeConsole('alpha', { server }).context);
            await second.mount(b, fakeConsole('gamma', { server }).context);
        });
        expect(a.getAttribute('data-qd-ext')).toBe('alpha');
        expect(b.getAttribute('data-qd-ext')).toBe('gamma');
        const dialogs = screen.getAllByRole('dialog');
        const scopes = dialogs.map((d) => d.closest('.qd-extension')?.getAttribute('data-qd-ext'));
        expect(scopes.sort()).toEqual(['alpha', 'gamma']);
        // a module is never mounted into the other's overlay root
        const roots = [...document.body.querySelectorAll(':scope > .qd-extension[data-qd-overlays]')];
        expect(roots).toHaveLength(2);
        expect(roots.every((root) => root.querySelectorAll('[role="dialog"]').length === 1)).toBe(true);
    });

    it('leaves the Console\'s own pages alone: a modal outside an extension goes to the body, whatever was mounted before', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        await act(async () => {
            await defineExtension(app('Module'), { scopeIds: ['alpha'] }).mount(host, fakeConsole('alpha', { server }).context);
        });
        render(<Modal open onClose={() => {}} title="Shell">y</Modal>);
        const shell = screen.getByRole('dialog', { name: 'Shell' });
        expect(shell.closest('.qd-extension')).toBeNull();
        expect(shell.closest('[data-qd-overlays]')).toBeNull();
    });

    it('keeps a module on the Console\'s language, not the kit copy\'s', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const { context } = fakeConsole('alpha', { server });
        await act(async () => {
            await defineExtension(() => <Modal open onClose={() => {}} title="T">x</Modal>, { scopeIds: ['alpha'] }).mount(host, { ...context, language: 'de' });
        });
        // the dialog's close button is in the language of this mount
        expect(screen.getByRole('button', { name: /schlie/i })).toBeTruthy();
    });
});
