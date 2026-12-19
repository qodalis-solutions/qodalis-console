// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { defineExtension } from '../extension/defineExtension';
import { fakeConsole, json, mountExtension, type FakeServer } from '../testing';
import { useUserOptions } from './useUserOptions';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

function Probe() {
  const users = useUserOptions();
  const [text, setText] = useState('');
  return (
    <>
      <input aria-label="q" value={text} onChange={e => setText(e.target.value)} />
      <button onClick={() => users.onSearch(text)}>search</button>
      <output data-testid="out">{users.loading ? 'loading' : users.available ? users.options.map(o => `${o.value}<${o.description}>`).join('|') : 'off'}</output>
    </>
  );
}

async function mount(server: FakeServer) {
  const requests: string[] = [];
  const fake = fakeConsole('t', { server: (path, init) => { requests.push(path); return server(path, init); } });
  unmount = await mountExtension(defineExtension(Probe), fake.context);
  await act(async () => {});
  return requests;
}
const out = () => screen.getByTestId('out').textContent;

describe('useUserOptions', () => {
  it('lists the first page of users and searches on the server', async () => {
    const requests = await mount(path => json({ items: path.includes('q=ana') ? [{ name: 'ana', email: 'ana@x.io' }] : [{ name: 'ana', email: 'ana@x.io' }, { name: 'bo', email: 'bo@x.io' }], total: 2 }));
    expect(out()).toBe('ana<ana@x.io>|bo<bo@x.io>');
    fireEvent.change(screen.getByLabelText('q'), { target: { value: 'ana' } });
    await act(async () => fireEvent.click(screen.getByText('search')));
    expect(out()).toBe('ana<ana@x.io>');
    expect(requests.some(r => r.includes('/api/v1/qcli/users?page=1&size=50&q=ana'))).toBe(true);
  });

  it('narrows the whole list itself for a server that does not search', async () => {
    await mount(() => json([{ name: 'ana', email: 'a@x.io' }, { name: 'bo', email: 'bo@x.io' }]));
    fireEvent.change(screen.getByLabelText('q'), { target: { value: 'BO' } });
    await act(async () => fireEvent.click(screen.getByText('search')));
    expect(out()).toBe('bo<bo@x.io>');
  });

  it('is unavailable without the users plugin or the permission', async () => {
    await mount(() => json({ error: 'Not Found' }, 404));
    expect(out()).toBe('off');
    cleanup();
    unmount?.();
    await mount(() => json({ error: 'Forbidden' }, 403));
    expect(out()).toBe('off');
  });
});
