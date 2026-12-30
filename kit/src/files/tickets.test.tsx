// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { getTicket, resetTickets, ticketUrl, useFileUrl } from './tickets';
import { Thumbnail, scopeThumbnailCache } from './Thumbnail';
import { fakeFileServer, fakeTicket } from './fakeFileServer';
import { stubBrowser } from '../testing';
import type { FsEntry } from './types';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const asks = (server: ReturnType<typeof fakeFileServer>) => server.requests.filter(r => r.path === '/api/qd/fs/ticket').length;

describe('download tickets', () => {
  it('shares one request between callers and reuses the ticket until a minute is left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const server = fakeFileServer([], { tickets: true });
    const [a, b] = await Promise.all([getTicket(server.fetch), getTicket(server.fetch)]);
    expect(a).toBe(fakeTicket(1));
    expect(b).toBe(fakeTicket(1));
    expect(asks(server)).toBe(1);
    vi.setSystemTime(Date.now() + 200_000);
    expect(await getTicket(server.fetch)).toBe(fakeTicket(1));
    vi.setSystemTime(Date.now() + 50_000);
    expect(await getTicket(server.fetch)).toBe(fakeTicket(2));
    expect(asks(server)).toBe(2);
    resetTickets(server.fetch);
  });

  it('a ticket belongs to the person it was issued to: another user on the same page gets their own', async () => {
    const server = fakeFileServer([], { tickets: true });
    expect(await getTicket(server.fetch, false, 'alice')).toBe(fakeTicket(1));
    expect(await getTicket(server.fetch, false, 'alice')).toBe(fakeTicket(1));
    expect(await getTicket(server.fetch, false, 'bob')).toBe(fakeTicket(2));
    // Alice signing in again does not get the one that was issued to her before
    expect(await getTicket(server.fetch, false, 'alice')).toBe(fakeTicket(3));
  });

  it('renew drops the cached ticket', async () => {
    const server = fakeFileServer([], { tickets: true });
    await getTicket(server.fetch);
    expect(await getTicket(server.fetch, true)).toBe(fakeTicket(2));
  });

  it('remembers that an older server has no ticket route (404) and asks only once', async () => {
    const server = fakeFileServer([]);
    expect(await getTicket(server.fetch)).toBeNull();
    expect(await getTicket(server.fetch)).toBeNull();
    expect(asks(server)).toBe(1);
  });

  it('a failed call is null but not remembered', async () => {
    let calls = 0;
    const fetch = async () => { calls++; return calls === 1 ? new Response('x', { status: 500 }) : new Response(JSON.stringify({ ticket: 't', expiresIn: 300 }), { status: 200 }); };
    expect(await getTicket(fetch)).toBeNull();
    expect(await getTicket(fetch)).toBe('t');
  });

  it('builds the download URL with the path and the ticket encoded', () => {
    expect(ticketUrl('https://h', '/a b/é.png', 'x y')).toBe('https://h/api/qd/fs/download?path=%2Fa%20b%2F%C3%A9.png&inline=1&ticket=x%20y');
  });

  it('useFileUrl: undefined while asking, then the URL; null on an older server', async () => {
    const server = fakeFileServer([], { tickets: true });
    const seen: Array<string | null | undefined> = [];
    function Probe({ fetch }: { fetch: typeof server.fetch }) {
      const { url } = useFileUrl(fetch, '/x.png', { apiBase: 'https://h' });
      seen.push(url);
      return <p>{String(url)}</p>;
    }
    render(<Probe fetch={server.fetch} />);
    await waitFor(() => expect(screen.getByText(`https://h/api/qd/fs/download?path=%2Fx.png&inline=1&ticket=${fakeTicket(1)}`)).toBeTruthy());
    expect(seen[0]).toBeUndefined();
    cleanup();
    const old = fakeFileServer([]);
    render(<Probe fetch={old.fetch} />);
    await waitFor(() => expect(screen.getByText('null')).toBeTruthy());
  });
});

describe('Thumbnail cache', () => {
  it('is dropped (and its object URLs revoked) when another person is signed in', async () => {
    stubBrowser();
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const entry = { name: 'cat.png', path: '/cat.png', type: 'file', size: 100, mime: 'image/png', modified: '2026-01-01T00:00:00Z', etag: 'e1' } as FsEntry;
    const server = fakeFileServer([{ path: '/cat.png', type: 'file', content: new Uint8Array(100) }]);
    const first = render(<Thumbnail entry={entry} fetch={server.fetch} />);
    await waitFor(() => expect(first.container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/));
    first.unmount();
    expect(revoke).not.toHaveBeenCalled();
    scopeThumbnailCache('bob');
    expect(revoke).toHaveBeenCalled();
  });
});

describe('Thumbnail with tickets', () => {
  const entry: FsEntry = { name: 'cat.png', path: '/cat.png', type: 'file', size: 100, mime: 'image/png', modified: '2026-01-01T00:00:00Z', etag: 'e1' } as FsEntry;

  it('is a lazy <img> on the ticket URL and makes no download request itself', async () => {
    const server = fakeFileServer([{ path: '/cat.png', type: 'file', content: new Uint8Array(100) }], { tickets: true });
    const { container } = render(<Thumbnail entry={entry} fetch={server.fetch} />);
    await waitFor(() => expect(container.querySelector('img')).toBeTruthy());
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(`/api/qd/fs/download?path=%2Fcat.png&inline=1&ticket=${fakeTicket(1)}`);
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(server.requests.some(r => r.path === '/api/qd/fs/download')).toBe(false);
  });

  it('without tickets it loads the picture through fetch as before', async () => {
    stubBrowser();
    const server = fakeFileServer([{ path: '/cat.png', type: 'file', content: new Uint8Array(100) }]);
    const { container } = render(<Thumbnail entry={entry} fetch={server.fetch} />);
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/));
    expect(server.requests.some(r => r.path === '/api/qd/fs/download')).toBe(true);
  });
});
