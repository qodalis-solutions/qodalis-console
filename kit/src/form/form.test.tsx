// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { ApiError } from '../extension/defineExtension';
import { KitProvider } from '../i18n/text';
import { FormDialog } from './FormDialog';
import { FormField } from './FormField';
import { SubmitButton } from './SubmitButton';
import { custom, httpUrl, integer, minLength, required } from './rules';
import { useForm } from './useForm';

afterEach(cleanup);

const initial = { title: '', url: '', port: '' };
const config = { initial, rules: { title: [required(), minLength(3)], url: httpUrl(), port: integer({ min: 1, max: 65535 }) } };

describe('useForm', () => {
  it('is invalid from the start when a required field is blank, but shows no error yet', () => {
    const { result } = renderHook(() => useForm(config));
    expect(result.current.valid).toBe(false);
    expect(result.current.invalidFields).toEqual(['title']);
    expect(result.current.visibleError('title')).toBeUndefined();
    expect(result.current.dirty).toBe(false);
  });

  it('becomes valid when the values satisfy the rules; the first problem of a field wins', () => {
    const { result } = renderHook(() => useForm(config));
    act(() => result.current.setValue('title', 'ab'));
    expect(result.current.errors.title).toEqual({ key: 'formTooShort', params: { min: 3 } });
    act(() => result.current.setValue('title', 'abc'));
    expect(result.current.valid).toBe(true);
    act(() => result.current.setValues({ url: 'ftp://x', port: '70000' }));
    expect(result.current.invalidFields).toEqual(['url', 'port']);
    expect(result.current.dirty).toBe(true);
  });

  it('shows an error once the field is touched, and every error after a save attempt', async () => {
    const { result } = renderHook(() => useForm(config));
    act(() => result.current.touch('title'));
    expect(result.current.visibleError('title')).toEqual({ key: 'formRequired' });
    expect(result.current.visibleError('url')).toBeUndefined();
    act(() => result.current.setValue('url', 'x'));
    expect(result.current.visibleError('url')).toBeUndefined();
    const save = vi.fn();
    await act(async () => result.current.handleSubmit(save)());
    expect(save).not.toHaveBeenCalled();
    expect(result.current.visibleError('url')).toEqual({ key: 'formUrl' });
  });

  it('runs cross-field checks', () => {
    const { result } = renderHook(() => useForm({
      initial: { password: '', again: '' },
      rules: { again: custom<string, { password: string; again: string }>((again, v) => (again === v.password ? null : 'Does not match')) },
      validate: v => ({ password: v.password.length > 0 && v.password.length < 4 ? 'Too short' : null }),
    }));
    act(() => result.current.setValues({ password: 'abc', again: 'abd' }));
    expect(result.current.errors).toEqual({ again: 'Does not match', password: 'Too short' });
    act(() => result.current.setValues({ password: 'abcd', again: 'abcd' }));
    expect(result.current.valid).toBe(true);
  });

  it('runs the save only when valid, once at a time, with saving true meanwhile', async () => {
    const { result } = renderHook(() => useForm(config));
    act(() => result.current.setValue('title', 'Hello'));
    let finish!: () => void;
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    let first!: Promise<void>;
    act(() => { first = result.current.handleSubmit(save)(); });
    expect(result.current.saving).toBe(true);
    await act(async () => result.current.handleSubmit(save)());
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: 'Hello' }));
    await act(async () => { finish(); await first; });
    expect(result.current.saving).toBe(false);
  });

  it('maps a server 400 with a field to that field, clears it when the field changes, and keeps the form valid', async () => {
    const { result } = renderHook(() => useForm(config));
    act(() => result.current.setValue('title', 'Hello'));
    await act(async () => result.current.handleSubmit(() => { throw new ApiError(400, 'slug taken', { error: 'Title is taken', field: 'title' }); })());
    expect(result.current.visibleError('title')).toBe('Title is taken');
    expect(result.current.submitError).toBeNull();
    expect(result.current.valid).toBe(true);
    act(() => result.current.setValue('title', 'Hello 2'));
    expect(result.current.visibleError('title')).toBeUndefined();
  });

  it('maps fields such as terms.countries to their form field; others become the submit error', async () => {
    const { result } = renderHook(() => useForm({ initial: { terms: '' } }));
    expect(result.current.applyServerError(new ApiError(400, 'bad', { error: 'Bad value', field: 'terms.countries' }))).toBe(true);
    await waitFor(() => expect(result.current.visibleError('terms')).toBe('Bad value'));
    expect(result.current.applyServerError(new ApiError(400, 'bad', { error: 'x', field: 'unknown' }))).toBe(false);
    await act(async () => result.current.handleSubmit(() => { throw new ApiError(500, 'Server exploded'); })());
    expect(result.current.submitError).toBe('Server exploded');
    act(() => result.current.setValue('terms', 'a'));
    expect(result.current.submitError).toBeNull();
  });

  it('resets to the initial or new values: nothing touched, not dirty', () => {
    const { result } = renderHook(() => useForm(config));
    act(() => { result.current.setValue('title', 'abc'); result.current.touch('title'); result.current.showAll(); });
    act(() => result.current.reset());
    expect(result.current.values.title).toBe('');
    expect(result.current.submitted).toBe(false);
    expect(result.current.touched.size).toBe(0);
    act(() => result.current.reset({ title: 'saved', url: '', port: '' }));
    expect(result.current.dirty).toBe(false);
    act(() => result.current.setValue('title', 'changed'));
    expect(result.current.dirty).toBe(true);
  });

  it('field() takes events or values and checkboxes', () => {
    const { result } = renderHook(() => useForm({ initial: { name: '', on: false } }));
    act(() => result.current.field('name').onChange({ target: { value: 'x', type: 'text' } }));
    act(() => result.current.field('on').onChange({ target: { checked: true, value: 'on', type: 'checkbox' } }));
    expect(result.current.values).toEqual({ name: 'x', on: true });
    act(() => result.current.field('name').onChange('direct'));
    expect(result.current.values.name).toBe('direct');
  });
});

function Demo({ onSave = async () => {} }: { onSave?: (v: typeof initial) => Promise<unknown> | unknown }) {
  const form = useForm(config);
  return (
    <form id={form.formId} onSubmit={form.handleSubmit(onSave)} noValidate>
      <FormField form={form} name="title" label="Title" required>{p => <input {...p} />}</FormField>
      <FormField form={form} name="url" label="Address" hint="Optional">{p => <input {...p} />}</FormField>
      <SubmitButton form={form} labels={{ title: 'Title', url: 'Address', port: 'Port' }}>Save</SubmitButton>
    </form>
  );
}

describe('FormField and SubmitButton', () => {
  it('ties the label to the input, shows the hint, and the error once touched with aria-invalid and aria-describedby', () => {
    render(<Demo />);
    const title = screen.getByLabelText(/Title/) as HTMLInputElement;
    expect(title.getAttribute('aria-invalid')).toBe('false');
    expect(screen.getByText('Optional')).toBeTruthy();
    expect(screen.getByLabelText('Address').getAttribute('aria-describedby')).toContain('hint');
    fireEvent.blur(title);
    const error = screen.getByRole('alert');
    expect(error.textContent).toBe('This field is required');
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(title.getAttribute('aria-describedby')).toBe(error.id);
    fireEvent.change(title, { target: { value: 'Hello' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('disables Save while invalid, with the reason, and enables it when the form is valid', () => {
    render(<Demo />);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.title).toBe('Fill in: Title');
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Title');
    expect(save.getAttribute('aria-describedby')).toBe(screen.getByTestId('submit-reason').id);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Hello' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'nope' } });
    expect(save.disabled).toBe(true);
    expect(save.title).toBe('Fix: Address');
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://example.com' } });
    expect(save.disabled).toBe(false);
    expect(screen.queryByTestId('submit-reason')).toBeNull();
  });

  it('lists blank and wrong fields together', () => {
    render(<Demo />);
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'nope' } });
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Title · Fix: Address');
  });

  it('is disabled while saving and shows the saving text', async () => {
    let finish!: () => void;
    render(<Demo onSave={() => new Promise<void>(resolve => { finish = resolve; })} />);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const busy = await screen.findByRole('button', { name: 'Saving…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    expect(((await screen.findByRole('button', { name: 'Save' })) as HTMLButtonElement).disabled).toBe(false);
  });

  it('speaks the kit language', () => {
    render(<KitProvider locale="de"><Demo /></KitProvider>);
    fireEvent.blur(screen.getByLabelText(/Title/));
    expect(screen.getByRole('alert').textContent).toBe('Dieses Feld ist erforderlich');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).title).toBe('Ausfüllen: Title');
  });

  it('requireDirty keeps Save disabled until something changed', () => {
    function Dirty() {
      const form = useForm({ initial: { name: 'x' }, rules: { name: required() } });
      return <form id={form.formId}><input {...form.field('name')} /><SubmitButton form={form} requireDirty>Save</SubmitButton></form>;
    }
    render(<Dirty />);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'y' } });
    expect(save.disabled).toBe(false);
  });
});

describe('FormDialog', () => {
  function Dialog({ onSubmit, onClose = () => {} }: { onSubmit: (v: typeof initial) => Promise<unknown> | unknown; onClose?: () => void }) {
    const form = useForm(config);
    return (
      <FormDialog title="Add" form={form} onSubmit={onSubmit} onClose={onClose} submitLabel="Save" cancelLabel="Cancel" labels={{ title: 'Title' }}>
        <FormField form={form} name="title" label="Title" required>{p => <input {...p} />}</FormField>
      </FormDialog>
    );
  }

  it('keeps Save disabled until valid, submits with Enter or the button, and shows a server error under the field', async () => {
    const onSubmit = vi.fn(() => { throw new ApiError(400, 'taken', { error: 'Already used', field: 'title' }); });
    render(<Dialog onSubmit={onSubmit} />);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.title).toBe('Fill in: Title');
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Hello' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(await screen.findByText('Already used')).toBeTruthy();
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ title: 'Hello' }));
    expect(screen.getByLabelText(/Title/).getAttribute('aria-invalid')).toBe('true');
  });

  it('shows a failure that names no field above the buttons, and Cancel closes', async () => {
    const onClose = vi.fn();
    render(<Dialog onSubmit={() => { throw new ApiError(500, 'Server exploded'); }} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Server exploded')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });
});
