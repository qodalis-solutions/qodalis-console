// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConnectionDialog } from './ConnectionDialog';
import { POSTGRES, connection, fakeApi } from './testSupport';
import type { ConnectionType } from './types';

afterEach(cleanup);

const BASE = '/api/v1/qcli/connections';
const HINT = 'The address changed, so enter this again.';
// The server marks what decides where the connection goes with `endpoint: true`
const TYPE: ConnectionType = {
  ...POSTGRES,
  fields: POSTGRES.fields.map(f => (['host', 'port', 'ssl'].includes(f.key) ? { ...f, endpoint: true } : f)),
};

const save = () => screen.getByRole('button', { name: /^(Create|Save)$/ }) as HTMLButtonElement;
const testButton = () => screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement;
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

async function edit(routes: Record<string, unknown> = {}) {
  const server = fakeApi({ [`GET ${BASE}/types`]: [TYPE], [`GET ${BASE}/choices`]: [], ...routes });
  const onSaved = vi.fn();
  render(<ConnectionDialog api={server.api} connection={connection()} onSaved={onSaved} onClose={() => {}} />);
  await screen.findByLabelText(/^Host/);
  await act(async () => {});
  return { ...server, onSaved };
}

describe('ConnectionDialog: a changed address asks for the credentials again', () => {
  it('keeps the stored password while only other fields change', async () => {
    await edit();
    fireEvent.change(field(/^Database/), { target: { value: 'other' } });
    expect(screen.queryByText(HINT)).toBeNull();
    expect(screen.getByText('••••••••')).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it('asks for the password again as soon as an endpoint field changes, and blocks Save and Test until it is entered', async () => {
    const { calls } = await edit({ [`PUT ${BASE}/main`]: connection({ version: 4 }), [`POST ${BASE}/test`]: { ok: true } });
    fireEvent.change(field(/^Host/), { target: { value: 'db2.local' } });
    expect(screen.getByText(HINT)).toBeTruthy();
    expect(screen.queryByText('••••••••')).toBeNull();
    expect(save().disabled).toBe(true);
    expect(testButton().disabled).toBe(true);
    fireEvent.change(field(/^Password/), { target: { value: 'new-secret' } });
    expect(save().disabled).toBe(false);
    expect(testButton().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(calls.find(c => c.method === 'PUT')?.body).toMatchObject({ settings: { host: 'db2.local', password: 'new-secret' } });
  });

  it('goes back to "keep stored" when the field returns to its stored value', async () => {
    await edit();
    fireEvent.change(field(/^Host/), { target: { value: 'db2.local' } });
    fireEvent.change(field(/^Password/), { target: { value: 'typed' } });
    fireEvent.change(field(/^Host/), { target: { value: 'db.local' } });
    expect(screen.queryByText(HINT)).toBeNull();
    expect(screen.getByText('••••••••')).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it('still shows the server\'s refusal on the field', async () => {
    const refusal = new Response(JSON.stringify({ error: 'invalid', message: 'Invalid.', fields: { password: 'enter it again: the address changed' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    await edit({ [`PUT ${BASE}/main`]: refusal });
    fireEvent.change(field(/^Host/), { target: { value: 'db2.local' } });
    fireEvent.change(field(/^Password/), { target: { value: 'x' } });
    fireEvent.click(save());
    await screen.findByText(/enter it again: the address changed/);
  });

  it('shows a refused field that has no input as a message of the dialog, next to the ones under their fields', async () => {
    const refusal = new Response(JSON.stringify({ error: 'invalid', code: 'invalid', fields: { password: 'enter it again: the address changed', stray: 'is not a field of this request' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    await edit({ [`PUT ${BASE}/main`]: refusal });
    fireEvent.change(field(/^Host/), { target: { value: 'db2.local' } });
    fireEvent.change(field(/^Password/), { target: { value: 'x' } });
    fireEvent.click(save());
    await screen.findByText(/enter it again: the address changed/);
    expect((await screen.findAllByRole('alert')).map(a => a.textContent).join(' ')).toContain('stray: is not a field of this request');
  });
});
