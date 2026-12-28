// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { chooseOption } from '../testing';
import { fakeApi } from '../connections/testSupport';
import { SecretInput, secretEditPayload, type SecretEdit } from './SecretInput';

afterEach(cleanup);

function Harness({ isSet = false, secretRef, allowReference = false, api, onEdit }: {
  isSet?: boolean; secretRef?: string; allowReference?: boolean; api?: ReturnType<typeof fakeApi>['api']; onEdit?: (edit: SecretEdit | undefined) => void;
}) {
  const [value, setValue] = useState<SecretEdit | undefined>();
  return (
    <SecretInput label="Password" value={value} isSet={isSet} secretRef={secretRef} allowReference={allowReference} api={api}
      onChange={edit => { setValue(edit); onEdit?.(edit); }} />
  );
}

describe('SecretInput', () => {
  it('never renders a stored value: only dots, or "Not set"', () => {
    render(<Harness isSet />);
    expect(screen.getByText('••••••••')).toBeTruthy();
    expect(document.querySelector('input')).toBeNull();
    cleanup();
    render(<Harness />);
    expect(screen.getByText('Not set')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('Replace opens an empty password input, Cancel goes back', () => {
    const onEdit = vi.fn();
    render(<Harness isSet onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    const input = screen.getByLabelText('Password') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: 'hunter2' } });
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'set', value: 'hunter2' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onEdit).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByText('••••••••')).toBeTruthy();
  });

  it('Clear marks the secret to be cleared and Undo takes it back', () => {
    const onEdit = vi.fn();
    render(<Harness isSet onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'clear' });
    expect(screen.getByText('Will be cleared')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('••••••••')).toBeTruthy();
  });

  it('offers "Use a saved secret" only with allowReference, and sends { secretRef } for the pick', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/secrets': { items: [{ name: 'db-password', description: 'Main database' }, { name: 'smtp' }], total: 2 } });
    const onEdit = vi.fn();
    render(<Harness api={api} onEdit={onEdit} />);
    expect(screen.queryByRole('button', { name: 'Use a saved secret' })).toBeNull();
    cleanup();

    render(<Harness api={api} allowReference onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use a saved secret' }));
    await waitFor(() => expect(calls.some(c => c.path.startsWith('/api/v1/qcli/secrets'))).toBe(true));
    await chooseOption('Password', 'db-password');
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'ref', name: 'db-password' });
    expect(screen.getByText('Uses the saved secret db-password')).toBeTruthy();
    expect(secretEditPayload({ kind: 'ref', name: 'db-password' })).toEqual({ secretRef: 'db-password' });
  });

  it('shows the secret a stored value points at, never a value', () => {
    render(<Harness isSet secretRef="db-password" allowReference />);
    expect(screen.getByText('Uses the saved secret db-password')).toBeTruthy();
    expect(screen.queryByText('••••••••')).toBeNull();
  });

  it('turns an edit into what the server takes', () => {
    expect(secretEditPayload({ kind: 'set', value: 'x' })).toBe('x');
    expect(secretEditPayload({ kind: 'clear' })).toBeNull();
  });
});
