// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { HostedCodeEditor, HostedDiffView } from './HostedCodeEditor';
import { provideCodeEditorHost, type CodeEditorHost } from './host';

afterEach(() => { cleanup(); delete (globalThis as Record<symbol, unknown>)[Symbol.for('qodalis.console.codeEditorHost')]; });

const props = { language: 'json' as const, value: '{}', onChange: () => undefined, label: 'Body' };

describe('the editor a module gets from the Console shell', () => {
  it('without a shell, a plain textarea with a notice (typing and Ctrl+S still work)', async () => {
    const onChange = vi.fn(); const onSave = vi.fn();
    render(<HostedCodeEditor {...props} onChange={onChange} onSave={onSave} />);
    expect(screen.getByText(/not available here/)).toBeTruthy();
    const box = screen.getByRole('textbox', { name: 'Body' }) as HTMLTextAreaElement;
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(box, { target: { value: '{"a":1}' } });
    expect(onChange).toHaveBeenCalledWith('{"a":1}');
    fireEvent.keyDown(box, { key: 's', ctrlKey: true });
    expect(onSave).toHaveBeenCalled();
  });

  it('with a shell, mounts it into its element, passes new props and destroys it on unmount', () => {
    const handle = { update: vi.fn(), destroy: vi.fn() };
    const mountEditor = vi.fn(() => handle);
    provideCodeEditorHost({ mountEditor, mountDiff: vi.fn(() => handle) } as unknown as CodeEditorHost);
    const { rerender, unmount } = render(<HostedCodeEditor {...props} />);
    expect(mountEditor).toHaveBeenCalledTimes(1);
    expect((mountEditor.mock.calls[0] as unknown[])[1]).toMatchObject({ label: 'Body', value: '{}' });
    expect(screen.queryByText(/not available here/)).toBeNull();
    rerender(<HostedCodeEditor {...props} value="[]" />);
    expect(handle.update).toHaveBeenLastCalledWith(expect.objectContaining({ value: '[]' }), { locale: 'en' });
    unmount();
    expect(handle.destroy).toHaveBeenCalled();
  });

  it('the shell\'s lazy host really mounts CodeMirror into the module\'s element (and the module itself never imports it)', async () => {
    const { provideLazyCodeEditorHost } = await import('./provideHost');
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
      Range.prototype.getBoundingClientRect = () => new DOMRect();
    }
    provideLazyCodeEditorHost();
    const { container, unmount } = render(<HostedCodeEditor {...props} value='{"a": 1}' />);
    await waitFor(() => expect(container.querySelector('.cm-editor')).toBeTruthy());
    expect(container.querySelector('.cm-content')?.textContent).toContain('"a"');
    unmount();
  });

  it('the comparison falls back to two read-only texts', () => {
    render(<HostedDiffView original="a" modified="b" language="text" originalLabel="Server" modifiedLabel="Mine" />);
    expect((screen.getByRole('textbox', { name: 'Server' }) as HTMLTextAreaElement).value).toBe('a');
    expect((screen.getByRole('textbox', { name: 'Mine' }) as HTMLTextAreaElement).readOnly).toBe(true);
  });
});
