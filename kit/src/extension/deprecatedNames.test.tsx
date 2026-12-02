// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import * as kit from '../index';
import * as testing from '../testing';
import { defineExtension, useDashboard, type DashboardExtension, type DashboardExtensionContext, type DashboardTheme } from '../index';
import { fakeDashboard, json, mountExtension } from '../testing';

afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
});

describe('names from before the rename to Qodalis Console', () => {
    it('useDashboard and fakeDashboard are useConsole and fakeConsole', () => {
        expect(kit.useDashboard).toBe(kit.useConsole);
        expect(testing.fakeDashboard).toBe(testing.fakeConsole);
    });

    it('the fake context has consoleVersion and dashboardVersion', () => {
        const { context } = fakeDashboard('old', { server: () => json({}) });
        expect(context.consoleVersion).toBe('test');
        expect(context.dashboardVersion).toBe('test');
    });

    it('an extension written with the old names mounts and reads its context', async () => {
        function Page() {
            const { extension, dashboardVersion, theme } = useDashboard();
            const scheme: DashboardTheme = theme;
            return <p>{`${extension.id} on ${dashboardVersion}, ${scheme}`}</p>;
        }
        const extension: DashboardExtension = defineExtension(Page);
        const { context }: { context: DashboardExtensionContext } = fakeDashboard('legacy', { server: () => json({}) });
        const unmount = await mountExtension(extension, context);
        expect(screen.getByText('legacy on test, light')).toBeTruthy();
        unmount();
    });
});
