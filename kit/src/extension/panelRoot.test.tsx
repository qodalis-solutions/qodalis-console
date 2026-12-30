// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { defineExtension, useConsole } from './defineExtension';
import { useKitText } from '../i18n/text';
import { fakeConsole, json } from '../testing';

const roots: Array<{ unmount: ReturnType<typeof vi.fn> }> = [];
vi.mock('react-dom/client', async importOriginal => {
    const actual = await importOriginal<typeof import('react-dom/client')>();
    return {
        ...actual,
        createRoot: (element: Element) => {
            const root = actual.createRoot(element);
            const unmount = vi.fn(root.unmount.bind(root));
            roots.push({ unmount });
            return Object.assign(root, { unmount });
        },
    };
});

afterEach(() => {
    cleanup();
    roots.length = 0;
});

function Body({ onClose }: { onClose(): void }) {
    const { user, language } = useConsole();
    const { t } = useKitText();
    return (
        <button onClick={onClose}>
            {user.name} {language} {t('formSaving')}
        </button>
    );
}

describe('defineExtension: a panel component', () => {
    it('unmounts its root and its listeners when the start throws', () => {
        const { context } = fakeConsole('ai', { server: () => json({}) });
        const offs = [vi.fn(), vi.fn()];
        const broken = {
            ...context,
            onLanguageChange: () => offs[0],
            onThemeChange: () => offs[1],
            onConfigChange: () => {
                throw new Error('no settings');
            },
        } as typeof context;
        const panel = defineExtension(() => null, { panel: { label: 'Assistant', component: Body as never } }).panel!;
        expect(() => panel.mount(document.createElement('div'), broken, () => {})).toThrow('no settings');
        expect(roots).toHaveLength(1);
        expect(roots[0].unmount).toHaveBeenCalled();
        expect(offs[0]).toHaveBeenCalled();
        expect(offs[1]).toHaveBeenCalled();
    });

    it('follows the settings while it is open', () => {
        const { context, setConfig } = fakeConsole('ai', { server: () => json({}), config: { greeting: 'one' } });
        const Show = () => <p>{String(useConsole().config?.greeting)}</p>;
        const panel = defineExtension(() => null, { panel: { label: 'Assistant', component: Show as never } }).panel!;
        const element = document.createElement('div');
        document.body.append(element);
        let off = () => {};
        act(() => {
            off = panel.mount(element, context, () => {});
        });
        expect(screen.getByText('one')).toBeTruthy();
        setConfig({ greeting: 'two' });
        expect(screen.getByText('two')).toBeTruthy();
        act(() => off());
        element.remove();
    });

    it('gets the Console context and the kit texts, as a page does', () => {
        const { context } = fakeConsole('ai', { server: () => json({}), language: 'de' });
        const panel = defineExtension(() => null, { panel: { label: 'Assistant', component: Body as never } }).panel!;
        let closed = 0;
        const element = document.createElement('div');
        document.body.append(element);
        let off = () => {};
        act(() => {
            off = panel.mount(element, context, () => closed++);
        });
        const button = screen.getByRole('button');
        expect(button.textContent).toMatch(/^root de \S/);
        act(() => button.click());
        expect(closed).toBe(1);
        act(() => off());
        expect(screen.queryByRole('button')).toBeNull();
        element.remove();
    });
});
