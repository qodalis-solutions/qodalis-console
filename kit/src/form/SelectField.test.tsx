// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { chooseOption, chooseOptions, closeSelect, selectedText } from '../testing';
import { MultiSelectField, SelectField } from './SelectField';
import { minCount, maxCount, required } from './rules';
import { useForm } from './useForm';

afterEach(cleanup);

const COLORS = [
  { value: 'red', label: 'Red' },
  { value: 'green', label: 'Green' },
  { value: 'blue', label: 'Blue' },
];

function Demo() {
  const form = useForm({
    initial: { color: '', tags: [] as string[] },
    rules: { color: required(), tags: [required(), minCount(2), maxCount(3)] },
  });
  return (
    <form>
      <SelectField form={form} name="color" label="Color" required options={COLORS} placeholder="Pick one" />
      <MultiSelectField form={form} name="tags" label="Tags" options={COLORS} />
      <output data-testid="values">{JSON.stringify(form.values)}</output>
      <output data-testid="valid">{String(form.valid)}</output>
    </form>
  );
}

const values = () => JSON.parse(screen.getByTestId('values').textContent ?? '{}');
const combo = (name: string) => screen.getAllByRole('combobox', { name }).find(el => el.getAttribute('aria-haspopup') === 'listbox') as HTMLElement;

describe('form field values', () => {
  it('field().onChange takes strings and arrays as values', () => {
    const { result } = renderHook(() => useForm({ initial: { a: '', b: [] as string[] } }));
    act(() => { result.current.field('a').onChange('x'); result.current.field('b').onChange(['y', 'z']); });
    expect(result.current.values).toEqual({ a: 'x', b: ['y', 'z'] });
  });
});

describe('SelectField / MultiSelectField', () => {
  it('names the trigger with the label, treats an empty value as no selection and sets the value on choose', async () => {
    render(<Demo />);
    expect(combo('Color').textContent).toContain('Pick one');
    expect(combo('Color').getAttribute('aria-required')).toBe('true');
    await chooseOption('Color', 'Green');
    expect(values().color).toBe('green');
    expect(selectedText('Color')).toEqual(['Green']);
  });

  it('shows the required error after blur, with aria-invalid and aria-describedby', () => {
    render(<Demo />);
    expect(combo('Color').getAttribute('aria-invalid')).toBe('false');
    act(() => combo('Color').focus());
    act(() => combo('Color').blur());
    const error = screen.getByRole('alert');
    expect(error.textContent).toBe('This field is required');
    expect(combo('Color').getAttribute('aria-invalid')).toBe('true');
    expect(combo('Color').getAttribute('aria-describedby')).toBe(error.id);
  });

  it('validates min and max counts of a multi-select', async () => {
    render(<Demo />);
    await chooseOptions('Tags', ['Red']);
    act(() => combo('Tags').focus());
    act(() => combo('Tags').blur());
    expect(screen.getByRole('alert').textContent).toBe('Select at least 2');
    expect(screen.getByTestId('valid').textContent).toBe('false');
    await chooseOptions('Tags', ['Green']);
    expect(values().tags).toEqual(['red', 'green']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(selectedText('Tags')).toEqual(['Red', 'Green']);
  });

  it('clears a SelectField to an empty value', async () => {
    function Clearable() {
      const form = useForm({ initial: { color: 'red' } });
      return <><SelectField form={form} name="color" label="Color" options={COLORS} onClear={() => {}} /><output data-testid="v">{form.values.color}</output></>;
    }
    render(<Clearable />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByTestId('v').textContent).toBe('');
  });
});

describe('testing helpers', () => {
  it('chooseOption leaves a MultiSelect open and closeSelect closes it', async () => {
    render(<Demo />);
    await chooseOption('Tags', /^blu/i);
    expect(combo('Tags').getAttribute('aria-expanded')).toBe('true');
    await closeSelect('Tags');
    expect(combo('Tags').getAttribute('aria-expanded')).toBe('false');
    expect(values().tags).toEqual(['blue']);
  });

  it('chooseOption closes a Select and fails loudly for a missing option', async () => {
    render(<Demo />);
    await chooseOption(/^color$/i, 'Red');
    expect(combo('Color').getAttribute('aria-expanded')).toBe('false');
    await expect(chooseOption('Color', 'Purple')).rejects.toThrow(/No option/);
  });
});
