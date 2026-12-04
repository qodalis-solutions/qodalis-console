import { responseErrorText } from '../components/errorText';
import type { ConsoleExtensionContext, SocketParams } from './types';

/** Where the Console asks for a single-use WebSocket ticket (servers with the users plugin). */
export const WS_TICKET_PATH = '/api/v1/qcli/sessions/ws-ticket';

/** The ticket request failed: the server is down, or refused it (`status`, 0 when it could not be reached). */
export class SocketTicketError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = 'SocketTicketError';
    }
}

/**
 * `ws(s)://` URL of a server path: `apiBase` (`https://host/prefix`, or empty for the page's own origin) with `http`
 * made `ws`, and `params` as the query (undefined values left out).
 */
export function socketUrl(apiBase: string, path: string, params: SocketParams = {}): string {
    const origin = apiBase || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    const url = new URL(`${origin.replace(/\/$/, '')}${path.startsWith('/') ? '' : '/'}${path}`);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url.toString();
}

/**
 * Opens a WebSocket to a server path the way the Console opens its own: a single-use ticket first
 * (`POST /api/v1/qcli/sessions/ws-ticket` over the context's `fetch`, so with the Console's session), sent as
 * `?ticket=`. A server without tickets (404/405: no users plugin, nothing protected) gets the socket without one; the
 * Console's token never goes into the URL. Resolves with the socket as soon as it is created: attach the handlers
 * then (the `open` event comes later). Rejects with {@link SocketTicketError} when the ticket cannot be had (401: the
 * session ended; 5xx or no answer: the server is failing).
 */
export async function openServerSocket(
    context: Pick<ConsoleExtensionContext, 'fetch' | 'apiBase'>,
    path: string,
    params: SocketParams = {},
): Promise<WebSocket> {
    let res: Response;
    try {
        res = await context.fetch(WS_TICKET_PATH, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }, quiet: true });
    } catch (err) {
        throw new SocketTicketError(0, err instanceof Error ? err.message : String(err));
    }
    let ticket: string | undefined;
    if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as { ticket?: unknown };
        if (typeof body.ticket !== 'string') throw new SocketTicketError(res.status, 'The ticket response has no ticket');
        ticket = body.ticket;
    } else if (res.status !== 404 && res.status !== 405) {
        throw new SocketTicketError(res.status, responseErrorText(res.status, res.statusText, await res.text().catch(() => '')));
    }
    return new WebSocket(socketUrl(context.apiBase, path, ticket ? { ...params, ticket } : params));
}

/**
 * Opens a ticketed WebSocket with the context: the Console's own `openSocket` when it has one (and in tests, the
 * fake's), the kit's {@link openServerSocket} otherwise (every Console version).
 */
export function openSocket(context: ConsoleExtensionContext, path: string, params: SocketParams = {}): Promise<WebSocket> {
    return context.openSocket ? context.openSocket(path, params) : openServerSocket(context, path, params);
}
