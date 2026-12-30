// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { defineExtension, useConsole } from './defineExtension';
import { useKitText } from '../i18n/text';
import { fakeConsole, json } from '../testing';

afterEach(cleanup);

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
