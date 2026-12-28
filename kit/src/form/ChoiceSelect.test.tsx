// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { chooseOption } from '../testing';
import { fakeApi } from '../connections/testSupport';
import { ChoiceSelect } from './ChoiceSelect';

const SEARCH = /: Search…$/;

afterEach(() => { cleanup(); vi.useRealTimers(); });

const few = [{ value: 'admins', label: 'Administrators', description: 'Full access' }, { value: 'users' }];
const many = Array.from({ length: 25 }, (_, i) => ({ value: `ns-${i}`, label: `Namespace ${i}` }));

function One({ api, allowCustom, initial = '', onValue }: { api: ReturnType<typeof fakeApi>['api']; allowCustom?: boolean; initial?: string; onValue?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return <ChoiceSelect api={api} provider="groups" label="Group" allowCustom={allowCustom} value={value} onChange={v => { setValue(v); onValue?.(v); }} />;
}

describe('ChoiceSelect', () => {
  it('lists what the server offers for the provider, with its params, and picks one', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/choices/groups': few });
    const onValue = vi.fn();
    render(<ChoiceSelect api={api} provider="groups" params={{ kind: 'sql', all: true }} label="Group" value="" onChange={onValue} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].path).toBe('/api/v1/qcli/choices/groups?kind=sql&all=true');
    await chooseOption('Group', 'Administrators');
    expect(onValue).toHaveBeenCalledWith('admins');
  });

  it('accepts typed text only with allowCustom', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/choices/groups': few });
    const closed = vi.fn();
    render(<One api={api} onValue={closed} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
    await act(async () => {});
    // Nothing to type into: the list is all there is
    expect(screen.queryByRole('combobox', { name: SEARCH })).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    cleanup();

    const open = vi.fn();
    render(<One api={api} allowCustom onValue={open} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
    await act(async () => {});
    fireEvent.change(screen.getByRole('combobox', { name: SEARCH }), { target: { value: 'newcomers' } });
    fireEvent.click(screen.getByText(/Add/));
    expect(open).toHaveBeenCalledWith('newcomers');
  });

  it('filters in the browser up to 20 options and asks the server with q beyond that', async () => {
    const { api, calls } = fakeApi({
      'GET /api/v1/qcli/choices/cache-namespaces': (call) => (call.path.includes('q=ns-1') ? many.filter(m => m.value.startsWith('ns-1')) : many),
    });
    render(<ChoiceSelect api={api} provider="cache-namespaces" label="Namespace" value="" onChange={() => {}} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('combobox', { name: 'Namespace' }));
    fireEvent.change(screen.getByRole('combobox', { name: SEARCH }), { target: { value: 'ns-1' } });
    await act(async () => { vi.advanceTimersByTime(300); });
    vi.useRealTimers();
    await waitFor(() => expect(calls.at(-1)?.path).toBe('/api/v1/qcli/choices/cache-namespaces?q=ns-1'));
  });

  it('does not search the server for a short list', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/choices/groups': few });
    render(<One api={api} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
    expect(calls).toHaveLength(1);
  });

  it('chooses several values with `multiple`', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/choices/groups': { items: few } });
    const onChange = vi.fn();
    render(<ChoiceSelect multiple api={api} provider="groups" label="Groups" value={['users']} onChange={onChange} />);
    await act(async () => {});
    await chooseOption('Groups', 'Administrators');
    expect(onChange).toHaveBeenCalledWith(['users', 'admins']);
  });

  it('says so when the choices cannot be loaded', async () => {
    const { api } = fakeApi({});
    render(<One api={api} />);
    expect((await screen.findByRole('alert')).textContent).toContain('The choices could not be loaded.');
  });
});

beforeEach(() => cleanup());

describe('ChoiceSelect: the route', () => {
  it('asks /choices/{provider} first and, on a 404, the older config route once, then remembers which worked', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/config/choices/groups': few });
    const { rerender } = render(<ChoiceSelect api={api} provider="groups" label="Group" value="" onChange={() => {}} />);
    await waitFor(() => expect(calls.map(c => c.path)).toEqual(['/api/v1/qcli/choices/groups', '/api/v1/qcli/config/choices/groups']));
    rerender(<ChoiceSelect api={api} provider="groups" params={{ x: 1 }} label="Group" value="" onChange={() => {}} />);
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2].path).toBe('/api/v1/qcli/config/choices/groups?x=1');
  });

  it('does not try the old route when the new one answers an unknown provider with a body', async () => {
    const { api, calls } = fakeApi({ 'GET /api/v1/qcli/choices/nope': () => new Response(JSON.stringify({ error: 'x', code: 'unknown_choice_provider' }), { status: 404, headers: { 'content-type': 'application/json' } }) });
    render(<ChoiceSelect api={api} provider="nope" label="X" value="" onChange={() => {}} />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(calls).toHaveLength(1);
  });

  it('fallbackToText: an empty answer is a plain text input without an error', async () => {
    const { api } = fakeApi({ 'GET /api/v1/qcli/choices/secrets': { items: [], total: 0 } });
    const onChange = vi.fn();
    render(<ChoiceSelect api={api} provider="secrets" label="Secret" allowCustom fallbackToText value="" onChange={onChange} />);
    await waitFor(() => expect(screen.getByLabelText('Secret').tagName).toBe('INPUT'));
    const input = screen.getByLabelText('Secret');
    fireEvent.change(input, { target: { value: 'x' } });
    expect(onChange).toHaveBeenCalledWith('x');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
