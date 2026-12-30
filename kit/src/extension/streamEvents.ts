import type { ConsoleExtensionContext } from './types';

/** One record of an event stream: `seq` is its `id:`, `type` its `event:`, `data` its parsed `data:`. */
export interface StreamEvent {
    seq: number;
    type: string;
    data: unknown;
}

/** The wait before a dropped connection is opened again (it grows to {@link MAX_RETRY_MS}). */
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 15_000;
/** Answers that end the stream for good: the person may not read it, or it no longer exists. */
const FINAL_STATUSES = new Set([401, 403, 404]);

const aborted = (signal: AbortSignal) => signal.aborted;

/** Resolves after `ms`, or at once when the signal aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener('abort', done);
    });
}

/** Splits the text read so far into whole records (blank-line separated) and the rest. */
function takeRecords(buffer: string): { records: string[]; rest: string } {
    const parts = buffer.replace(/\r\n?/g, '\n').split('\n\n');
    return { records: parts.slice(0, -1), rest: parts[parts.length - 1] };
}

function parseRecord(text: string): StreamEvent | undefined {
    let type = 'message';
    let seq: number | undefined;
    const data: string[] = [];
    for (const line of text.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') type = value;
        else if (field === 'id') seq = Number(value);
        else if (field === 'data') data.push(value);
    }
    if (seq === undefined || !Number.isFinite(seq) || data.length === 0) return undefined;
    try {
        return { seq, type, data: JSON.parse(data.join('\n')) };
    } catch {
        return undefined;
    }
}

function withAfter(path: string, after: number | undefined): string {
    if (after === undefined) return path;
    return `${path}${path.includes('?') ? '&' : '?'}after=${after}`;
}

/**
 * Reads a server event stream (SSE over `fetch`: records with `event:`, `id:` (the `seq`) and `data:` (JSON), comment
 * lines ignored) until `signal` aborts. When the connection drops it opens it again with `after=<last seq>` and never
 * delivers a `seq` twice; a 401, 403 or 404 ends it at once. The promise resolves when the stream has ended.
 */
export async function streamEvents(
    context: ConsoleExtensionContext,
    path: string,
    options: { after?: number; signal: AbortSignal; onEvent(e: StreamEvent): void; onState?(s: 'open' | 'retrying'): void },
): Promise<void> {
    const { signal, onEvent, onState } = options;
    let last = options.after;
    let wait = FIRST_RETRY_MS;
    while (!aborted(signal)) {
        try {
            const res = await context.fetch(withAfter(path, last), { headers: { Accept: 'text/event-stream' }, signal });
            if (FINAL_STATUSES.has(res.status)) return;
            if (!res.ok || !res.body) throw new Error(`The stream answered ${res.status}`);
            onState?.('open');
            wait = FIRST_RETRY_MS;
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            // An abort ends a read that waits for the next chunk
            const stop = () => void reader.cancel().catch(() => {});
            signal.addEventListener('abort', stop, { once: true });
            let buffer = '';
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const { records, rest } = takeRecords(buffer);
                buffer = rest;
                for (const text of records) {
                    const event = parseRecord(text);
                    if (!event || (last !== undefined && event.seq <= last)) continue;
                    last = event.seq;
                    onEvent(event);
                }
            }
            signal.removeEventListener('abort', stop);
        } catch {
            if (aborted(signal)) return;
        }
        if (aborted(signal)) return;
        onState?.('retrying');
        await pause(wait, signal);
        wait = Math.min(wait * 2, MAX_RETRY_MS);
    }
}
