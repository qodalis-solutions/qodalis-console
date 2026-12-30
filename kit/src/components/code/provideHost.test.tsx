// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { HostedCodeEditor } from './HostedCodeEditor';
import { codeEditorHost } from './host';
import { provideLazyCodeEditorHost } from './provideHost';

describe('the shell\'s lazy host', () => {
  it('is provided once, loads CodeMirror when the first editor mounts, and ignores a second call', async () => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
      Range.prototype.getBoundingClientRect = () => new DOMRect();
    }
    expect(codeEditorHost()).toBeUndefined();
    provideLazyCodeEditorHost();
    const first = codeEditorHost();
    expect(first).toBeTruthy();
    provideLazyCodeEditorHost();
    expect(codeEditorHost()).toBe(first);
    const { container, unmount } = render(<HostedCodeEditor language="json" value="[1]" onChange={() => undefined} label="Body" />);
    await waitFor(() => expect(container.querySelector('.cm-editor')).toBeTruthy());
    unmount();
  });
});
