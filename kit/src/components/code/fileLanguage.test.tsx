// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { language as languageFacet } from '@codemirror/language';
import CodeEditor, { type CodeEditorProps } from './CodeEditor';
import { languageForFile } from './fileLanguage';
import { loadLanguage } from './loadLanguage';

if (!Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

afterEach(cleanup);

const base: CodeEditorProps = { language: 'text', value: 'one two', onChange: () => {}, label: 'File' };

function mount(props: Partial<CodeEditorProps> = {}) {
  const all = { ...base, ...props };
  const utils = render(<CodeEditor {...all} />);
  return { ...utils, view: EditorView.findFromDOM(utils.container.querySelector('.cm-editor') as HTMLElement)!, again: (next: Partial<CodeEditorProps>) => utils.rerender(<CodeEditor {...all} {...next} />) };
}

describe('languageForFile', () => {
  it.each([
    ['notes.md', undefined, 'markdown'], ['index.HTML', undefined, 'html'], ['site.css', undefined, 'css'], ['app.tsx', undefined, 'typescript'],
    ['a.mjs', undefined, 'javascript'], ['data.json', undefined, 'json'], ['ci.yml', undefined, 'yaml'], ['q.sql', undefined, 'sql'], ['logo.svg', undefined, 'xml'],
    ['run.py', undefined, 'python'], ['deploy.sh', undefined, 'shell'], ['Dockerfile', undefined, 'shell'], ['.env', undefined, 'shell'],
    ['README', 'text/markdown', 'markdown'], ['x', 'application/json', 'json'], ['x', 'application/octet-stream', 'text'], ['plain.txt', 'text/plain', 'text'],
  ])('%s (%s) is %s', (name, mime, expected) => {
    expect(languageForFile(name, mime)).toBe(expected);
  });
});

describe('CodeEditor for files', () => {
  it('loads a language on demand and highlights with it', async () => {
    const { view } = mount({ language: 'markdown', value: '# Title' });
    expect(view.state.facet(languageFacet)).toBeNull();
    await act(async () => { await loadLanguage('markdown'); });
    expect(view.state.facet(languageFacet)?.name).toBe('markdown');
  });

  it('drops the loaded language when the file becomes plain text', async () => {
    const { view, again } = mount({ language: 'css', value: 'a { color: red }' });
    await act(async () => { await loadLanguage('css'); });
    expect(view.state.facet(languageFacet)?.name).toBe('css');
    again({ language: 'text' });
    expect(view.state.facet(languageFacet)).toBeNull();
  });

  it('calls onSave on Ctrl+S and stops the browser from saving the page', () => {
    const onSave = vi.fn();
    const { view } = mount({ onSave });
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(event);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('binds Ctrl+S only while onSave is given', () => {
    const { view, again } = mount();
    const event = () => new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    expect(runScopeHandlers(view, event(), 'editor')).toBe(false);
    const onSave = vi.fn();
    again({ onSave });
    expect(runScopeHandlers(view, event(), 'editor')).toBe(true);
    expect(onSave).toHaveBeenCalled();
  });

  it('wraps long lines by default and scrolls sideways without wordWrap', () => {
    const wrapped = mount();
    expect(wrapped.container.querySelector('.cm-lineWrapping')).toBeTruthy();
    cleanup();
    const plain = mount({ wordWrap: false });
    expect(plain.container.querySelector('.cm-lineWrapping')).toBeNull();
  });
});
