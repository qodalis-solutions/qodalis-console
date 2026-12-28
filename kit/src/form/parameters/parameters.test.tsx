// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { KitProvider } from '../../i18n/text';
import { ParameterListEditor } from './ParameterListEditor';
import { ParametersDialog } from './ParametersDialog';
import {
  applyParameterDefaults, cleanParameters, parametersToSchema, schemaToParameters, validateParameterValues, validateParameters, type ParameterDef,
} from './parameters';

afterEach(cleanup);

describe('parameter helpers', () => {
  const params: ParameterDef[] = [
    { name: 'subject', title: 'Subject', type: 'string', required: true },
    { name: 'priority', type: 'select', options: ['low', 'high'], default: 'high' },
    { name: 'count', type: 'number', default: 3 },
    { name: 'on', type: 'boolean' },
    { name: 'data', type: 'json' },
    { name: 'note', type: 'text', description: 'Long' },
  ];

  it('builds the JSON Schema of the form from the list', () => {
    const s = parametersToSchema(params);
    expect(s.required).toEqual(['subject']);
    expect(s.properties!.subject).toEqual({ title: 'Subject', type: 'string' });
    expect(s.properties!.priority).toEqual({ title: 'priority', type: 'string', enum: ['low', 'high'], default: 'high' });
    expect(s.properties!.count).toMatchObject({ type: 'number', default: 3 });
    expect(s.properties!.data).toMatchObject({ type: 'string', format: 'json' });
    expect(s.properties!.note).toMatchObject({ format: 'multiline', description: 'Long' });
  });

  it('applies defaults and checks the values', () => {
    expect(applyParameterDefaults(params, { subject: 'x' })).toEqual({ subject: 'x', priority: 'high', count: 3 });
    expect(Object.keys(validateParameterValues(params, {}))).toEqual(['subject']);
    expect(validateParameterValues(params, { subject: 'x', priority: 'medium' }).priority).toEqual({ key: 'schemaPickListed' });
  });

  it('checks the list: names, duplicates, options and defaults', () => {
    const errors = validateParameters([
      { name: '', type: 'string' }, { name: '9x', type: 'string' }, { name: 'a', type: 'string' }, { name: 'a', type: 'select', options: [''] },
      { name: 'n', type: 'number', default: 'x' }, { name: 's', type: 'select', options: ['a'], default: 'b' },
    ]);
    expect(errors['0.name']).toEqual({ key: 'formRequired' });
    expect(errors['1.name']).toEqual({ key: 'paramNameInvalid' });
    expect(errors['3.name']).toEqual({ key: 'paramNameTaken' });
    expect(errors['3.options']).toEqual({ key: 'paramOptionsNeeded' });
    expect(errors['4.default']).toEqual({ key: 'formNumber' });
    expect(errors['5.default']).toEqual({ key: 'schemaPickListed' });
    expect(validateParameters(Array.from({ length: 31 }, (_, i) => ({ name: `p${i}`, type: 'string' as const }))).list).toEqual({ key: 'paramTooMany' });
  });

  it('cleanParameters leaves out blanks', () => {
    expect(cleanParameters([{ name: ' a ', title: ' ', type: 'select', options: ['x', ''], default: '', required: false }])).toEqual([{ name: 'a', type: 'select', options: ['x'] }]);
  });

  it('converts a simple input schema to parameters, and refuses what would lose something', () => {
    expect(schemaToParameters({ type: 'object', required: ['name'], properties: { name: { type: 'string', title: 'Name' }, level: { type: 'string', enum: ['a', 'b'], default: 'a' }, n: { type: 'number' }, ok: { type: 'boolean' } } }))
      .toEqual([{ name: 'name', title: 'Name', type: 'string', required: true }, { name: 'level', type: 'select', options: ['a', 'b'], default: 'a' }, { name: 'n', type: 'number' }, { name: 'ok', type: 'boolean' }]);
    expect(schemaToParameters({ type: 'object', properties: { a: { type: 'array' } } })).toBeNull();
    expect(schemaToParameters({ type: 'object', properties: { a: { type: 'string', pattern: 'x' } } })).toBeNull();
    expect(schemaToParameters({ type: 'object', properties: { a: { type: 'integer' } } })).toBeNull();
    expect(schemaToParameters({ type: 'object', properties: { 'Bad-Name': { type: 'string' } } })).toBeNull();
    expect(schemaToParameters({ type: 'object', properties: {}, oneOf: [] })).toBeNull();
    expect(schemaToParameters(null)).toBeNull();
  });
});

function Host({ initial = [], onList }: { initial?: ParameterDef[]; onList?: (l: ParameterDef[]) => void }) {
  const [list, setList] = useState<ParameterDef[]>(initial);
  onList?.(list);
  return <KitProvider locale="en"><ParameterListEditor value={list} onChange={setList} /></KitProvider>;
}
const item = (n: number) => screen.getByRole('group', { name: `Parameter ${n}` });
const names = () => screen.getAllByRole('group', { name: /^Parameter \d+$/ }).map(g => (within(g).getByLabelText('Name') as HTMLInputElement).value);

describe('ParameterListEditor', () => {
  it('adds, reorders with the buttons and removes', () => {
    render(<Host />);
    expect(screen.getByText('No parameters')).toBeTruthy();
    for (const name of ['a', 'b', 'c']) {
      fireEvent.click(screen.getByRole('button', { name: 'Add a parameter' }));
      const n = screen.getAllByRole('group', { name: /^Parameter \d+$/ }).length;
      fireEvent.change(within(item(n)).getByLabelText('Name'), { target: { value: name } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Move parameter 3 up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move parameter 1 down' }));
    expect(names()).toEqual(['c', 'a', 'b']);
    expect((screen.getByRole('button', { name: 'Move parameter 1 up' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove parameter 2' }));
    expect(names()).toEqual(['c', 'b']);
  });

  it('shows the problems, edits select options and a default of the type', async () => {
    let list: ParameterDef[] = [];
    render(<Host onList={l => { list = l; }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a parameter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a parameter' }));
    fireEvent.change(within(item(1)).getByLabelText('Name'), { target: { value: 'level' } });
    fireEvent.change(within(item(2)).getByLabelText('Name'), { target: { value: 'level' } });
    expect(screen.getByText('Another parameter has this name')).toBeTruthy();
    fireEvent.change(within(item(2)).getByLabelText('Name'), { target: { value: '9' } });
    expect(screen.getByText(/Start with a letter/)).toBeTruthy();
    fireEvent.click(within(item(1)).getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'One of a list' }));
    expect(screen.getByText('Add at least one option')).toBeTruthy();
    fireEvent.click(within(item(1)).getByRole('button', { name: 'Add an option' }));
    fireEvent.change(within(item(1)).getByLabelText('Option 1'), { target: { value: 'low' } });
    fireEvent.click(within(item(1)).getByRole('combobox', { name: 'Default' }));
    fireEvent.click(await screen.findByRole('option', { name: 'low' }));
    fireEvent.click(within(item(1)).getByRole('checkbox', { name: 'Required' }));
    expect(cleanParameters([list[0]])).toEqual([{ name: 'level', type: 'select', required: true, options: ['low'], default: 'low' }]);
    // a boolean default is a checkbox (a cell of a list of rows): ticked is true, cleared is no default
    fireEvent.click(within(item(2)).getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Yes or no' }));
    expect(within(item(2)).queryByRole('switch')).toBeNull();
    const standard = within(item(2)).getByRole('checkbox', { name: 'Default' }) as HTMLInputElement;
    expect(standard.checked).toBe(false);
    fireEvent.click(standard);
    expect(list[1].default).toBe(true);
    fireEvent.click(within(item(2)).getByRole('checkbox', { name: 'Default' }));
    expect(list[1].default).toBeUndefined();
    // a number default is a number
    fireEvent.click(within(item(2)).getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Number' }));
    fireEvent.change(within(item(2)).getByLabelText('Default'), { target: { value: '4' } });
    expect(list[1].default).toBe(4);
  });
});

describe('ParametersDialog', () => {
  const params: ParameterDef[] = [{ name: 'who', title: 'Who', type: 'string', required: true }, { name: 'times', type: 'number', default: 2 }];

  it('draws the form, keeps Start off while a value is invalid and sends the values with the defaults', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(<KitProvider locale="en"><ParametersDialog title="Start" params={params} submitLabel="Go" onSubmit={onSubmit} onClose={() => undefined} /></KitProvider>);
    const go = screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Who/), { target: { value: 'Ann' } });
    await waitFor(() => expect(go.disabled).toBe(false));
    await act(async () => { fireEvent.click(go); });
    expect(onSubmit).toHaveBeenCalledWith({ who: 'Ann', times: 2 });
  });

  it('shows the failure of the start and stays open', async () => {
    render(<KitProvider locale="en"><ParametersDialog title="Start" params={[]} submitLabel="Go" onSubmit={() => { throw new Error('nope'); }} onClose={() => undefined} /></KitProvider>);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Go' })); });
    expect((await screen.findByRole('alert')).textContent).toContain('nope');
  });
});
