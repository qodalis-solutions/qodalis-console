import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { streamEvents, type StreamEvent } from './streamEvents';
import type { ConsoleExtensionContext } from './types';

const encoder = new TextEncoder();

/** A response whose body is the given chunks; `end` false keeps it open until the signal aborts. */
function sse(chunks: string[], init: { status?: number; end?: boolean; signal?: AbortSignal } = {}): Response {
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
            if (init.end !== false) controller.close();
            else init.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
    });
    return new Response(body, { status: init.status ?? 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const record = (seq: number, type: string, data: unknown) => `event: ${type}\nid: ${seq}\ndata: ${JSON.stringify(data)}\n\n`;

function setup(answers: Array<(init: RequestInit) => Response>) {
    const calls: Array<{ path: string; init: RequestInit }> = [];
    const context = {
        fetch: vi.fn(async (path: string, init: RequestInit = {}) => {
            calls.push({ path, init });
            const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
            return answer(init);
        }),
    } as unknown as ConsoleExtensionContext;
    return { context, calls };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('streamEvents', () => {
    it('parses records split across chunks and ignores comment lines', async () => {
        const { context } = setup([() => sse([': hello\n\nevent: delta\nid: 1\nda', 'ta: {"text":"a"}\n\n:ping\n\n', record(2, 'done', { ok: true })])]);
        const events: StreamEvent[] = [];
        const abort = new AbortController();
        const run = streamEvents(context, '/api/v1/qd/ai/turns/t1/events', { signal: abort.signal, onEvent: (e) => events.push(e) });
        await vi.advanceTimersByTimeAsync(0);
        abort.abort();
        await run;
        expect(events).toEqual([
            { seq: 1, type: 'delta', data: { text: 'a' } },
            { seq: 2, type: 'done', data: { ok: true } },
        ]);
    });

    it('handles CRLF line ends', async () => {
        const { context } = setup([() => sse(['event: a\r\nid: 1\r\ndata: {"n":1}\r\n\r\n'])]);
        const events: StreamEvent[] = [];
        const abort = new AbortController();
        const run = streamEvents(context, '/p', { signal: abort.signal, onEvent: (e) => events.push(e) });
        await vi.advanceTimersByTimeAsync(0);
        abort.abort();
        await run;
        expect(events).toEqual([{ seq: 1, type: 'a', data: { n: 1 } }]);
    });

    it('reconnects with after=<last seq> when the connection drops, and delivers no event twice', async () => {
        const { context, calls } = setup([
            () => sse([record(1, 'a', 1), record(2, 'b', 2)]),
            // The server repeats seq 2 (resume is inclusive of nothing, but a duplicate must still be dropped)
            () => sse([record(2, 'b', 2), record(3, 'c', 3)]),
        ]);
        const events: StreamEvent[] = [];
        const states: string[] = [];
        const abort = new AbortController();
        const run = streamEvents(context, '/p?x=1', { signal: abort.signal, onEvent: (e) => events.push(e), onState: (s) => states.push(s) });
        await vi.advanceTimersByTimeAsync(10_000);
        abort.abort();
        await run;
        expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
        expect(calls[0].path).toBe('/p?x=1');
        expect(calls[1].path).toBe('/p?x=1&after=2');
        expect(states).toContain('retrying');
        expect(states[0]).toBe('open');
    });

    it('starts after the given seq and sends the headers of an event stream', async () => {
        const { context, calls } = setup([(init) => sse([], { end: false, signal: init.signal as AbortSignal })]);
        const abort = new AbortController();
        const run = streamEvents(context, '/p', { after: 7, signal: abort.signal, onEvent: () => {} });
        await vi.advanceTimersByTimeAsync(0);
        expect(calls[0].path).toBe('/p?after=7');
        expect(new Headers(calls[0].init.headers).get('Accept')).toBe('text/event-stream');
        abort.abort();
        await run;
    });

    it('stops on abort without retrying', async () => {
        const { context, calls } = setup([(init) => sse([record(1, 'a', 1)], { end: false, signal: init.signal as AbortSignal })]);
        const abort = new AbortController();
        const run = streamEvents(context, '/p', { signal: abort.signal, onEvent: () => {} });
        await vi.advanceTimersByTimeAsync(0);
        abort.abort();
        await run;
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(1);
    });

    it.each([401, 403, 404])('stops on %i without retrying', async (status) => {
        const { context, calls } = setup([() => new Response('{}', { status })]);
        const abort = new AbortController();
        await streamEvents(context, '/p', { signal: abort.signal, onEvent: () => {} });
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(1);
    });

    it('retries after a server error', async () => {
        const { context, calls } = setup([() => new Response('{}', { status: 502 }), (init) => sse([record(1, 'a', 1)], { end: false, signal: init.signal as AbortSignal })]);
        const events: StreamEvent[] = [];
        const abort = new AbortController();
        const run = streamEvents(context, '/p', { signal: abort.signal, onEvent: (e) => events.push(e) });
        await vi.advanceTimersByTimeAsync(10_000);
        abort.abort();
        await run;
        expect(calls.length).toBeGreaterThanOrEqual(2);
        expect(events).toHaveLength(1);
    });
});
