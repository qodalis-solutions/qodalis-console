// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { HostedCodeEditor, HostedDiffView } from './HostedCodeEditor';
import { codeEditorHost, provideCodeEditorHost, type CodeEditorHost } from './host';

afterEach(cleanup);

const props = { language: 'json' as const, value: '{}', onChange: () => undefined, label: 'Body' };

/** The slot can be set once and never again in a page, so the tests give one host that hands over to whatever `current` is. */
let current: CodeEditorHost;
const handle = { update: vi.fn(), destroy: vi.fn() };

describe('the editor a module gets from the Console shell', () => {
  // Must run first: no host has been provided yet
  it('without a shell, a plain textarea with a notice (typing and Ctrl+S still work)', () => {
    expect(codeEditorHost()).toBeUndefined();
    const onChange = vi.fn(); const onSave = vi.fn();
    render(<HostedCodeEditor {...props} onChange={onChange} onSave={onSave} />);
    expect(screen.getByText(/not available here/)).toBeTruthy();
    const box = screen.getByRole('textbox', { name: 'Body' }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '{"a":1}' } });
    expect(onChange).toHaveBeenCalledWith('{"a":1}');
    fireEvent.keyDown(box, { key: 's', ctrlKey: true });
    expect(onSave).toHaveBeenCalled();
  });

  it('the comparison falls back to two read-only texts', () => {
    render(<HostedDiffView original="a" modified="b" language="text" originalLabel="Server" modifiedLabel="Mine" />);
    expect((screen.getByRole('textbox', { name: 'Server' }) as HTMLTextAreaElement).value).toBe('a');
    expect((screen.getByRole('textbox', { name: 'Mine' }) as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it('refuses a provider that is not complete, and keeps the first one for good (read-only slot)', () => {
    expect(provideCodeEditorHost({ mountEditor: () => handle } as unknown as CodeEditorHost)).toBe(false);
    expect(codeEditorHost()).toBeUndefined();
    expect(provideCodeEditorHost({ mountEditor: (...a) => current.mountEditor(...a), mountDiff: (...a) => current.mountDiff(...a) })).toBe(true);
    const mine = { mountEditor: vi.fn(), mountDiff: vi.fn() };
    expect(provideCodeEditorHost(mine)).toBe(false);
    expect(() => { (globalThis as Record<symbol, unknown>)[Symbol.for('qodalis.console.codeEditorHost')] = mine; }).toThrow();
    expect(() => Object.defineProperty(globalThis, Symbol.for('qodalis.console.codeEditorHost'), { value: mine })).toThrow();
    expect(codeEditorHost()).not.toBe(mine);
  });

  it('with a shell, mounts it into its element, passes new props and destroys it on unmount', () => {
    const mountEditor = vi.fn(() => handle);
    current = { mountEditor, mountDiff: vi.fn(() => handle) } as unknown as CodeEditorHost;
    const { rerender, unmount } = render(<HostedCodeEditor {...props} />);
    expect(mountEditor).toHaveBeenCalledTimes(1);
    expect((mountEditor.mock.calls[0] as unknown[])[1]).toMatchObject({ label: 'Body', value: '{}' });
    expect(screen.queryByText(/not available here/)).toBeNull();
    rerender(<HostedCodeEditor {...props} value="[]" />);
    expect(handle.update).toHaveBeenLastCalledWith(expect.objectContaining({ value: '[]' }), { locale: 'en' });
    unmount();
    expect(handle.destroy).toHaveBeenCalled();
  });

  it('the shell\'s real host mounts CodeMirror into the module\'s element', async () => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
      Range.prototype.getBoundingClientRect = () => new DOMRect();
    }
    current = (await import('./hostImpl')).createCodeEditorHost();
    const { container, unmount } = render(<HostedCodeEditor {...props} value='{"a": 1}' />);
    await waitFor(() => expect(container.querySelector('.cm-editor')).toBeTruthy());
    expect(container.querySelector('.cm-content')?.textContent).toContain('"a"');
    unmount();
  });
});
