import { useEffect, useState } from 'react';
import { useConsole } from './defineExtension';
import type { PageContextValue } from './types';

/** What one hook instance published now; `order` is taken while rendering, so a component rendered after another counts higher. */
class Entry {
    constructor(readonly order: number) {}
    value: PageContextValue | undefined;
    set(value: PageContextValue | undefined): void {
        this.value = value;
    }
}

/**
 * What each hook instance of a page published, per Console `setPage`: a dialog inside a page (a run over
 * its flow) publishes on top of the page, and the page's value is back when the dialog closes.
 */
let renders = 0;
const stacks = new WeakMap<object, Entry[]>();

function publish(setPage: (value: PageContextValue | undefined) => void, stack: Entry[]): void {
    // Effects of a child run before its parent's: the render order, not the effect order, says who is on top
    const top = [...stack].sort((a, b) => b.order - a.order).find((entry) => entry.value);
    setPage(top?.value);
}

/**
 * Tells the Console what the page shows (the flow, run, report or task that is selected): the assistant sends it as the
 * context of a message (`context.page()`). Publishes when the page mounts or the value changes (by content), clears it
 * when the page unmounts or the value is `undefined`; of several components publishing at once (a page and the dialog
 * on it) the one rendered last (the deepest, whatever the order of the effects) counts. On a Console without the assistant it does nothing.
 */
export function usePageContext(value: PageContextValue | undefined): void {
    const { setPage } = useConsole();
    const [entry] = useState(() => new Entry(++renders));
    // The effects depend on the content, so a new object with the same content does not publish again
    const key = value ? JSON.stringify(value) : '';
    useEffect(() => {
        if (!setPage) return;
        const stack = stacks.get(setPage) ?? [];
        stacks.set(setPage, stack);
        stack.push(entry);
        return () => {
            stack.splice(stack.indexOf(entry), 1);
            publish(setPage, stack);
        };
    }, [setPage, entry]);
    useEffect(() => {
        if (!setPage) return;
        entry.set(key ? (JSON.parse(key) as PageContextValue) : undefined);
        publish(setPage, stacks.get(setPage) ?? [entry]);
    }, [setPage, entry, key]);
}
