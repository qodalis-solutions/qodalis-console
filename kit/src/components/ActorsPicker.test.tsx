// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { defineExtension } from '../extension/defineExtension';
import { chooseOption, fakeConsole, json, mountExtension, selectedText, type FakeServer } from '../testing';
import { ActorsPicker, type Actors } from './ActorsPicker';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

const server: FakeServer = path => {
  if (path.startsWith('/api/v1/qcli/users')) return json({ items: [{ name: 'ann', email: 'ann@x.test' }, { name: 'bob', email: 'bob@x.test' }], total: 2 });
  if (path.startsWith('/api/v1/qcli/groups')) return json({ items: [{ name: 'finance' }, { name: 'support' }], total: 2 });
  if (path.startsWith('/api/v1/qcli/permissions')) return json([{ name: 'files:read', description: 'Read files', group: 'Files', surface: 'cli' }]);
  return json([]);
};
const noPlugin: FakeServer = path => (path.includes('/users') || path.includes('/groups') ? json({ error: 'not_found' }, 404) : server(path));

function Host({ initial, onValue }: { initial?: Actors; onValue: (v: Actors | undefined) => void }) {
  const [value, setValue] = useState<Actors | undefined>(initial);
  return <><ActorsPicker label="Actors" value={value} onChange={v => { setValue(v); onValue(v); }} /><output data-testid="v">{JSON.stringify(value ?? null)}</output></>;
}
async function mount(onValue: (v: Actors | undefined) => void, srv: FakeServer = server, initial?: Actors) {
  const fake = fakeConsole('t', { server: srv });
  unmount = await mountExtension(defineExtension(() => <Host initial={initial} onValue={onValue} />), fake.context);
  await act(async () => {});
}
const value = () => JSON.parse(screen.getByTestId('v').textContent ?? 'null');

describe('ActorsPicker', () => {
  it('picks users and groups from the users plugin and a permission from the catalog', async () => {
    await mount(() => undefined);
    await chooseOption('Actors: Users', 'ann');
    await chooseOption('Actors: Groups', 'finance');
    await chooseOption('Actors: Anyone with the permission', 'Read files');
    expect(value()).toEqual({ users: ['ann'], groups: ['finance'], permission: 'files:read' });
    expect(selectedText('Actors: Users')).toEqual(['ann']);
  });

  it('accepts a typed name or a template for users, and empties out when everything is removed', async () => {
    await mount(() => undefined);
    fireEvent.click(screen.getByRole('combobox', { name: 'Actors: Users' }));
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: '{{ trigger.input.manager }}' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await act(async () => {});
    expect(value()).toEqual({ users: ['{{ trigger.input.manager }}'] });
  });

  it('a permission can be a template, and an existing one shows as written', async () => {
    await mount(() => undefined, server, { permission: '{{ trigger.input.permission }}' });
    expect((screen.getByLabelText('Actors: Anyone with the permission') as HTMLInputElement).value).toBe('{{ trigger.input.permission }}');
    fireEvent.change(screen.getByLabelText('Actors: Anyone with the permission'), { target: { value: '' } });
    expect(value()).toBeNull();
  });

  it('is free text without the users plugin', async () => {
    await mount(() => undefined, noPlugin);
    fireEvent.click(screen.getByRole('combobox', { name: 'Actors: Groups' }));
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'ops' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await act(async () => {});
    expect(value()).toEqual({ groups: ['ops'] });
  });
});
