// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConnectionDialog, type ConnectionDialogThen } from './ConnectionDialog';
import { POSTGRES, REDIS, SQLITE, fakeApi } from './testSupport';
import type { ConnectionChoice, ConnectionType } from './types';

afterEach(cleanup);

const BASE = '/api/v1/qcli/connections';
const MAIN: ConnectionChoice = { name: 'main', type: 'postgres', kind: 'sql', description: 'The main database', isDefault: true, lastTest: { ok: true } };
const CACHE: ConnectionChoice = { name: 'cache-db', type: 'redis', kind: 'redis', isDefault: false, lastTest: { ok: false } };
const TYPES: ConnectionType[] = [POSTGRES, SQLITE, REDIS];

/** A host with one last step of its own, the way a page would use the dialog; its typed text lives in the host. */
function Host({ api, step, allowCreate = true, types, onClose = () => {}, onSaved }: {
  api: ReturnType<typeof fakeApi>['api'];
  step?: Partial<ConnectionDialogThen>;
  allowCreate?: boolean;
  types?: readonly string[];
  onClose?: () => void;
  onSaved?: () => void;
}) {
  const [label, setLabel] = useState('');
  const then: ConnectionDialogThen = {
    title: 'Name it',
    render: (connection, controls) => (
      <div>
        <p data-testid="chosen">{connection.name}</p>
        <label>Label<input value={label} onChange={e => setLabel(e.target.value)} aria-label="Label" /></label>
        {controls.saving && <p>saving</p>}
      </div>
    ),
    isValid: label.trim() !== '',
    invalidReason: 'Type a label',
    isDirty: label !== '',
    submit: connection => { submitSpy(connection, label); },
    ...step,
  };
  return <ConnectionDialog api={api} allowCreate={allowCreate} types={types} title="Add thing" then={then} onSaved={onSaved ?? (() => {})} onClose={onClose} />;
}
const submitSpy = vi.fn();

function setup(routes: Record<string, unknown> = {}, props: Partial<React.ComponentProps<typeof Host>> = {}) {
  submitSpy.mockReset();
  const server = fakeApi({ [`GET ${BASE}/types`]: TYPES, [`GET ${BASE}/choices`]: [MAIN, CACHE], ...routes });
  const onClose = vi.fn();
  render(<Host api={server.api} onClose={onClose} {...props} />);
  return { ...server, onClose };
}
const finish = () => screen.getByRole('button', { name: 'Finish' }) as HTMLButtonElement;
const steps = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem').map(li => li.textContent?.replace(/^\d+\s*/, ''));
const current = () => screen.getByRole('list', { name: 'Steps' }).querySelector('[aria-current="step"]')?.textContent?.replace(/^\d+\s*/, '');

describe('ConnectionDialog with a step of the host', () => {
  it('opens on "Use a connection": the usable connections as cards, with what is known of each', async () => {
    setup();
    const cards = await screen.findByRole('group', { name: 'Connections' });
    const main = within(cards).getByRole('button', { name: /main/ });
    expect(main.textContent).toContain('PostgreSQL');
    expect(main.textContent).toContain('The main database');
    expect(main.textContent).toContain('Default');
    expect(main.textContent).toContain('Last test passed');
    expect(main.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(within(cards).getByRole('button', { name: /cache-db/ }).textContent).toContain('Last test failed');
    expect(within(cards).getByRole('button', { name: /New connection/ })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Add thing' })).toBeTruthy();
  });

  it('asks only for the connections the given types can open', async () => {
    const { calls } = setup({}, { types: ['postgres', 'redis'] });
    await screen.findByRole('group', { name: 'Connections' });
    expect(new URL(calls.find(c => c.path.startsWith(`${BASE}/choices`))!.path, 'http://x').searchParams.get('types')).toBe('postgres,redis');
  });

  it('shows the steps by name and marks the current one', async () => {
    setup();
    await screen.findByRole('group', { name: 'Connections' });
    expect(steps()).toEqual(['Use a connection', 'Name it']);
    expect(current()).toBe('Use a connection');
    fireEvent.click(screen.getByRole('button', { name: /cache-db/ }));
    await screen.findByTestId('chosen');
    expect(current()).toBe('Name it');
  });

  it('searches the connections when there are more than eight', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...MAIN, name: `db-${i}`, isDefault: i === 0, description: i === 4 ? 'the reporting copy' : undefined }));
    setup({ [`GET ${BASE}/choices`]: many });
    const search = await screen.findByRole('searchbox', { name: 'Search connections' });
    fireEvent.change(search, { target: { value: 'reporting' } });
    const cards = screen.getByRole('group', { name: 'Connections' });
    expect(within(cards).getAllByRole('button').map(b => b.textContent)).toEqual([expect.stringContaining('db-4'), expect.stringContaining('New connection')]);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No connection matches “zzz”.')).toBeTruthy();
  });

  it('has no search box with eight or fewer', async () => {
    setup();
    await screen.findByRole('group', { name: 'Connections' });
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('moves focus to the first card of the first step and to the first field of the host\'s step', async () => {
    setup();
    const first = await screen.findByRole('button', { name: /main/ });
    await waitFor(() => expect(document.activeElement).toBe(first));
    fireEvent.click(first);
    const label = await screen.findByLabelText('Label');
    await waitFor(() => expect(document.activeElement).toBe(label));
  });

  it('gives the chosen connection to the step, disables Finish with the reason while it is invalid, and finishes with it', async () => {
    const { onClose } = setup();
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    expect(screen.getByTestId('chosen').textContent).toBe('main');
    expect(finish().disabled).toBe(true);
    expect(screen.getByText('Type a label')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'mine' } });
    await waitFor(() => expect(finish().disabled).toBe(false));
    expect(screen.queryByText('Type a label')).toBeNull();
    fireEvent.click(finish());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(submitSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'main', type: 'postgres' }), 'mine');
  });

  it('uses the label the step asks for on its button', async () => {
    setup({}, { step: { finishLabel: 'Add it' } });
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    expect(screen.getByRole('button', { name: 'Add it' })).toBeTruthy();
  });

  it('stays open and says why when the step\'s submit fails, and when it answers false', async () => {
    const { onClose } = setup({}, { step: { submit: () => { throw new Error('The server said no'); }, isValid: true } });
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    fireEvent.click(finish());
    expect((await screen.findByRole('alert')).textContent).toContain('The server said no');
    expect(onClose).not.toHaveBeenCalled();
    cleanup();
    const second = setup({}, { step: { submit: () => false, isValid: true } });
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    fireEvent.click(finish());
    await act(async () => {});
    expect(second.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Finish' })).toBeTruthy();
  });

  it('Back returns to the connections and keeps what the step has', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'kept' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    expect((screen.getByLabelText('Label') as HTMLInputElement).value).toBe('kept');
  });

  it('asks before discarding on Escape once the step has something typed, and not before', async () => {
    const { onClose } = setup();
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Add thing' }), { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    cleanup();
    const second = setup();
    fireEvent.click(await screen.findByRole('button', { name: /main/ }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'typed' } });
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Add thing' }), { key: 'Escape' });
    expect(await screen.findByRole('dialog', { name: 'Discard what you typed?' })).toBeTruthy();
    expect(second.onClose).not.toHaveBeenCalled();
  });

  describe('a new connection', () => {
    it('goes through the types the dialog was given, the details and Create, then to the step with the created connection', async () => {
      const { calls } = setup({
        [`GET ${BASE}/choices`]: [CACHE],
        [`POST ${BASE}`]: (call: { body?: unknown }) => ({ ...(call.body as object), kind: 'sql', secrets: {}, isDefault: false, origin: 'stored', version: 1 }),
      }, { types: ['postgres', 'sqlite'] });
      fireEvent.click(await screen.findByRole('button', { name: /New connection/ }));
      expect(steps()).toEqual(['Use a connection', 'Connection type', 'Details', 'Name it']);
      expect(current()).toBe('Connection type');
      // only what the host can open: no Redis
      expect(screen.queryByRole('button', { name: /Redis/ })).toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: /SQLite/ }));
      await act(async () => {});
      expect(current()).toBe('Details');
      fireEvent.change(screen.getByLabelText(/^File/), { target: { value: '/tmp/x.db' } });
      const create = screen.getByRole('button', { name: 'Create and continue' }) as HTMLButtonElement;
      await waitFor(() => expect(create.disabled).toBe(false));
      fireEvent.click(create);
      await screen.findByTestId('chosen');
      expect(screen.getByTestId('chosen').textContent).toBe('sqlite-x');
      const post = calls.find(c => c.method === 'POST')!;
      expect(post.body).toMatchObject({ type: 'sqlite', name: 'sqlite-x', settings: { file: '/tmp/x.db' } });
      expect(current()).toBe('Name it');
    });

    it('Back keeps what was typed in every step', async () => {
      setup({ [`GET ${BASE}/choices`]: [MAIN] }, { types: ['postgres', 'sqlite'] });
      // step 1 -> new connection -> type -> details with a value
      fireEvent.click(await screen.findByRole('button', { name: /New connection/ }));
      fireEvent.click(await screen.findByRole('button', { name: /SQLite/ }));
      await act(async () => {});
      fireEvent.change(screen.getByLabelText(/^File/), { target: { value: '/data/keep.db' } });
      // back to the types and on again: the value is still there
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      fireEvent.click(await screen.findByRole('button', { name: /SQLite/ }));
      await act(async () => {});
      expect((screen.getByLabelText(/^File/) as HTMLInputElement).value).toBe('/data/keep.db');
      // back to the connections: nothing is asked again, the list is as it was
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
      expect(await screen.findByRole('group', { name: 'Connections' })).toBeTruthy();
    });

    it('with no usable connection it starts at the types', async () => {
      setup({ [`GET ${BASE}/choices`]: [] }, { types: ['postgres', 'sqlite'] });
      expect(await screen.findByText('What do you want to connect to?')).toBeTruthy();
      expect(steps()).toEqual(['Connection type', 'Details', 'Name it']);
      expect(screen.queryByRole('group', { name: 'Connections' })).toBeNull();
    });

    it('goes straight to the details when only one type can be opened', async () => {
      setup({ [`GET ${BASE}/choices`]: [] }, { types: ['sqlite'] });
      expect(await screen.findByLabelText(/^File/)).toBeTruthy();
    });
  });

  describe('without connections:write', () => {
    it('offers only the existing connections and says who can add one', async () => {
      setup({}, { allowCreate: false });
      const cards = await screen.findByRole('group', { name: 'Connections' });
      expect(within(cards).queryByRole('button', { name: /New connection/ })).toBeNull();
      expect(within(cards).getAllByRole('button')).toHaveLength(2);
      expect(screen.getByText(/connections:write/).textContent).toContain('Ask someone who holds connections:write');
    });

    it('with no usable connection it says so and has nothing to pick', async () => {
      setup({ [`GET ${BASE}/choices`]: [] }, { allowCreate: false });
      expect(await screen.findByText('No connection can be used here yet.')).toBeTruthy();
      expect(screen.getByText(/connections:write/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /New connection/ })).toBeNull();
    });
  });
});

describe('ConnectionDialog without a step of the host', () => {
  it('is the dialog it was: the types first, no steps list, no first step', async () => {
    const server = fakeApi({ [`GET ${BASE}/types`]: TYPES, [`GET ${BASE}/choices`]: [MAIN] });
    render(<ConnectionDialog api={server.api} onSaved={() => {}} onClose={() => {}} />);
    expect(await screen.findByText('What do you want to connect to?')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Connections' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /SQLite/ }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });
});
