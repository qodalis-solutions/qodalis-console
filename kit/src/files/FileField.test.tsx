// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { defineExtension } from '../extension/defineExtension';
import { SchemaForm } from '../form/schema/SchemaForm';
import { SubmitButton } from '../form/SubmitButton';
import { required } from '../form/rules';
import { useForm } from '../form/useForm';
import { fakeConsole, fakeFileServer, mountExtension } from '../testing';
import { FileField, FileManyField } from './FileField';
import { stubBrowser } from './testSetup';
import type { PickedFile } from './types';

beforeEach(stubBrowser);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const server = () => fakeFileServer([
  { path: '/pics/cat.png', type: 'file', content: new Uint8Array(100) },
  { path: '/pics/dog.png', type: 'file', content: new Uint8Array(200) },
  { path: '/doc.txt', type: 'file', content: 'x' },
]);

function Form({ fs, many = false }: { fs: ReturnType<typeof server>; many?: boolean }) {
  const single = useForm<{ cover: PickedFile | null }>({ initial: { cover: null }, rules: { cover: required() } });
  const list = useForm<{ images: PickedFile[] }>({ initial: { images: [] }, rules: { images: required() } });
  const saved = useState<unknown>(null);
  return (
    <form id={(many ? list : single).formId} onSubmit={(many ? list : single).handleSubmit(values => saved[1](values))}>
      {many
        ? <FileManyField form={list} name="images" label="Images" kind="image" fetch={fs.fetch} canWrite={false} startPath="/pics" required />
        : <FileField form={single} name="cover" label="Cover image" kind="image" fetch={fs.fetch} canWrite={false} startPath="/pics" required />}
      <SubmitButton form={many ? list : single} labels={{ cover: 'Cover image', images: 'Images' } as never}>Save</SubmitButton>
      <output data-testid="saved">{JSON.stringify(saved[0])}</output>
    </form>
  );
}

const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('FileField in a form', () => {
  it('keeps Save disabled until the required file is chosen, naming why', async () => {
    render(<Form fs={server()} />);
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Cover image');
    fireEvent.click(screen.getByRole('button', { name: /Choose a file…/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'cat.png, 100 B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save().disabled).toBe(false);
    expect(screen.getByText('cat.png')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Change/ })).toBeTruthy();
    fireEvent.click(save());
    await waitFor(() => expect(JSON.parse(screen.getByTestId('saved').textContent!)).toMatchObject({ cover: { path: '/pics/cat.png', name: 'cat.png', size: 100, mime: 'image/png' } }));
  });

  it('Remove empties the field and disables Save again; the error shows once touched', async () => {
    render(<Form fs={server()} />);
    fireEvent.click(screen.getByRole('button', { name: /Choose a file…/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'cat.png, 100 B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Remove cat.png' }));
    expect(save().disabled).toBe(true);
    expect((await screen.findByRole('alert')).textContent).toBe('This field is required');
    expect(screen.getByText('No file chosen')).toBeTruthy();
    // The Remove button is gone: focus moves to the choose button, not to the page
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Choose a file…/ }));
  });

  it('the label names the choose button, and the invalid state is announced on it', async () => {
    render(<Form fs={server()} />);
    const button = screen.getByRole('button', { name: /Cover image/ });
    expect(button.getAttribute('aria-required')).toBe('true');
    fireEvent.click(button);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Cover image/ }).getAttribute('aria-invalid')).toBe('true'));
  });

  it('cancelling the picker leaves the value as it was', async () => {
    render(<Form fs={server()} />);
    fireEvent.click(screen.getByRole('button', { name: /Choose a file…/ }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('No file chosen')).toBeTruthy();
  });

  it('many files: the picker adds to the list, Remove takes one out, Save needs at least one', async () => {
    render(<Form fs={server()} many />);
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Choose files…/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'cat.png, 100 B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose 1 file' }));
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /Add files…/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'dog.png, 200 B' }));
    // The file already chosen starts selected, so the picker adds to it
    fireEvent.click(screen.getByRole('button', { name: 'Choose 2 files' }));
    await waitFor(() => expect(screen.getByText('dog.png')).toBeTruthy());
    expect(screen.getByText('cat.png')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove cat.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove dog.png' }));
    expect(save().disabled).toBe(true);
  });
});

describe('SchemaForm: format "file"', () => {
  it('draws a file choice and stores the path', async () => {
    const fs = server();
    const fake = fakeConsole('t', { server: fs.fetch as never, permissions: ['*'] });
    function Host() {
      const [value, setValue] = useState<Record<string, unknown>>({});
      return (<><SchemaForm schema={{ type: 'object', properties: { logo: { type: 'string', format: 'file', fileKind: 'image', title: 'Logo' } } }} value={value} onChange={setValue} /><output data-testid="v">{JSON.stringify(value)}</output></>);
    }
    const unmount = await mountExtension(defineExtension(() => <Host />), fake.context);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Choose a file…/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'doc.txt, 1 B' }).catch(() => screen.findByRole('option', { name: 'Open folder pics' })));
    // Pictures only: the text file is dimmed, the folder opens
    await waitFor(() => expect(screen.getByRole('option', { name: 'cat.png, 100 B' })).toBeTruthy());
    fireEvent.click(screen.getByRole('option', { name: 'cat.png, 100 B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('v').textContent!)).toEqual({ logo: '/pics/cat.png' }));
    expect(within(screen.getByRole('list')).getByText('cat.png')).toBeTruthy();
    unmount();
  });
});
