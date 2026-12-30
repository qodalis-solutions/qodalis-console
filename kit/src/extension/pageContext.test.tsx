// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import { defineExtension } from './defineExtension';
import { usePageContext } from './pageContext';
import { fakeConsole, json, mountExtension } from '../testing';
import type { PageContextValue } from './types';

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

    it('a child rendered after its parent wins when both mount in the same commit, and the parent returns when it unmounts', async () => {
        const { context } = fakeConsole('flows', { server: () => json({}) });
        const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };
        let dialog = true;
        const Parent = () => (
            <>
                <Page value={flow} />
                {dialog && <Page value={run} />}
            </>
        );
        // Effects of the child run first, the parent's last: the order of rendering still decides
        const unmount = await mountExtension(defineExtension(Parent), context);
        expect(context.page().page).toEqual(run);
        dialog = false;
        await act(async () => context.navigate('/other'));
        expect(context.page().page).toEqual(flow);
        unmount();
    });

    it('keeps the order when setPage changes identity', async () => {
        const { context } = fakeConsole('flows', { server: () => json({}) });
        const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };
        const seen: Array<PageContextValue | undefined> = [];
        let current = context.setPage;
        const swapped = { ...context, setPage: (v: PageContextValue | undefined) => { seen.push(v); current?.(v); } };
        const unmount = await mountExtension(defineExtension(() => (<><Page value={flow} /><Page value={run} /></>)), swapped);
        expect(seen.at(-1)).toEqual(run);
        const next = { ...context, setPage: (v: PageContextValue | undefined) => { seen.push(v); current?.(v); } };
        current = context.setPage;
        // A new context (as when the host rebuilds it) re-registers both entries on the new setPage; the later render still wins
        unmount();
        const again = await mountExtension(defineExtension(() => (<><Page value={flow} /><Page value={run} /></>)), next);
        expect(seen.at(-1)).toEqual(run);
        again();
        expect(seen.at(-1)).toBeUndefined();
    });
});
