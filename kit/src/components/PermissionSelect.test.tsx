// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { defineExtension } from '../extension/defineExtension';
import { PermissionMultiSelectField, PermissionSelectField } from '../form/PermissionField';
import { required } from '../form/rules';
import { useForm } from '../form/useForm';
import { chooseOption, chooseOptions, closeSelect, fakeConsole, json, mountExtension, selectedText, type FakeServer } from '../testing';
import { isPermissionName } from './permissionName';
import { PermissionMultiSelect, PermissionSelect } from './PermissionSelect';

const CATALOG = [
  { name: 'files:read', description: 'List and read files', group: 'Files', surface: 'cli' },
  { name: 'files:write', description: 'Upload and delete files', group: 'Files', surface: 'cli' },
  { name: 'jobs:read', description: 'See jobs and their runs', group: 'Jobs', surface: 'cli' },
];

let unmount: (() => void) | undefined;
let requests: () => number;

afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

async function mount(ui: () => JSX.Element, server: FakeServer = () => json(CATALOG)) {
  const fake = fakeConsole('t', { server });
  unmount = await mountExtension(defineExtension(ui), fake.context);
  requests = () => fake.state.requests.filter(r => r.path.includes('/permissions')).length;
  await act(async () => {});
}

const notFound: FakeServer = () => json({ error: 'Not Found' }, 404);

function Single({ initial = null, onValue }: { initial?: string | null; onValue?: (v: string) => void }) {
  const [value, setValue] = useState<string | null>(initial);
  onValue?.(value ?? '');
  return <PermissionSelect label="Permission" value={value} onChange={v => setValue(v || null)} />;
}
function Multi({ initial = [] as string[] }) {
  const [value, setValue] = useState<string[]>(initial);
  return (
    <>
      <PermissionMultiSelect label="Permissions" value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
}
const value = () => JSON.parse(screen.getByTestId('value').textContent ?? '[]');
const open = (name: string) => fireEvent.click(screen.getAllByRole('combobox', { name }).find(e => e.getAttribute('aria-haspopup') === 'listbox') as HTMLElement);
const search = (name: string, text: string) => fireEvent.change(screen.getByRole('combobox', { name: `${name}: Search…` }), { target: { value: text } });
const optionLabels = () => screen.getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent);

describe('isPermissionName', () => {
  it('takes lower case names with . _ : - and wildcards only on request', () => {
    expect(['files:read', 'a', 'jobs.run-now', 'x_y:z'].every(n => isPermissionName(n))).toBe(true);
    expect(['', 'Files:read', ':a', 'a b', 'a*', '*', 'jobs:*'].some(n => isPermissionName(n))).toBe(false);
    expect(isPermissionName('*', true) && isPermissionName('jobs:*', true) && !isPermissionName('jo*bs', true)).toBe(true);
  });
});

describe('PermissionSelect / PermissionMultiSelect', () => {
  it('groups the catalog, shows the description with the name in monospace under it', async () => {
    await mount(() => <Multi />);
    open('Permissions');
    expect(screen.getAllByRole('group').map(g => document.getElementById(g.getAttribute('aria-labelledby') as string)?.textContent)).toEqual(['Files', 'Jobs']);
    expect(optionLabels()).toEqual(['List and read files', 'Upload and delete files', 'See jobs and their runs']);
    const name = screen.getByText('files:read');
    expect(name.className).toContain('font-mono');
  });

  it('searches by name and by description', async () => {
    await mount(() => <Multi />);
    open('Permissions');
    search('Permissions', 'jobs:re');
    // The typed text is also offered as a new value (last row)
    expect(optionLabels()).toEqual(['See jobs and their runs', 'Add “jobs:re”']);
    search('Permissions', 'upload');
    expect(optionLabels()).toEqual(['Upload and delete files', 'Add “upload”']);
  });

  it('picks several, and a single permission with clear', async () => {
    await mount(() => <><Multi /><Single /></>);
    await chooseOptions('Permissions', ['List and read files', 'See jobs and their runs']);
    expect(value()).toEqual(['files:read', 'jobs:read']);
    await chooseOption('Permission', 'Upload and delete files');
    expect(selectedText('Permission')).toEqual(['Upload and delete files']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(selectedText('Permission')).toEqual([]);
  });

  it('fetches the catalog once for several selects', async () => {
    await mount(() => <><Multi /><Single /></>);
    expect(requests()).toBe(1);
  });

  it('shows a stored value the catalog lacks as an unknown permission', async () => {
    await mount(() => <Multi initial={['files:read', 'old:thing']} />);
    expect(selectedText('Permissions')).toEqual(['List and read files', 'old:thing']);
    open('Permissions');
    expect(screen.getByText('Unknown permission')).toBeTruthy();
    expect(screen.getByText('Not in the catalog')).toBeTruthy();
  });

  it('adds a free value when it is a well-formed name and offers nothing for the rest', async () => {
    await mount(() => <Multi />);
    open('Permissions');
    search('Permissions', 'Deploy:Run');
    fireEvent.click(screen.getByRole('option', { name: /Add/ }));
    await act(async () => {});
    expect(value()).toEqual(['deploy:run']);
    search('Permissions', 'bad name!');
    expect(screen.queryByRole('option', { name: /Add/ })).toBeNull();
    search('Permissions', 'files:read');
    expect(screen.queryByRole('option', { name: /Add/ })).toBeNull();
    await closeSelect('Permissions');
  });

  it('falls back to typing when the server has no catalog (404)', async () => {
    await mount(() => <Multi initial={['files:read']} />, notFound);
    expect(selectedText('Permissions')).toEqual(['files:read']);
    open('Permissions');
    expect(screen.getByText('Unknown permission')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Permissions: Search…' })).toBeTruthy();
    search('Permissions', 'jobs:run');
    expect(screen.getByRole('option', { name: /Add/ })).toBeTruthy();
  });

  it('survives a server error', async () => {
    await mount(() => <Multi />, () => json({ error: 'boom' }, 500));
    open('Permissions');
    search('Permissions', 'a:b');
    expect(screen.getByRole('option', { name: /Add/ })).toBeTruthy();
  });
});

function Form({ initialList = [] as string[] }) {
  const form = useForm({
    initial: { one: '', many: initialList },
    rules: { one: required(), many: required() },
  });
  return (
    <form>
      <PermissionSelectField form={form} name="one" label="Required permission" required />
      <PermissionMultiSelectField form={form} name="many" label="Permission list" required />
      <output data-testid="valid">{String(form.valid)}</output>
      <output data-testid="values">{JSON.stringify(form.values)}</output>
    </form>
  );
}
const combo = (name: string) => screen.getAllByRole('combobox', { name }).find(e => e.getAttribute('aria-haspopup') === 'listbox') as HTMLElement;

describe('permission form fields', () => {
  it('are required: invalid until set, error after blur, values follow the choice', async () => {
    await mount(() => <Form />);
    expect(combo('Required permission').getAttribute('aria-required')).toBe('true');
    expect(screen.getByTestId('valid').textContent).toBe('false');
    act(() => combo('Required permission').focus());
    act(() => combo('Required permission').blur());
    expect(combo('Required permission').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('This field is required');
    await chooseOption('Required permission', 'See jobs and their runs');
    await chooseOptions('Permission list', ['List and read files']);
    expect(JSON.parse(screen.getByTestId('values').textContent ?? '{}')).toEqual({ one: 'jobs:read', many: ['files:read'] });
    expect(screen.getByTestId('valid').textContent).toBe('true');
  });
});
