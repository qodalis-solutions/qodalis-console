// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { deleteCharBackward } from '@codemirror/commands';
import { completionStatus, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { diagnosticCount, forEachDiagnostic } from '@codemirror/lint';
import { fireEvent } from '@testing-library/react';
import { PlainSchemaCodeEditor } from '../../testing';
import { KitProvider } from '../../i18n/text';
import SchemaCodeEditor, { type SchemaCodeEditorProps } from './SchemaCodeEditor';
import { FLOW_SCHEMA } from './flowSchema.fixture';
import { SchemaCodeEditor as LazySchemaCodeEditor } from './LazySchemaCodeEditor';

// jsdom has no layout: CodeMirror measures text ranges
if (!Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

afterEach(cleanup);

const base: SchemaCodeEditorProps = { language: 'yaml', value: 'name: demo\nsteps: []', onChange: () => {}, label: 'Flow code' };

function mount(props: Partial<SchemaCodeEditorProps> = {}) {
  const onChange = vi.fn();
  const all = { ...base, onChange, ...props };
  const utils = render(<SchemaCodeEditor {...all} />);
  const find = (root: HTMLElement) => ({
    content: root.querySelector('.cm-content') as HTMLElement,
    view: EditorView.findFromDOM(root.querySelector('.cm-editor') as HTMLElement)!,
  });
  return { ...utils, onChange, all, ...find(utils.container), again: (next: Partial<SchemaCodeEditorProps>) => utils.rerender(<SchemaCodeEditor {...all} {...next} />) };
}

const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

function diagnostics(view: EditorView) {
  const found: { from: number; to: number; message: string; severity: string }[] = [];
  forEachDiagnostic(view.state, (d, from, to) => found.push({ from, to, message: d.message, severity: d.severity }));
  return found.sort((a, b) => a.from - b.from);
}

describe('SchemaCodeEditor', () => {
  it('shows the text with line numbers, an accessible name and the language', () => {
    const { content, container } = mount();
    expect(content.textContent).toBe('name: demosteps: []');
    expect(screen.getByRole('textbox', { name: 'Flow code' })).toBe(content);
    expect(container.querySelector('.cm-lineNumbers')).toBeTruthy();
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('yaml');
  });

  it('reports edits through onChange', () => {
    const { view, onChange } = mount();
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\nenabled: true' } });
    expect(onChange).toHaveBeenLastCalledWith('name: demo\nsteps: []\nenabled: true');
  });

  it('underlines an error at its line and column, with its message', () => {
    const { view, container } = mount({ value: 'name: demo\nsteps: nope', errors: [{ line: 2, column: 8, message: 'steps must be a list' }] });
    expect(diagnostics(view)).toEqual([{ from: 18, to: 22, message: 'steps must be a list', severity: 'error' }]);
    expect(view.state.sliceDoc(18, 22)).toBe('nope');
    expect(container.querySelector('.cm-lintRange-error')).toBeTruthy();
  });

  it('shows several errors, follows new ones and clears them', () => {
    const { view, again } = mount({ errors: [{ line: 1, column: 1, message: 'a' }, { line: 2, column: 1, message: 'b' }] });
    expect(diagnostics(view).map(d => d.message)).toEqual(['a', 'b']);
    again({ errors: [{ line: 2, column: 1, message: 'c' }] });
    expect(diagnostics(view).map(d => d.message)).toEqual(['c']);
    again({ errors: [] });
    expect(diagnosticCount(view.state)).toBe(0);
  });

  it('does not throw for positions outside the text, and clamps them into it', () => {
    const errors = [{ line: 99, column: 99, message: 'far' }, { line: 0, column: -5, message: 'before' }, { line: 1, column: 1000, message: 'wide' }, { line: Number.NaN, column: Number.NaN, message: 'nan' }];
    const { view } = mount({ errors });
    const found = diagnostics(view);
    expect(found).toHaveLength(4);
    for (const d of found) {
      expect(d.from).toBeGreaterThanOrEqual(0);
      expect(d.to).toBeLessThanOrEqual(view.state.doc.length);
      expect(d.to).toBeGreaterThanOrEqual(d.from);
    }
  });

  it('accepts an error on an empty document', () => {
    const { view } = mount({ value: '', errors: [{ line: 3, column: 2, message: 'empty' }] });
    expect(diagnostics(view)).toEqual([{ from: 0, to: 0, message: 'empty', severity: 'error' }]);
  });

  it('keeps the error where it was typed when the text before it changes', () => {
    const { view } = mount({ value: 'a: 1\nb: bad', errors: [{ line: 2, column: 4, message: 'x' }] });
    view.dispatch({ changes: { from: 0, insert: '# note\n' } });
    expect(view.state.sliceDoc(diagnostics(view)[0].from, diagnostics(view)[0].to)).toBe('bad');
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

  it('switches the language without losing the text', () => {
    const { view, again, container } = mount({ value: '{"a": 1}' });
    again({ language: 'json' });
    expect(container.querySelector('.qcli-code-editor')?.getAttribute('data-language')).toBe('json');
    expect(view.state.doc.toString()).toBe('{"a": 1}');
  });

  it('indents with Tab by two spaces and opens a block after "key:" with Enter', () => {
    const { view, content } = mount({ value: 'a:' });
    view.dispatch({ selection: { anchor: 2 } });
    key(content, 'Enter');
    expect(view.state.doc.toString()).toBe('a:\n  ');
    view.dispatch({ selection: { anchor: 0 } });
    key(content, 'Tab');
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
      const { view } = mount({ value: 'tr', schema: FLOW_SCHEMA });
      const options = await complete(view);
      expect(options.map(o => o.label)).toEqual(['trigger']);
      expect(options[0].apply).toBe('trigger: ');
    });

    it('offers the keys of the chosen step type', async () => {
      const { view } = mount({ value: 'steps:\n  - type: action.http\n    ', schema: FLOW_SCHEMA });
      // The list is sorted by the editor
      expect((await complete(view)).map(o => o.label).sort()).toEqual(['id', 'method', 'url']);
    });

    it('offers nothing without a schema, and nothing in JSON', async () => {
      const { view, again } = mount({ value: 'tr' });
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
      expect(currentCompletions(view.state)).toEqual([]);
      again({ schema: FLOW_SCHEMA, language: 'json', value: 'tr' });
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
      expect(currentCompletions(view.state)).toEqual([]);
    });

    it('names the completion list in the kit language', async () => {
      const utils = render(<KitProvider locale="de"><SchemaCodeEditor {...base} value="tr" schema={FLOW_SCHEMA} /></KitProvider>);
      const view = EditorView.findFromDOM(utils.container.querySelector('.cm-editor') as HTMLElement)!;
      await complete(view);
      await vi.waitFor(() => expect(document.querySelector('.cm-tooltip-autocomplete ul')?.getAttribute('aria-label')).toBe('Vorschläge'));
    });
  });
});

describe('revealLine', () => {
  it('moves the cursor to the line and column, clamped, and again only for a new key', () => {
    const { view, again } = mount({ value: 'one\ntwo\nthree' });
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
    const { content, again } = mount({ value: 'a\nb' });
    again({ revealLine: { line: 2, column: 1, key: 1 } });
    expect(document.activeElement).toBe(content);
  });
});

describe('LazySchemaCodeEditor', () => {
  it('shows a loading placeholder, then the editor', async () => {
    render(<LazySchemaCodeEditor {...base} minHeight="10rem" />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect((await screen.findByRole('textbox', { name: 'Flow code' })).textContent).toContain('name: demo');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('PlainSchemaCodeEditor (the stand-in for page tests)', () => {
  it('is a text area with the editor’s props', () => {
    const onChange = vi.fn();
    render(<PlainSchemaCodeEditor {...base} onChange={onChange} readOnly errors={[{ line: 1, column: 1, message: 'm' }]} schema={{}} />);
    const area = screen.getByRole('textbox', { name: 'Flow code' }) as HTMLTextAreaElement;
    expect(area.value).toBe(base.value);
    expect(area.readOnly).toBe(true);
    expect(area.dataset.language).toBe('yaml');
    expect(JSON.parse(area.dataset.errors!)).toEqual([{ line: 1, column: 1, message: 'm' }]);
    expect(area.dataset.hasSchema).toBe('true');
    expect(area.dataset.reveal).toBeUndefined();
    fireEvent.change(area, { target: { value: 'x' } });
    expect(onChange).toHaveBeenCalledWith('x');
  });
});
