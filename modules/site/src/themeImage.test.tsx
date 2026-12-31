// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { defineExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension, json } from '@qodalis/console-kit/testing';
import { ThemeImage } from './themeImage';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

const A = '/api/v1/qd/site/themes/a/files/cover.png';
const B = '/api/v1/qd/site/themes/b/files/cover.png';

/** Mounts a ThemeImage whose address the test changes with the buttons; returns the requests the Console made. */
async function mount(first: string, others: Record<string, string>) {
  const Harness = () => {
    const [address, setAddress] = useState(first);
    return (
      <div>
        <ThemeImage address={address} alt="cover" />
        {[first, ...Object.values(others)].map(a => <button key={a} onClick={() => setAddress(a)}>{`go ${a}`}</button>)}
      </div>
    );
  };
  const fake = fakeConsole('site', {
    server: path => {
      // `Response.blob()` gives Node's own Blob, which jsdom's FileReader refuses: answer with the page's Blob
      const res = new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } });
      return path.includes('/files/') ? Object.assign(res, { blob: async () => new Blob(['png'], { type: 'image/png' }) }) : json({}, 404);
    },
  });
  unmount = await mountExtension(defineExtension(Harness), fake.context);
  return fake;
}

const go = (address: string) => fireEvent.click(screen.getByRole('button', { name: `go ${address}` }));
const picture = () => screen.findByRole('img', { name: 'cover' }) as Promise<HTMLImageElement>;

describe('ThemeImage', () => {
  it('tries a picture again when its address comes back after another one (an address of this server)', async () => {
    const fake = await mount(A, { B });
    fireEvent.error(await picture());
    expect(await screen.findByText('No picture')).toBeTruthy();

    go(B);
    expect((await picture()).src.startsWith('data:')).toBe(true);
    expect(screen.queryByText('No picture')).toBeNull();

    const before = fake.state.requests.filter(r => r.path === A).length;
    go(A);
    await waitFor(() => expect(fake.state.requests.filter(r => r.path === A).length).toBe(before + 1));
    expect((await picture()).src.startsWith('data:')).toBe(true);
    expect(screen.queryByText('No picture')).toBeNull();
  });

  it('tries a picture again when its address comes back after another one (an https address, shown straight from there)', async () => {
    const urlA = 'https://store.example/a.png';
    const urlB = 'https://store.example/b.png';
    const fake = await mount(urlA, { urlB });
    fireEvent.error(await picture());
    expect(await screen.findByText('No picture')).toBeTruthy();

    go(urlB);
    expect((await picture()).src).toBe(urlB);

    go(urlA);
    expect((await picture()).src).toBe(urlA);
    expect(screen.queryByText('No picture')).toBeNull();
    expect(fake.state.requests).toHaveLength(0);
  });
});
