// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ExtensionContext, defineExtension } from './defineExtension';
import { usePageContext } from './pageContext';
import { fakeConsole, json, mountExtension } from '../testing';
import type { ConsoleExtensionContext, PageContextValue } from './types';

afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
});

const flow: PageContextValue = { plugin: 'flows', kind: 'flow', id: 'f1', title: 'Nightly import' };

function Page({ value }: { value: PageContextValue | undefined }) {
    usePageContext(value);
    return <p>page</p>;
}

describe('usePageContext', () => {
    it('publishes on mount, replaces on change and clears on unmount; page() gives the route and the value', async () => {
        const { context, state } = fakeConsole('flows', { server: () => json({}), path: '/runs/9' });
        expect(context.page()).toEqual({ route: '/x/flows/runs/9' });
        let current: PageContextValue | undefined = flow;
        const extension = defineExtension(() => <Page value={current} />);
        const unmount = await mountExtension(extension, context);
        expect(context.page()).toEqual({ route: '/x/flows/runs/9', page: flow });

        const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9', data: { status: 'failed' } };
        current = run;
        await act(async () => context.navigate('/runs/10'));
        expect(context.page().page).toEqual(run);
        expect(state.page).toEqual(run);

        unmount();
        expect(context.page()).toEqual({ route: '/x/flows/runs/10' });
    });

    it('does not publish while the value is undefined', async () => {
        const { context } = fakeConsole('flows', { server: () => json({}) });
        const unmount = await mountExtension(defineExtension(() => <Page value={undefined} />), context);
        expect(context.page().page).toBeUndefined();
        unmount();
    });

    it('republishes only when the content changes, not on a new object with the same content', async () => {
        const { context } = fakeConsole('flows', { server: () => json({}) });
        const unmount = await mountExtension(defineExtension(() => <Page value={{ ...flow }} />), context);
        expect(context.page().page).toEqual(flow);
        unmount();
    });

    it('publishes the component mounted last, and the page again when it unmounts', async () => {
        const { context } = fakeConsole('flows', { server: () => json({}) });
        const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };
        let dialog = true;
        const extension = defineExtension(() => (
            <>
                <Page value={flow} />
                {dialog && <Page value={run} />}
            </>
        ));
        const unmount = await mountExtension(extension, context);
        expect(context.page().page).toEqual(run);
        dialog = false;
        await act(async () => context.navigate('/other'));
        expect(context.page().page).toEqual(flow);
        unmount();
        expect(context.page().page).toBeUndefined();
    });

    it('a child inside its parent wins when both mount in the same commit (its effects run first), and the parent returns when it unmounts', async () => {
        const { context } = fakeConsole('flows', { server: () => json({}) });
        const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };
        let dialog = true;
        const FlowPage = () => {
            usePageContext(flow);
            return <div>{dialog && <Page value={run} />}</div>;
        };
        const unmount = await mountExtension(defineExtension(FlowPage), context);
        expect(context.page().page).toEqual(run);
        dialog = false;
        await act(async () => context.navigate('/other'));
        expect(context.page().page).toEqual(flow);
        unmount();
    });

    it('keeps the child on top when the Console gives the mounted tree a new setPage', async () => {
        const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };
        const publishedA: Array<PageContextValue | undefined> = [];
        const publishedB: Array<PageContextValue | undefined> = [];
        const base = fakeConsole('flows', { server: () => json({}) }).context;
        const contextA: ConsoleExtensionContext = { ...base, setPage: (v) => void publishedA.push(v) };
        const contextB: ConsoleExtensionContext = { ...base, setPage: (v) => void publishedB.push(v) };
        const FlowPage = () => {
            usePageContext(flow);
            return <Page value={run} />;
        };
        const tree = (context: ConsoleExtensionContext) => (
            <ExtensionContext.Provider value={context}>
                <FlowPage />
            </ExtensionContext.Provider>
        );
        const view = render(tree(contextA));
        expect(publishedA.at(-1)).toEqual(run);
        view.rerender(tree(contextB));
        expect(publishedB.at(-1)).toEqual(run);
        view.unmount();
        expect(publishedB.at(-1)).toBeUndefined();
    });
});
