// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { ApiError } from '../extension/defineExtension';
import { FileEditor, type FileEditorAdapter, type FileEditorHandle } from './FileEditor';

if (!Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

afterEach(cleanup);

function adapter(overrides: Partial<FileEditorAdapter> = {}): FileEditorAdapter & { load: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> } {
  return {
    load: vi.fn(async () => ({ content: 'hello', etag: 'e1' })),
    save: vi.fn(async () => ({ etag: 'e2' })),
    ...overrides,
  } as never;
}

async function open(a: FileEditorAdapter, props: Partial<React.ComponentProps<typeof FileEditor>> = {}) {
  const utils = render(<FileEditor adapter={a} name="notes.txt" {...props} />);
  await waitFor(() => expect(utils.container.querySelector('.cm-editor')).toBeTruthy());
  const view = () => EditorView.findFromDOM(utils.container.querySelector('.cm-editor') as HTMLElement)!;
  const type = (text: string) => act(() => view().dispatch({ changes: { from: view().state.doc.length, insert: text } }));
  return { ...utils, view, type };
}

describe('FileEditor', () => {
  it('opens the file, with Save and Revert off until something changes', async () => {
    await open(adapter());
    expect(screen.getByRole('textbox', { name: 'notes.txt' }).textContent).toBe('hello');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Revert' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('saves the text with the etag it was loaded with, then takes the new etag', async () => {
    const a = adapter();
    const { type } = await open(a);
    type(' world');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
    expect(a.save).toHaveBeenCalledWith('hello world', 'e1');
    // The next save carries the etag of the last one
    await type('!');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(a.save).toHaveBeenCalledTimes(2));
    expect(a.save).toHaveBeenLastCalledWith('hello world!', 'e2');
  });

  it('saves on Ctrl+S and reports the new state to the host', async () => {
    const a = adapter();
    const onDirtyChange = vi.fn();
    const onSaved = vi.fn();
    const { type, view } = await open(a, { onDirtyChange, onSaved });
    type('x');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    view().contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('e2'));
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('reverts to the saved text', async () => {
    const { type, view } = await open(adapter());
    type(' more');
    fireEvent.click(screen.getByRole('button', { name: 'Revert' }));
    expect(view().state.doc.toString()).toBe('hello');
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('asks before the tab closes while there are unsaved changes, and only then', async () => {
    const { type } = await open(adapter());
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    type('x');
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it('lets the host ask whether it is dirty and save', async () => {
    const ref = createRef<FileEditorHandle>();
    const a = adapter();
    const { type } = await open(a, { editorRef: ref });
    expect(ref.current!.isDirty()).toBe(false);
    type('x');
    expect(ref.current!.isDirty()).toBe(true);
    let ok = false;
    await act(async () => { ok = await ref.current!.save(); });
    expect(ok).toBe(true);
    expect(ref.current!.isDirty()).toBe(false);
  });

  it('read-only: no Save, no Revert, and the text cannot change', async () => {
    const { view } = await open(adapter(), { readOnly: true });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(view().state.readOnly).toBe(true);
  });

  describe('a save that finds the file changed (412)', () => {
    const conflicting = () => adapter({
      save: vi.fn(async () => { throw new ApiError(412, 'conflict', { code: 'conflict', etag: 'e9' }); }),
      load: vi.fn()
        .mockResolvedValueOnce({ content: 'hello', etag: 'e1' })
        .mockResolvedValue({ content: 'hello from someone else', etag: 'e9' }),
    });

    it('shows the server’s version beside the person’s, with Overwrite and Reload', async () => {
      const { type } = await open(conflicting());
      type(' mine');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByText('This file changed on the server');
      await waitFor(() => expect(screen.getByTestId('diff-view').querySelectorAll('.cm-editor').length).toBe(2));
      const [server, mine] = Array.from(screen.getByTestId('diff-view').querySelectorAll('.cm-content'));
      expect(server.textContent).toBe('hello from someone else');
      expect(mine.textContent).toBe('hello mine');
      expect(screen.getByRole('button', { name: 'Overwrite' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    });

    it('Overwrite saves again against the server’s etag', async () => {
      const a = conflicting();
      a.save.mockRejectedValueOnce(new ApiError(412, 'conflict', { code: 'conflict' })).mockResolvedValueOnce({ etag: 'e10' });
      const { type } = await open(a);
      type(' mine');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Overwrite' }));
      await waitFor(() => expect(screen.queryByText('This file changed on the server')).toBeNull());
      expect(a.save).toHaveBeenLastCalledWith('hello mine', 'e9');
      expect(screen.getByText('Saved')).toBeTruthy();
    });

    it('Reload drops the person’s changes for the server’s version', async () => {
      const { type, view } = await open(conflicting());
      type(' mine');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
      await waitFor(() => expect(screen.queryByText('This file changed on the server')).toBeNull());
      expect(view().state.doc.toString()).toBe('hello from someone else');
      expect(screen.getByText('Saved')).toBeTruthy();
    });

    it('says so when the file is gone, and Overwrite creates it (empty etag)', async () => {
      const a = adapter({
        save: vi.fn().mockRejectedValueOnce(new ApiError(412, 'conflict', { code: 'conflict' })).mockResolvedValueOnce({ etag: 'n1' }),
        load: vi.fn().mockResolvedValueOnce({ content: 'hello', etag: 'e1' }).mockRejectedValue(new ApiError(404, 'not found')),
      });
      const { type } = await open(a);
      type('!');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByText(/was deleted on the server/);
      expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }));
      await waitFor(() => expect(a.save).toHaveBeenLastCalledWith('hello!', ''));
    });
  });

  it('shows another failure of a save and keeps the text', async () => {
    const a = adapter({ save: vi.fn(async () => { throw new ApiError(500, 'disk full'); }) });
    const { type, view } = await open(a);
    type('!');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain('disk full');
    expect(view().state.doc.toString()).toBe('hello!');
    expect(screen.queryByText('This file changed on the server')).toBeNull();
  });

  it('says why a file cannot be opened: too large, not text, or any other failure with Retry', async () => {
    const big = adapter({ load: vi.fn(async () => { throw new ApiError(413, 'too large', { code: 'too_large' }); }) });
    render(<FileEditor adapter={big} name="big.log" />);
    await screen.findByText('This file is too large to edit here. Download it instead.');
    cleanup();
    const bin = adapter({ load: vi.fn(async () => { throw new ApiError(415, 'not text', { code: 'not_text' }); }) });
    render(<FileEditor adapter={bin} name="a.bin" />);
    await screen.findByText('This file is not text, so it cannot be edited here.');
    cleanup();
    const flaky = adapter({ load: vi.fn().mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValue({ content: 'ok', etag: 'e1' }) });
    render(<FileEditor adapter={flaky} name="a.txt" />);
    await screen.findByText('Could not open the file');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(document.querySelector('.cm-editor')).toBeTruthy());
  });

  it('turns word wrap off from the toolbar', async () => {
    const { container } = await open(adapter());
    expect(container.querySelector('.cm-lineWrapping')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Word wrap' }));
    await waitFor(() => expect(container.querySelector('.cm-lineWrapping')).toBeNull());
  });
});
