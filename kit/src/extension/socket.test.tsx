// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { defineExtension, useOpenSocket } from './defineExtension';
import { openServerSocket, openSocket, socketUrl, SocketTicketError, WS_TICKET_PATH } from './socket';
import { fakeConsole, json, mountExtension, FakeSocket } from '../testing';
import type { ConsoleExtensionContext } from './types';

class RecordingSocket {
    static urls: string[] = [];
    constructor(readonly url: string) {
        RecordingSocket.urls.push(url);
    }
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    RecordingSocket.urls = [];
});

const contextWith = (fetch: ConsoleExtensionContext['fetch'], apiBase = 'https://host.example/prefix') => ({ fetch, apiBase });

describe('socketUrl', () => {
    it('makes http ws and https wss, with the params as the query', () => {
        expect(socketUrl('https://host.example/prefix', '/ws/v1/qcli/x', { a: 'b c', n: 3, skip: undefined, none: null, yes: true })).toBe(
            'wss://host.example/prefix/ws/v1/qcli/x?a=b+c&n=3&yes=true',
        );
        expect(socketUrl('http://localhost:8047', '/ws/a')).toBe('ws://localhost:8047/ws/a');
    });

    it('uses the page’s origin without an API base', () => {
        expect(socketUrl('', '/ws/a')).toBe(`ws://${window.location.host}/ws/a`);
    });
});

describe('openServerSocket', () => {
    it('asks a ticket over the Console’s fetch and sends it as ?ticket=', async () => {
        vi.stubGlobal('WebSocket', RecordingSocket);
        const fetch = vi.fn(async () => json({ ticket: 't/1' }));
        await openServerSocket(contextWith(fetch), '/ws/v1/qcli/docker/exec', { container: 'web' });
        expect(fetch).toHaveBeenCalledWith(WS_TICKET_PATH, expect.objectContaining({ method: 'POST', body: '{}', quiet: true }));
        expect(RecordingSocket.urls).toEqual(['wss://host.example/prefix/ws/v1/qcli/docker/exec?container=web&ticket=t%2F1']);
    });

    it('opens without a ticket on a server that has none (404, 405)', async () => {
        vi.stubGlobal('WebSocket', RecordingSocket);
        await openServerSocket(contextWith(async () => json({ error: 'not found' }, 404)), '/ws/a', { x: 1 });
        await openServerSocket(contextWith(async () => new Response('', { status: 405 })), '/ws/b');
        expect(RecordingSocket.urls).toEqual(['wss://host.example/prefix/ws/a?x=1', 'wss://host.example/prefix/ws/b']);
    });

    it('refuses when the ticket cannot be had: no token ever goes into the URL', async () => {
        vi.stubGlobal('WebSocket', RecordingSocket);
        await expect(openServerSocket(contextWith(async () => json({ error: 'session expired' }, 401)), '/ws/a')).rejects.toMatchObject({
            name: 'SocketTicketError',
            status: 401,
            message: 'session expired',
        });
        await expect(openServerSocket(contextWith(async () => new Response('boom', { status: 503 })), '/ws/a')).rejects.toBeInstanceOf(SocketTicketError);
        await expect(openServerSocket(contextWith(async () => { throw new TypeError('Failed to fetch'); }), '/ws/a')).rejects.toMatchObject({ status: 0 });
        await expect(openServerSocket(contextWith(async () => json({})), '/ws/a')).rejects.toThrow('no ticket');
        expect(RecordingSocket.urls).toEqual([]);
    });
});

describe('openSocket', () => {
    it('prefers the Console’s own openSocket', async () => {
        const own = vi.fn(async () => ({}) as WebSocket);
        const { context } = fakeConsole('x', { server: () => json({}) });
        await openSocket({ ...context, openSocket: own }, '/ws/a', { b: 1 });
        expect(own).toHaveBeenCalledWith('/ws/a', { b: 1 });
    });

    it('falls back to the kit’s implementation on Consoles without it', async () => {
        vi.stubGlobal('WebSocket', RecordingSocket);
        const { context } = fakeConsole('x', { server: () => json({ ticket: 'abc' }) });
        await openSocket({ ...context, openSocket: undefined, apiBase: 'http://h' }, '/ws/a');
        expect(RecordingSocket.urls).toEqual(['ws://h/ws/a?ticket=abc']);
    });
});

describe('useOpenSocket and the fake', () => {
    function Echo() {
        const open = useOpenSocket();
        const [text, setText] = useState('');
        useEffect(() => {
            let socket: WebSocket | undefined;
            void open('/ws/v1/qcli/echo', { name: 'a' }).then((ws) => {
                socket = ws;
                ws.onopen = () => ws.send(JSON.stringify({ type: 'stdin', data: 'hi' }));
                ws.onmessage = (e) => setText(String(e.data));
            });
            return () => socket?.close(1000);
        }, [open]);
        return <div>{text || 'waiting'}</div>;
    }

    it('records the sockets the page opens; the test plays the server', async () => {
        const fake = fakeConsole('echo', { server: () => json({}) });
        const unmount = await mountExtension(defineExtension(Echo), fake.context);
        await waitFor(() => expect(fake.state.sockets).toHaveLength(1));
        const socket = fake.state.sockets[0];
        expect(socket).toBeInstanceOf(FakeSocket);
        expect(socket.url).toBe('/ws/v1/qcli/echo?name=a');
        socket.open();
        expect(socket.messages()).toEqual([{ type: 'stdin', data: 'hi' }]);
        socket.receive('hello');
        expect(await screen.findByText('hello')).toBeTruthy();
        unmount();
        expect(socket.closeCode).toBe(1000);
    });

    it('emits server events to the listeners whose pattern matches', () => {
        const fake = fakeConsole('x', { server: () => json({}) });
        const seen: string[] = [];
        fake.context.onServerEvent('docker:*', (e) => seen.push(`prefix:${String(e.type)}`));
        const off = fake.context.onServerEvent('docker:operation', (e) => seen.push(`exact:${String(e.id)}`));
        fake.emit({ type: 'docker:operation', id: 'op1' });
        off();
        fake.emit({ type: 'docker:operation', id: 'op2' });
        fake.emit({ type: 'job:done' });
        expect(seen).toEqual(['prefix:docker:operation', 'exact:op1', 'prefix:docker:operation']);
    });

    it('answers confirm as told, and fails openSocket when asked', async () => {
        const fake = fakeConsole('x', { server: () => json({}), confirm: false, socketError: new Error('no ticket') });
        expect(await fake.context.confirm({ title: 'Sure?' })).toBe(false);
        await expect(fake.context.openSocket!('/ws/a')).rejects.toThrow('no ticket');
    });
});
