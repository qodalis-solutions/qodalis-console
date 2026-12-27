// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { deleteCharBackward, undo, undoDepth } from '@codemirror/commands';
import { diagnosticCount, forEachDiagnostic } from '@codemirror/lint';
import { completionStatus, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { PlainCodeEditor } from '../../testing';
import SqlEditor from '../sql/SqlEditor';
import { KitProvider } from '../../i18n/text';
import CodeEditor, { type CodeEditorHandle, type CodeEditorProps } from './CodeEditor';
import { CodeEditor as LazyCodeEditor } from './LazyCodeEditor';
import { FLOW_SCHEMA } from './flowSchema.fixture';

// jsdom has no layout: CodeMirror measures text ranges
if (!Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

afterEach(cleanup);

const base: CodeEditorProps = { language: 'text', value: 'name: demo\nsteps: []', onChange: () => {}, label: 'Query code' };

function mount(props: Partial<CodeEditorProps> = {}) {
  const onChange = vi.fn();
  const all = { ...base, onChange, ...props };
  const utils = render(<CodeEditor {...all} />);
  return {
    ...utils, onChange, all,
    content: utils.container.querySelector('.cm-content') as HTMLElement,
    view: EditorView.findFromDOM(utils.container.querySelector('.cm-editor') as HTMLElement)!,
    again: (next: Partial<CodeEditorProps>) => utils.rerender(<CodeEditor {...all} {...next} />),
  };
}

function mountWithRef(props: Partial<CodeEditorProps> = {}) {
  const ref = createRef<CodeEditorHandle>();
  return { ref, ...mount({ language: 'text', value: 'hello world', insertRef: ref, ...props }) };
}

describe('CodeEditor', () => {
  it('shows the text with line numbers, an accessible name and the language', () => {
    const { content, container } = mount();
    expect(content.textContent).toBe('name: demosteps: []');
    expect(screen.getByRole('textbox', { name: 'Query code' })).toBe(content);
    expect(container.querySelector('.cm-lineNumbers')).toBeTruthy();
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('text');
  });

  it('reports edits through onChange', () => {
    const { view, onChange } = mount();
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\nenabled: true' } });
    expect(onChange).toHaveBeenLastCalledWith('name: demo\nsteps: []\nenabled: true');
  });

  describe('readOnly', () => {
    it('blocks edits but keeps the text selectable', () => {
      const { view, content, onChange } = mount({ readOnly: true, value: 'abc' });
      view.dispatch({ selection: { anchor: 3 } });
      expect(deleteCharBackward(view)).toBe(false);
      expect(view.state.doc.toString()).toBe('abc');
      expect(onChange).not.toHaveBeenCalled();
      expect(content.getAttribute('aria-readonly')).toBe('true');
      view.dispatch({ selection: { anchor: 0, head: 3 } });
      expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('abc');
    });

    it('allows edits again when readOnly is switched off', () => {
      const { view, again, onChange } = mount({ readOnly: true, value: 'abc' });
      again({ readOnly: false });
      view.dispatch({ selection: { anchor: 3 } });
      expect(deleteCharBackward(view)).toBe(true);
      expect(onChange).toHaveBeenLastCalledWith('ab');
    });
  });

  describe('a value set from outside', () => {
    it('replaces the text', () => {
      const { view, again } = mount({ value: 'a: 1' });
      again({ value: 'b: 2\nc: 3' });
      expect(view.state.doc.toString()).toBe('b: 2\nc: 3');
    });

    it('does not touch the cursor when the text is equal', () => {
      const { view, again, onChange } = mount({ value: 'abc\ndef' });
      view.dispatch({ selection: { anchor: 5 } });
      onChange.mockClear();
      again({ value: 'abc\ndef' });
      expect(view.state.selection.main.head).toBe(5);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('keeps the cursor when the text around it stays the same', () => {
      const { view, again } = mount({ value: 'abc\ndef' });
      view.dispatch({ selection: { anchor: 5 } });
      again({ value: 'abc\ndef\nghi' });
      expect(view.state.selection.main.head).toBe(5);
      again({ value: 'Xabc\ndef\nghi' });
      expect(view.state.selection.main.head).toBe(6);
    });
  });
});

describe('LazyCodeEditor', () => {
  it('shows a loading placeholder, then the editor', async () => {
    render(<LazyCodeEditor {...base} minHeight="10rem" />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect((await screen.findByRole('textbox', { name: 'Query code' })).textContent).toContain('name: demo');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('PlainCodeEditor (the stand-in for page tests)', () => {
  it('is a text area with the editor’s props', () => {
    const onChange = vi.fn();
    render(<PlainCodeEditor {...base} language="mongo" onChange={onChange} readOnly />);
    const area = screen.getByRole('textbox', { name: 'Query code' }) as HTMLTextAreaElement;
    expect(area.value).toBe(base.value);
    expect(area.readOnly).toBe(true);
    expect(area.dataset.language).toBe('mongo');
    fireEvent.change(area, { target: { value: 'x' } });
    expect(onChange).toHaveBeenCalledWith('x');
  });
});

describe('every language', () => {
  const samples: [CodeEditorProps['language'], string][] = [
    ['sql', "SELECT id, 'a' FROM users -- note\nWHERE id > 10"],
    ['mongo', "db.users.find({ age: { $gt: 18 }, name: /ann/i }).sort({ name: 1 }).limit(10) // ten"],
    ['redis', 'SET greeting "hello world"\n# comment\nGET greeting'],
    ['http', 'POST /orders/_search\n{ "query": { "match_all": {} } }'],
    ['text', 'just some text'],
  ];

  it.each(samples)('mounts %s and shows its text', (language, value) => {
    const { content, container } = mount({ language, value });
    expect(content.textContent).toBe(value.replace(/\n/g, ''));
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe(language);
  });

  it.each(samples.filter(([language]) => language !== 'text'))('highlights %s with theme-token classes', (language, value) => {
    const { container } = mount({ language, value });
    // The highlight style puts a generated class on the highlighted spans
    expect(container.querySelectorAll('.cm-line span[class]').length).toBeGreaterThan(0);
  });

  it('does not highlight text', () => {
    const { container } = mount({ language: 'text', value: 'SELECT 1 "x" 42' });
    expect(container.querySelectorAll('.cm-line span[class]').length).toBe(0);
  });

  it('switches the language of a mounted editor without losing the text', () => {
    const { container, again, view } = mount({ language: 'text', value: 'db.users.find({})' });
    again({ language: 'mongo' });
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('mongo');
    expect(container.querySelectorAll('.cm-line span[class]').length).toBeGreaterThan(0);
    expect(view.state.doc.toString()).toBe('db.users.find({})');
  });
});

describe('outside value and undo history', () => {
  it('does not record a value set from outside in the undo history', () => {
    const { view, again } = mount({ value: 'abc' });
    view.dispatch({ changes: { from: 3, insert: 'd' }, userEvent: 'input.type' });
    again({ value: 'xyz' });
    expect(view.state.doc.toString()).toBe('xyz');
    undo(view);
    expect(view.state.doc.toString()).toBe('xyz');
  });

  it('records a value set from outside in the undo history when undoableValue is set', () => {
    const { view, again } = mount({ value: 'abc', undoableValue: true });
    again({ value: 'xyz', undoableValue: true });
    expect(view.state.doc.toString()).toBe('xyz');
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('abc');
  });

  it('starts a new document with an empty history and the cursor at the start when documentKey changes', () => {
    const { view, again, onChange } = mount({ value: 'abc', documentKey: 'a' });
    view.dispatch({ changes: { from: 3, insert: 'd' }, userEvent: 'input.type' });
    expect(undoDepth(view.state)).toBe(1);
    onChange.mockClear();
    again({ value: 'second tab', documentKey: 'b' });
    expect(view.state.doc.toString()).toBe('second tab');
    expect(undoDepth(view.state)).toBe(0);
    expect(view.state.selection.main.head).toBe(0);
    expect(undo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe('second tab');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the language, read-only state and run keys after a documentKey change', () => {
    const onRun = vi.fn();
    const { content, again, view } = mount({ language: 'sql', value: 'a', documentKey: 'a', onRun, readOnly: true });
    again({ value: 'b', documentKey: 'b' });
    expect(view.state.readOnly).toBe(true);
    content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('keeps format() in the undo history', () => {
    const { view, ref } = mountWithRef();
    ref.current!.format('formatted');
    expect(undoDepth(view.state)).toBe(1);
  });
});

describe('root classes, theme variables', () => {
  it('SqlEditor carries qcli-code-editor and qcli-sql-editor', () => {
    const { container } = render(<SqlEditor value="SELECT 1" onChange={() => {}} onRun={() => {}} dialect="standard" ariaLabel="SQL" />);
    const root = container.querySelector('.qcli-code-editor');
    expect(root?.classList.contains('qcli-sql-editor')).toBe(true);
  });

  it('only uses theme variables that exist as kebab-case tokens (--qcli-control-hover)', () => {
    const { container } = mount();
    const css = Array.from(document.querySelectorAll('style')).map(s => s.textContent).join('');
    expect(css).not.toMatch(/--qcli-[a-z]+[A-Z]/);
    expect(css).toContain('--qcli-control-hover');
    expect(container).toBeTruthy();
  });
});

describe('run shortcuts', () => {
  const mod = (el: HTMLElement, init: KeyboardEventInit) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));

  it('onRun fires on Ctrl+Enter, onRunStatement on Ctrl+Shift+Enter', () => {
    const onRun = vi.fn();
    const onRunStatement = vi.fn();
    const { content } = mount({ language: 'sql', value: 'SELECT 1', onRun, onRunStatement });
    mod(content, { ctrlKey: true });
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(onRunStatement).not.toHaveBeenCalled();
    mod(content, { ctrlKey: true, shiftKey: true });
    expect(onRunStatement).toHaveBeenCalledTimes(1);
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('prevents the default of the run keys, so page shortcuts do not run again', () => {
    const { content } = mount({ language: 'sql', value: 'SELECT 1', onRun: () => {}, onRunStatement: () => {} });
    expect(mod(content, { ctrlKey: true })).toBe(false);
    expect(mod(content, { ctrlKey: true, shiftKey: true })).toBe(false);
  });

  it('uses the latest callback after a rerender', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { content, again } = mount({ language: 'redis', value: 'GET a', onRun: first });
    again({ onRun: second });
    mod(content, { ctrlKey: true });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('leaves Mod-Enter to the default keymap (a blank line) when no callback is given', () => {
    const { content, view } = mount({ language: 'text', value: 'a' });
    view.dispatch({ selection: { anchor: 1 } });
    mod(content, { ctrlKey: true });
    expect(view.state.doc.toString()).toBe('a\n');
  });
});

describe('completions', () => {
  const items = [
    { label: 'users', kind: 'object' as const, detail: 'collection' },
    { label: 'user_name', kind: 'field' as const },
    { label: 'db.getName', kind: 'function' as const },
    { label: 'SETEX', kind: 'keyword' as const, detail: 'set with expiry' },
  ];

  async function offered(language: CodeEditorProps['language'], value: string, completions = items) {
    const { view } = mount({ language, value, completions });
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    startCompletion(view);
    await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    return currentCompletions(view.state);
  }

  it('offers labels that contain the word before the cursor, any case, with kind and detail', async () => {
    const found = await offered('redis', 'GET USER');
    expect(found.map(c => c.label).sort()).toEqual(['user_name', 'users']);
    expect(found.find(c => c.label === 'users')).toMatchObject({ type: 'class', detail: 'collection' });
    expect(found.find(c => c.label === 'user_name')?.type).toBe('property');
  });

  it('completes after a dot: the word after the last dot is matched and replaced alone', async () => {
    const list = [{ label: 'users', kind: 'object' as const }, { label: 'find', kind: 'function' as const }];
    const found = await offered('mongo', 'db.us', list);
    expect(found.map(c => c.label)).toEqual(['users']);
    const nested = await offered('mongo', 'db.users.fi', list);
    expect(nested.map(c => c.label)).toEqual(['find']);
  });

  it('replaces only the part after the dot', async () => {
    const { view } = mount({ language: 'mongo', value: 'db.us', completions: [{ label: 'users', kind: 'object' }] });
    view.dispatch({ selection: { anchor: 5 } });
    startCompletion(view);
    await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    const option = currentCompletions(view.state)[0];
    expect(option.label).toBe('users');
    // Accepting applies the label from the word's start
    const { acceptCompletion } = await import('@codemirror/autocomplete');
    // CodeMirror ignores an accept that comes right after the list opened (its interaction delay)
    await new Promise(resolve => setTimeout(resolve, 150));
    acceptCompletion(view);
    expect(view.state.doc.toString()).toBe('db.users');
  });

  it('still matches a label that contains the whole dotted word', async () => {
    const found = await offered('mongo', 'db.get', items);
    expect(found.map(c => c.label)).toContain('db.getName');
  });

  it('maps keyword and function kinds', async () => {
    expect((await offered('mongo', 'db.get')).find(c => c.label === 'db.getName')?.type).toBe('function');
    expect((await offered('text', 'setex')).find(c => c.label === 'SETEX')?.type).toBe('keyword');
  });

  it('is added to the SQL completion', async () => {
    const found = await offered('sql', 'SELECT * FROM user', [{ label: 'users_view', kind: 'object' }]);
    expect(found.map(c => c.label)).toContain('users_view');
  });

  it('uses the latest list after a rerender', async () => {
    const { view, again } = mount({ language: 'http', value: 'GET /ord', completions: [{ label: 'old', kind: 'object' }] });
    again({ completions: [{ label: 'orders', kind: 'object' }] });
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    startCompletion(view);
    await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    expect(currentCompletions(view.state).map(c => c.label)).toEqual(['orders']);
  });

  it('names the completion list in the kit language', async () => {
    const utils = render(<KitProvider locale="de"><CodeEditor {...base} value="tr" completions={[{ label: 'trigger', kind: 'field' }]} /></KitProvider>);
    const view = EditorView.findFromDOM(utils.container.querySelector('.cm-editor') as HTMLElement)!;
    view.dispatch({ selection: { anchor: 2 } });
    startCompletion(view);
    await vi.waitFor(() => expect(document.querySelector('.cm-tooltip-autocomplete ul')?.getAttribute('aria-label')).toBe('Vorschläge'));
  });
});

describe('sql props', () => {
  it('completes @parameters, skipping @@', async () => {
    const { view } = mount({ language: 'sql', value: 'SELECT @', parameters: ['from', 'to'], dialect: 'mssql' });
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    startCompletion(view);
    await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    expect(currentCompletions(view.state).map(c => c.label)).toEqual(expect.arrayContaining(['@from', '@to']));
  });

  it('completes the table names of sqlSchema', async () => {
    const { view } = mount({ language: 'sql', value: 'SELECT * FROM Us', dialect: 'postgresql', sqlSchema: { Users: [] } });
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    startCompletion(view);
    await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    expect(currentCompletions(view.state).map(c => c.label)).toContain('Users');
  });
});

describe('selection', () => {
  it('reports the selected text, and an empty string when nothing is selected', () => {
    const selection = vi.fn();
    const { view } = mount({ language: 'text', value: 'hello world', selection });
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    expect(selection).toHaveBeenLastCalledWith('hello');
    view.dispatch({ selection: { anchor: 3 } });
    expect(selection).toHaveBeenLastCalledWith('');
  });
});

describe('insertRef', () => {
  it('insert replaces the selection and focuses the editor', () => {
    const { ref, view, content, onChange } = mountWithRef();
    view.dispatch({ selection: { anchor: 6, head: 11 } });
    ref.current!.insert('there');
    expect(view.state.doc.toString()).toBe('hello there');
    expect(onChange).toHaveBeenLastCalledWith('hello there');
    expect(view.state.selection.main.head).toBe(11);
    expect(document.activeElement).toBe(content);
  });

  it('insert at an empty selection inserts at the cursor', () => {
    const { ref, view } = mountWithRef();
    view.dispatch({ selection: { anchor: 5 } });
    ref.current!.insert(',');
    expect(view.state.doc.toString()).toBe('hello, world');
  });

  it('format replaces the document keeping the cursor when the text around it is the same', () => {
    const { ref, view } = mountWithRef({ value: 'a b c' });
    view.dispatch({ selection: { anchor: 1 } });
    ref.current!.format('a b c\n');
    expect(view.state.doc.toString()).toBe('a b c\n');
    expect(view.state.selection.main.head).toBe(1);
  });

  it('cursor returns the offset of the main selection head', () => {
    const { ref, view } = mountWithRef();
    view.dispatch({ selection: { anchor: 2, head: 7 } });
    expect(ref.current!.cursor()).toBe(7);
  });
});

describe('PlainCodeEditor with the run props', () => {
  it('runs on Ctrl/Meta+Enter and Ctrl/Meta+Shift+Enter and exposes the insert handle', () => {
    const onRun = vi.fn();
    const onRunStatement = vi.fn();
    const onChange = vi.fn();
    const ref = createRef<CodeEditorHandle>();
    render(<PlainCodeEditor {...base} language="sql" value="SELECT 1" onChange={onChange} onRun={onRun} onRunStatement={onRunStatement} insertRef={ref} />);
    const area = screen.getByRole('textbox', { name: 'Query code' }) as HTMLTextAreaElement;
    fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(area, { key: 'Enter', metaKey: true });
    expect(onRun).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true, shiftKey: true });
    expect(onRunStatement).toHaveBeenCalledTimes(1);
    expect(onRun).toHaveBeenCalledTimes(2);
    area.setSelectionRange(0, 6);
    act(() => ref.current!.insert('DELETE'));
    expect(onChange).toHaveBeenLastCalledWith('DELETE 1');
    expect(ref.current!.cursor()).toBeGreaterThanOrEqual(0);
    act(() => ref.current!.format('x'));
    expect(onChange).toHaveBeenLastCalledWith('x');
  });

  it('reports the selection', () => {
    const selection = vi.fn();
    render(<PlainCodeEditor {...base} value="hello" selection={selection} />);
    const area = screen.getByRole('textbox', { name: 'Query code' }) as HTMLTextAreaElement;
    area.setSelectionRange(1, 3);
    fireEvent.select(area);
    expect(selection).toHaveBeenLastCalledWith('el');
  });
});

describe('find and replace', () => {
  it('follows a change of the Console language after mount', () => {
    const { container, rerender } = render(<KitProvider locale="de"><CodeEditor {...base} language="text" value="a" /></KitProvider>);
    rerender(<KitProvider locale="es"><CodeEditor {...base} language="text" value="a" /></KitProvider>);
    const content = container.querySelector('.cm-content') as HTMLElement;
    content.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    const panel = container.querySelector('.cm-search') as HTMLElement;
    expect((panel.querySelector('input[name=search]') as HTMLInputElement).placeholder).toBe('Buscar');
  });

  it('opens the search panel with Ctrl+F, in the Console’s language', () => {
    const utils = render(<KitProvider locale="de"><CodeEditor {...base} language="text" value="a b a" /></KitProvider>);
    const content = utils.container.querySelector('.cm-content') as HTMLElement;
    content.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    const panel = utils.container.querySelector('.cm-search') as HTMLElement;
    expect(panel).toBeTruthy();
    expect((panel.querySelector('input[name=search]') as HTMLInputElement).placeholder).toBe('Suchen');
    expect(panel.textContent).toContain('ersetzen');
  });
});

describe('a filling editor', () => {
  // jsdom has no layout, so the rule is read from the stylesheet CodeMirror installs: the scroller's own minimum height
  // (14rem) must not apply to an editor that fills its container, or it spills over what follows it
  const rules = () => [...document.querySelectorAll('style')].map(el => el.textContent ?? '').join('\n');

  it('marks its root and zeroes the scroller\'s minimum height for it', () => {
    const { container } = mount({ fill: true });
    expect(container.querySelector('.qcli-code-editor')!.hasAttribute('data-fill')).toBe(true);
    const css = rules();
    expect(css).toMatch(/\.qcli-code-editor\[data-fill\][^{]*\.cm-scroller\s*\{[^}]*min-height:\s*0/);
  });

  it('leaves the minimum height of an editor that does not fill', () => {
    const { container } = mount();
    expect(container.querySelector('.qcli-code-editor')!.hasAttribute('data-fill')).toBe(false);
    expect(rules()).toMatch(/\.cm-scroller\s*\{[^}]*min-height:\s*var\(--code-editor-min-height, 14rem\)/);
  });
});

describe('CodeEditor parameter marks', () => {
  const find = (text: string) => [...text.matchAll(/[@:](\w+)/g)].map(m => ({ from: m.index!, to: m.index! + m[0].length, name: m[1] }));
  const marks = (missing: string[]) => ({ find, describe: (name: string) => ({ text: `${name} = 1`, missing: missing.includes(name) }) });

  it('highlights every parameter, underlines the missing ones and draws again for a new object', () => {
    const { container, again } = mount({ language: 'sql', value: 'select 1 where a = :a and b = @b', parameterMarks: marks(['b']) });
    expect([...container.querySelectorAll('.cm-param')].map(el => el.textContent)).toEqual([':a', '@b']);
    expect([...container.querySelectorAll('.cm-param-missing')].map(el => el.textContent)).toEqual(['@b']);
    again({ parameterMarks: marks([]) });
    expect(container.querySelectorAll('.cm-param-missing')).toHaveLength(0);
    expect(container.querySelectorAll('.cm-param')).toHaveLength(2);
  });

  it('marks nothing without the prop, and keeps up with the text', () => {
    const { container, view, again } = mount({ language: 'sql', value: 'select :a' });
    expect(container.querySelectorAll('.cm-param')).toHaveLength(0);
    again({ parameterMarks: marks([]) });
    expect(container.querySelectorAll('.cm-param')).toHaveLength(1);
    act(() => { view.dispatch({ changes: { from: view.state.doc.length, insert: ' and :b' } }); });
    expect(container.querySelectorAll('.cm-param')).toHaveLength(2);
  });
});

describe('CodeEditor handle: focus and select', () => {
  it('selects a range (clamped to the text) and focuses the editor', () => {
    const { ref, view } = mountWithRef({ value: 'select :max from t' });
    act(() => { ref.current!.select(7, 11); });
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(':max');
    act(() => { ref.current!.select(15, 999); });
    expect(view.state.selection.main.to).toBe(view.state.doc.length);
    (document.activeElement as HTMLElement | null)?.blur();
    act(() => { ref.current!.focus(); });
    expect(view.hasFocus || document.activeElement?.closest('.cm-editor') !== null).toBe(true);
  });
});

describe('CodeEditor json language', () => {
  it('colors keys, strings, numbers, atoms and comments', async () => {
    const { container } = mount({ language: 'json', value: '{ "a": 1, "b": "x", "c": null /* missing */ }' });
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('json');
    await act(async () => {});
    // Each token class gets its own highlight span
    const spans = [...container.querySelectorAll('.cm-line span')].map(s => s.textContent);
    expect(spans).toEqual(expect.arrayContaining(['"a"', '1', '"x"', 'null', '/* missing */']));
  });
});

describe('CodeEditor handle: insert with a selection', () => {
  it('leaves the asked part of the inserted text selected', () => {
    const { ref, view } = mountWithRef({ value: 'where id = ' });
    view.dispatch({ selection: { anchor: 11 } });
    act(() => { ref.current!.insert('@name', { from: 1, to: 5 }); });
    expect(view.state.doc.toString()).toBe('where id = @name');
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('name');
  });
});

describe('accessible name and focus', () => {
  it('the accessible name follows the label prop', () => {
    const { content, again } = mount({ label: 'Query 1' });
    expect(content.getAttribute('aria-label')).toBe('Query 1');
    again({ label: 'Query 2' });
    expect(content.getAttribute('aria-label')).toBe('Query 2');
  });
});

describe('PlainCodeEditor with errors, a schema and a reveal position', () => {
  it('shows them as data attributes', () => {
    render(<PlainCodeEditor {...base} language="yaml" errors={[{ line: 1, column: 1, message: 'm' }]} schema={{}} revealLine={{ line: 2, column: 3, key: 4 }} />);
    const area = screen.getByRole('textbox', { name: 'Query code' }) as HTMLTextAreaElement;
    expect(area.dataset.language).toBe('yaml');
    expect(JSON.parse(area.dataset.errors!)).toEqual([{ line: 1, column: 1, message: 'm' }]);
    expect(area.dataset.hasSchema).toBe('true');
    expect(area.dataset.reveal).toBe('2:3:4');
  });

  it('has no errors, schema or reveal position unless given', () => {
    render(<PlainCodeEditor {...base} />);
    const area = screen.getByRole('textbox', { name: 'Query code' }) as HTMLTextAreaElement;
    expect(JSON.parse(area.dataset.errors!)).toEqual([]);
    expect(area.dataset.hasSchema).toBe('false');
    expect(area.dataset.reveal).toBeUndefined();
  });
});

const yamlBase: CodeEditorProps = { language: 'yaml', value: 'name: demo\nsteps: []', onChange: () => {}, label: 'Flow code' };

function mountYaml(props: Partial<CodeEditorProps> = {}) {
  // `mount` supplies its own onChange spy
  return mount({ language: yamlBase.language, value: yamlBase.value, label: yamlBase.label, ...props });
}

const press = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

function problems(view: EditorView) {
  const found: { from: number; to: number; message: string; severity: string }[] = [];
  forEachDiagnostic(view.state, (d, from, to) => found.push({ from, to, message: d.message, severity: d.severity }));
  return found.sort((a, b) => a.from - b.from);
}

describe('CodeEditor with YAML, errors and a schema', () => {
  it('shows the text with line numbers, an accessible name and the language', () => {
    const { content, container } = mountYaml();
    expect(content.textContent).toBe('name: demosteps: []');
    expect(screen.getByRole('textbox', { name: 'Flow code' })).toBe(content);
    expect(container.querySelector('.cm-lineNumbers')).toBeTruthy();
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('yaml');
  });

  it('reports edits through onChange', () => {
    const { view, onChange } = mountYaml();
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\nenabled: true' } });
    expect(onChange).toHaveBeenLastCalledWith('name: demo\nsteps: []\nenabled: true');
  });

  it('underlines an error at its line and column, with its message', () => {
    const { view, container } = mountYaml({ value: 'name: demo\nsteps: nope', errors: [{ line: 2, column: 8, message: 'steps must be a list' }] });
    expect(problems(view)).toEqual([{ from: 18, to: 22, message: 'steps must be a list', severity: 'error' }]);
    expect(view.state.sliceDoc(18, 22)).toBe('nope');
    expect(container.querySelector('.cm-lintRange-error')).toBeTruthy();
  });

  it('shows several errors, follows new ones and clears them', () => {
    const { view, again } = mountYaml({ errors: [{ line: 1, column: 1, message: 'a' }, { line: 2, column: 1, message: 'b' }] });
    expect(problems(view).map(d => d.message)).toEqual(['a', 'b']);
    again({ errors: [{ line: 2, column: 1, message: 'c' }] });
    expect(problems(view).map(d => d.message)).toEqual(['c']);
    again({ errors: [] });
    expect(diagnosticCount(view.state)).toBe(0);
  });

  it('does not throw for positions outside the text, and clamps them into it', () => {
    const errors = [{ line: 99, column: 99, message: 'far' }, { line: 0, column: -5, message: 'before' }, { line: 1, column: 1000, message: 'wide' }, { line: Number.NaN, column: Number.NaN, message: 'nan' }];
    const { view } = mountYaml({ errors });
    const found = problems(view);
    expect(found).toHaveLength(4);
    for (const d of found) {
      expect(d.from).toBeGreaterThanOrEqual(0);
      expect(d.to).toBeLessThanOrEqual(view.state.doc.length);
      expect(d.to).toBeGreaterThanOrEqual(d.from);
    }
  });

  it('accepts an error on an empty document', () => {
    const { view } = mountYaml({ value: '', errors: [{ line: 3, column: 2, message: 'empty' }] });
    expect(problems(view)).toEqual([{ from: 0, to: 0, message: 'empty', severity: 'error' }]);
  });

  it('keeps the error where it was typed when the text before it changes', () => {
    const { view } = mountYaml({ value: 'a: 1\nb: bad', errors: [{ line: 2, column: 4, message: 'x' }] });
    view.dispatch({ changes: { from: 0, insert: '# note\n' } });
    expect(view.state.sliceDoc(problems(view)[0].from, problems(view)[0].to)).toBe('bad');
  });

  describe('readOnly', () => {
    it('blocks edits but keeps the text selectable', () => {
      const { view, content, onChange } = mountYaml({ readOnly: true, value: 'abc' });
      view.dispatch({ selection: { anchor: 3 } });
      expect(deleteCharBackward(view)).toBe(false);
      expect(view.state.doc.toString()).toBe('abc');
      expect(onChange).not.toHaveBeenCalled();
      expect(content.getAttribute('aria-readonly')).toBe('true');
      view.dispatch({ selection: { anchor: 0, head: 3 } });
      expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('abc');
    });

    it('allows edits again when readOnly is switched off', () => {
      const { view, again, onChange } = mountYaml({ readOnly: true, value: 'abc' });
      again({ readOnly: false });
      view.dispatch({ selection: { anchor: 3 } });
      expect(deleteCharBackward(view)).toBe(true);
      expect(onChange).toHaveBeenLastCalledWith('ab');
    });
  });

  describe('a value set from outside', () => {
    it('replaces the text', () => {
      const { view, again } = mountYaml({ value: 'a: 1' });
      again({ value: 'b: 2\nc: 3' });
      expect(view.state.doc.toString()).toBe('b: 2\nc: 3');
    });

    it('does not touch the cursor when the text is equal', () => {
      const { view, again, onChange } = mountYaml({ value: 'abc\ndef' });
      view.dispatch({ selection: { anchor: 5 } });
      onChange.mockClear();
      again({ value: 'abc\ndef' });
      expect(view.state.selection.main.head).toBe(5);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('keeps the cursor when the text around it stays the same', () => {
      const { view, again } = mountYaml({ value: 'abc\ndef' });
      view.dispatch({ selection: { anchor: 5 } });
      again({ value: 'abc\ndef\nghi' });
      expect(view.state.selection.main.head).toBe(5);
      again({ value: 'Xabc\ndef\nghi' });
      expect(view.state.selection.main.head).toBe(6);
    });
  });

  it('switches the language without losing the text', () => {
    const { view, again, container } = mountYaml({ value: '{"a": 1}' });
    again({ language: 'json' });
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('json');
    expect(view.state.doc.toString()).toBe('{"a": 1}');
  });

  it('indents with Tab by two spaces and opens a block after "key:" with Enter', () => {
    const { view, content } = mountYaml({ value: 'a:' });
    view.dispatch({ selection: { anchor: 2 } });
    press(content, 'Enter');
    expect(view.state.doc.toString()).toBe('a:\n  ');
    view.dispatch({ selection: { anchor: 0 } });
    press(content, 'Tab');
    expect(view.state.doc.toString().startsWith('  a:')).toBe(true);
  });

  describe('completion from a schema', () => {
    async function complete(view: EditorView) {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
      return currentCompletions(view.state);
    }

    it('offers keys, with the title as detail', async () => {
      const { view } = mountYaml({ value: 'tr', schema: FLOW_SCHEMA });
      const options = await complete(view);
      expect(options.map(o => o.label)).toEqual(['trigger']);
      expect(options[0].apply).toBe('trigger: ');
    });

    it('offers the keys of the chosen step type', async () => {
      const { view } = mountYaml({ value: 'steps:\n  - type: action.http\n    ', schema: FLOW_SCHEMA });
      // The list is sorted by the editor
      expect((await complete(view)).map(o => o.label).sort()).toEqual(['id', 'method', 'url']);
    });

    it('offers nothing without a schema, and nothing in JSON', async () => {
      const { view, again } = mountYaml({ value: 'tr' });
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
      expect(currentCompletions(view.state)).toEqual([]);
      again({ schema: FLOW_SCHEMA, language: 'json', value: 'tr' });
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
      expect(currentCompletions(view.state)).toEqual([]);
    });

    it('names the completion list in the kit language', async () => {
      const utils = render(<KitProvider locale="de"><CodeEditor {...yamlBase} value="tr" schema={FLOW_SCHEMA} /></KitProvider>);
      const view = EditorView.findFromDOM(utils.container.querySelector('.cm-editor') as HTMLElement)!;
      await complete(view);
      await vi.waitFor(() => expect(document.querySelector('.cm-tooltip-autocomplete ul')?.getAttribute('aria-label')).toBe('Vorschläge'));
    });
  });
});

describe('CodeEditor errors and YAML keys in the other languages', () => {
  it('has no problem gutter unless `errors` is given (an empty list turns it on)', () => {
    const { container, again } = mountYaml({ errors: undefined });
    expect(container.querySelector('.cm-gutter-lint')).toBeNull();
    again({ errors: [] });
    expect(container.querySelector('.cm-gutter-lint')).toBeTruthy();
    again({ errors: undefined });
    expect(container.querySelector('.cm-gutter-lint')).toBeNull();
  });

  it('starts a plain new line after "key:" outside YAML (no indented block)', () => {
    const { view, content } = mount({ language: 'text', value: 'a:' });
    view.dispatch({ selection: { anchor: 2 } });
    press(content, 'Enter');
    expect(view.state.doc.toString()).toBe('a:\n');
  });

  it('a value set from outside goes into the undo history when `undoableValue` is given', () => {
    const { view, again } = mountYaml({ value: 'a: 1', undoableValue: true });
    again({ value: 'b: 2' });
    expect(undoDepth(view.state)).toBeGreaterThan(0);
    undo(view);
    expect(view.state.doc.toString()).toBe('a: 1');
  });
});

describe('CodeEditor revealLine', () => {
  it('moves the cursor to the line and column, clamped, and again only for a new key', () => {
    const { view, again } = mountYaml({ value: 'one\ntwo\nthree' });
    again({ revealLine: { line: 2, column: 2, key: 1 } });
    expect(view.state.selection.main.head).toBe(5);
    view.dispatch({ selection: { anchor: 0 } });
    again({ revealLine: { line: 2, column: 2, key: 1 } });
    expect(view.state.selection.main.head).toBe(0);
    again({ revealLine: { line: 99, column: 99, key: 2 } });
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    again({ revealLine: { line: 0, column: -3, key: 3 } });
    expect(view.state.selection.main.head).toBe(0);
  });

  it('focuses the editor', () => {
    const { content, again } = mountYaml({ value: 'a\nb' });
    again({ revealLine: { line: 2, column: 1, key: 1 } });
    expect(document.activeElement).toBe(content);
  });
});

describe('LazyCodeEditor with YAML', () => {
  // The loading placeholder is covered by 'LazyCodeEditor' above (the chunk is loaded once per test file)
  it('shows the YAML text, its errors and its name once loaded', async () => {
    const { container } = render(<LazyCodeEditor {...yamlBase} minHeight="10rem" errors={[{ line: 1, column: 1, message: 'm' }]} />);
    expect((await screen.findByRole('textbox', { name: 'Flow code' })).textContent).toContain('name: demo');
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('yaml');
    expect(container.querySelector('.cm-lintRange-error')).toBeTruthy();
  });
});
