// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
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
        const scope = screen.getByRole('dialog').closest('.qcli-extension');
        expect(scope?.getAttribute('data-qcli-ext')).toBe('flows');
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
        vi.stubGlobal('__QCLI_EXTENSION_IDS__', ['flows']);
        const host = await mountUnder('jobs-eu');
        expect(host.getAttribute('data-qcli-ext')).toBe('flows');
        expect(screen.getByRole('dialog').closest('.qcli-extension')?.getAttribute('data-qcli-ext')).toBe('flows');
    });

    it('is the one the host mounts under when the build lists several ids and the host id is among them (users, account)', async () => {
        vi.stubGlobal('__QCLI_EXTENSION_IDS__', ['users', 'account']);
        const host = await mountUnder('account');
        expect(host.getAttribute('data-qcli-ext')).toBe('account');
        expect(screen.getByRole('dialog').closest('.qcli-extension')?.getAttribute('data-qcli-ext')).toBe('account');
    });

    it('is the first listed id when the host id is none of them', async () => {
        vi.stubGlobal('__QCLI_EXTENSION_IDS__', ['users', 'account']);
        const host = await mountUnder('something-else');
        expect(host.getAttribute('data-qcli-ext')).toBe('users');
    });

    it('falls back to the host id when the build carries no id (a module built without it)', async () => {
        const host = await mountUnder('flows');
        expect(host.getAttribute('data-qcli-ext')).toBe('flows');
    });
});
