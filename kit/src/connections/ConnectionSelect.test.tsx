// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '../testing';
import { ConnectionSelect } from './ConnectionSelect';
import { POSTGRES, REDIS, SQLITE, connection, fakeApi } from './testSupport';

afterEach(cleanup);

const TYPES = [POSTGRES, SQLITE, REDIS];
const choices = [
  { name: 'main', type: 'postgres', kind: 'sql', isDefault: true, lastTest: { ok: true } },
  { name: 'reporting', type: 'postgres', kind: 'sql', isDefault: false, lastTest: { ok: false } },
];

function options(label: string): string[] {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  const list = screen.getByRole('listbox');
  return within(list).getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent ?? '');
}

function Harness({ api, ...rest }: { api: ReturnType<typeof fakeApi>['api'] } & Partial<React.ComponentProps<typeof ConnectionSelect>>) {
  const [value, setValue] = useState('');
  return (
    <>
      <ConnectionSelect api={api} kind="sql" label="Database" value={value} onChange={setValue} {...rest} />
      <output data-testid="value">{value || '(default)'}</output>
    </>
  );
}

describe('ConnectionSelect', () => {
  it('leaves out "Default" when the field must name a connection', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/connections/choices': choices, 'GET /api/v1/qcli/connections/types': TYPES });
    render(<Harness api={api} allowCreate={false} allowDefault={false} />);
    await waitFor(() => expect(calls.some(c => c.path.includes('/choices'))).toBe(true));
    await act(async () => {});
    expect(options('Database')).toEqual(['main', 'reporting']);
  });

  it('lists "Default (name)" first, then the connections; no None and no New without permission', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/connections/choices': choices, 'GET /api/v1/qcli/connections/types': TYPES });
    render(<Harness api={api} allowCreate={false} />);
    await waitFor(() => expect(calls.some(c => c.path.includes('/choices'))).toBe(true));
    await act(async () => {});
    expect(calls.find(c => c.path.includes('/choices'))?.path).toBe('/api/v1/qcli/connections/choices?kind=sql');
    expect(options('Database')).toEqual(['Default (main)', 'main', 'reporting']);
  });

  it('says "Default: none yet" when the kind has no default, offers None when optional and New connection with permission', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/connections/choices': [], 'GET /api/v1/qcli/connections/types': TYPES });
    render(<Harness api={api} optional allowCreate />);
    await act(async () => {});
    expect(options('Database')).toEqual(['Default: none yet', 'None', 'New connection…']);
  });

  it('words "None" as the plugin says when given a noneLabel', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/connections/choices': choices, 'GET /api/v1/qcli/connections/types': TYPES });
    render(<Harness api={api} optional noneLabel="None (in memory)" allowCreate={false} />);
    await act(async () => {});
    expect(options('Database')).toEqual(['Default (main)', 'None (in memory)', 'main', 'reporting']);
    await chooseOption('Database', 'None (in memory)');
    expect(screen.getByTestId('value').textContent).toBe('none');
  });

  it('shows the type name and the last test of each connection', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/connections/choices': choices, 'GET /api/v1/qcli/connections/types': TYPES });
    render(<Harness api={api} allowCreate={false} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole('combobox', { name: 'Database' }));
    const list = screen.getByRole('listbox').textContent ?? '';
    expect(list).toContain('PostgreSQL · Last test passed');
    expect(list).toContain('PostgreSQL · Last test failed');
  });

  it('picks "None" and the default as their values', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/connections/choices': choices, 'GET /api/v1/qcli/connections/types': TYPES });
    render(<Harness api={api} optional allowCreate={false} />);
    await act(async () => {});
    await chooseOption('Database', 'None');
    expect(screen.getByTestId('value').textContent).toBe('none');
    await chooseOption('Database', 'reporting');
    expect(screen.getByTestId('value').textContent).toBe('reporting');
    await chooseOption('Database', 'Default (main)');
    expect(screen.getByTestId('value').textContent).toBe('(default)');
  });

  it('creates a connection from the list and selects its name', async () => {
    let stored = [...choices];
    const created = connection({ name: 'analytics', isDefault: false, version: 1 });
    const { api, calls } = fakeApi({
      'GET /api/v1/qcli/connections/choices': () => stored,
      'GET /api/v1/qcli/connections/types': TYPES,
      'POST /api/v1/qcli/connections': () => { stored = [...stored, { name: 'analytics', type: 'sqlite', kind: 'sql', isDefault: false }]; return created; },
    });
    render(<Harness api={api} allowCreate />);
    await act(async () => {});
    await chooseOption('Database', 'New connection…');
    const first = await screen.findByRole('dialog');
    // Only SQL types are offered here (kind=sql)
    expect(within(first).queryByRole('button', { name: /Redis/ })).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: /SQLite/ }));
    // Step 2: the details of the chosen type
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText(/^File/);
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'analytics' } });
    fireEvent.change(within(dialog).getByLabelText(/^File/), { target: { value: 'a.db' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.getByTestId('value').textContent).toBe('analytics'));
    expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ name: 'analytics', type: 'sqlite', settings: { file: 'a.db' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
