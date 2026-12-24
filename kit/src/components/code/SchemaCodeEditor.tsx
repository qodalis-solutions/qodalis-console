/**
 * The shared code editor (CodeMirror 6): YAML or JSON with line numbers, history, the caller's errors underlined with a
 * gutter mark, and, for YAML with a JSON Schema, completion of keys and values. The kit exports it lazily (`SchemaCodeEditor`,
 * see LazySchemaCodeEditor) so CodeMirror stays out of the main bundle; colors come from the Console's theme variables, so it
 * follows light and dark by itself.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers,
  placeholder as placeholderExt,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { linter, lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { yaml } from '@codemirror/lang-yaml';
import { json } from '@codemirror/lang-json';
import { tags } from '@lezer/highlight';
import { useKitText } from '../../i18n/text';
import { completeAt, type SchemaNode } from './yamlCompletion';

/** A problem to underline; line and column start at 1. */
export interface SchemaCodeEditorError {
  line: number;
  column: number;
  message: string;
}

export interface SchemaCodeEditorProps {
  language: 'yaml' | 'json';
  value: string;
  onChange: (value: string) => void;
  /** Not editable, but the text can be selected and copied. */
  readOnly?: boolean;
  /** Problems to underline, each with a gutter mark and its message as a tooltip. Positions outside the text are clamped. */
  errors?: readonly SchemaCodeEditorError[];
  /** A JSON Schema: YAML completion of keys and values from it (`oneOf` branches chosen by a `const` key such as `type`). */
  schema?: object;
  /** The accessible name of the editor. */
  label: string;
  placeholder?: string;
  /** CSS height the editor never shrinks below (default `14rem`). */
  minHeight?: string;
  /** Fills the height of its parent (which must have one) instead of growing with the text up to 70% of the screen; the text scrolls inside. */
  fill?: boolean;
  /**
   * Moves the cursor to a position (1-based, clamped into the text), scrolls it into view and focuses the editor: a new
   * `key` does it again (clicking a problem of a list under the editor).
   */
  revealLine?: { line: number; column: number; key: number };
}

const v = (token: string) => `var(--qcli-${token})`;
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const theme = EditorView.theme({
  '&': { color: v('text'), backgroundColor: v('control'), borderRadius: '0.5rem', border: `1px solid ${v('border')}`, fontSize: '0.75rem' },
  '.qcli-code-editor[data-fill] &': { height: '100%' },
  '.qcli-code-editor[data-fill] & .cm-scroller': { maxHeight: 'none', overflow: 'auto' },
  '&.cm-focused': { outline: 'none', borderColor: `color-mix(in srgb, ${v('primary')} 50%, transparent)` },
  '.cm-scroller': { fontFamily: MONO, lineHeight: '1.6', minHeight: 'var(--code-editor-min-height, 14rem)', maxHeight: '70vh' },
  '.cm-content': { padding: '0.5rem 0', caretColor: v('heading') },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: v('heading') },
  '.cm-gutters': { backgroundColor: 'transparent', color: v('subtle'), border: 'none', borderRight: `1px solid color-mix(in srgb, ${v('border')} 75%, transparent)` },
  '.cm-activeLine': { backgroundColor: `color-mix(in srgb, ${v('controlHover')} 60%, transparent)` },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: v('muted') },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: `color-mix(in srgb, ${v('primary')} 30%, transparent) !important`,
  },
  '.cm-matchingBracket': { backgroundColor: `color-mix(in srgb, ${v('accent')} 25%, transparent)`, outline: 'none' },
  '.cm-placeholder': { color: v('subtle') },
  '.cm-tooltip': { backgroundColor: v('popover'), color: v('text'), border: `1px solid ${v('border')}`, borderRadius: '0.5rem', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: MONO, maxHeight: '14rem' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '0.15rem 0.5rem !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: `color-mix(in srgb, ${v('primary')} 25%, transparent)`, color: v('heading') },
  '.cm-completionDetail': { color: v('subtle'), fontStyle: 'normal', marginLeft: '0.75rem' },
  '.cm-completionMatchedText': { color: v('accent'), textDecoration: 'none' },
  '.cm-completionInfo': { maxWidth: '18rem', padding: '0.5rem 0.75rem', whiteSpace: 'normal', fontFamily: 'inherit' },
  '.cm-diagnostic': { padding: '0.25rem 0.5rem' },
  '.cm-diagnostic-error': { borderLeft: `3px solid ${v('error')}` },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: `underline wavy ${v('error')}`, textUnderlineOffset: '3px' },
  '.cm-lint-marker-error': { content: 'none', backgroundColor: v('error'), borderRadius: '50%', width: '0.55em', height: '0.55em', marginTop: '0.4em' },
});

const highlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: v('primary'), fontWeight: '600' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: v('primary'), fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: v('success') },
  { tag: [tags.number, tags.bool, tags.null], color: v('warning') },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: v('subtle'), fontStyle: 'italic' },
  { tag: [tags.typeName, tags.standard(tags.name), tags.labelName], color: v('info') },
  { tag: [tags.operator, tags.punctuation, tags.separator, tags.bracket, tags.squareBracket, tags.brace], color: v('muted') },
]);

const languageFor = (language: SchemaCodeEditorProps['language']) => (language === 'json' ? json() : yaml());

function diagnostics(state: EditorState, errors: readonly SchemaCodeEditorError[]): Diagnostic[] {
  const doc = state.doc;
  return errors.map(error => {
    const line = doc.line(Math.min(Math.max(Math.trunc(error.line) || 1, 1), doc.lines));
    const from = Math.min(line.from + Math.max(Math.trunc(error.column) - 1 || 0, 0), line.to);
    // Underline the word the error points at, or one character
    const word = /^[^\s:,\]}]+/.exec(doc.sliceString(from, line.to))?.[0].length ?? 0;
    const to = word > 0 ? from + word : Math.min(from + 1, doc.length);
    return { from, to: Math.max(from, to), severity: 'error', message: error.message };
  });
}

/** Enter after "key:" opens the block, indented: phone keyboards make typing spaces slow. */
function newlineIntoBlock(view: EditorView): boolean {
  const range = view.state.selection.main;
  const line = view.state.doc.lineAt(range.head);
  const before = line.text.slice(0, range.head - line.from);
  if (!range.empty || !/:\s*$/.test(before) || before.trimStart().startsWith('#')) return false;
  // "- trigger:" indents from the key, not from the dash
  const indent = /^\s*(-\s+)?/.exec(before)![0].length + 2;
  view.dispatch(view.state.replaceSelection(`\n${' '.repeat(indent)}`), { scrollIntoView: true, userEvent: 'input' });
  return true;
}

/** Replaces only what differs, so the cursor stays where it was when the text around it is the same. */
function replaceText(view: EditorView, next: string) {
  const current = view.state.doc.toString();
  if (current === next) return;
  let start = 0;
  while (start < current.length && start < next.length && current[start] === next[start]) start++;
  let end = 0;
  while (end < current.length - start && end < next.length - start && current[current.length - 1 - end] === next[next.length - 1 - end]) end++;
  view.dispatch({ changes: { from: start, to: current.length - end, insert: next.slice(start, next.length - end) } });
}

export default function SchemaCodeEditor({ language, value, onChange, readOnly = false, errors, schema, label, placeholder, minHeight, revealLine, fill }: SchemaCodeEditorProps) {
  const { t } = useKitText();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageConf = useRef(new Compartment());
  const readOnlyConf = useRef(new Compartment());
  const placeholderConf = useRef(new Compartment());
  const latest = useRef({ onChange, schema: schema as SchemaNode | undefined, language });
  const phrases = useRef({ completions: t('codeCompletions') });
  useLayoutEffect(() => {
    latest.current = { onChange, schema: schema as SchemaNode | undefined, language };
    phrases.current = { completions: t('codeCompletions') };
  });

  useEffect(() => {
    const complete = (context: CompletionContext) => {
      const { schema: current, language: lang } = latest.current;
      if (!current || lang !== 'yaml') return null;
      const word = context.matchBefore(/[\w.-]*/);
      const linePrefix = context.state.sliceDoc(context.state.doc.lineAt(context.pos).from, context.pos);
      if (!context.explicit && word?.from === word?.to && !/[:-]\s$/.test(linePrefix)) return null;
      const found = completeAt(current, context.state.sliceDoc(0, context.pos), context.state.sliceDoc(context.pos));
      if (!found) return null;
      return {
        from: context.pos - found.prefix.length,
        options: found.suggestions.map(s => ({ label: s.label, apply: s.apply, type: s.kind === 'key' ? 'property' : 'constant', detail: s.detail, info: s.info })),
      };
    };
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          bracketMatching(),
          closeBrackets(),
          indentUnit.of('  '),
          EditorState.tabSize.of(2),
          autocompletion({ override: [complete], icons: false }),
          highlightActiveLine(),
          EditorView.lineWrapping,
          // The caller checks the text; the linter only keeps the gutter and the tooltips for its results
          linter(null),
          lintGutter(),
          keymap.of([{ key: 'Enter', run: newlineIntoBlock }, ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
          syntaxHighlighting(highlight),
          theme,
          EditorState.phrases.of({ Completions: phrases.current.completions }),
          languageConf.current.of(languageFor(language)),
          readOnlyConf.current.of(EditorState.readOnly.of(readOnly)),
          placeholderConf.current.of(placeholder ? placeholderExt(placeholder) : []),
          EditorView.contentAttributes.of({
            'aria-label': label, 'aria-multiline': 'true', role: 'textbox',
            autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'enter',
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged) latest.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
    // Created once; later prop changes are applied by the effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The text set from outside (a file, the visual editor, a restored version)
  useEffect(() => {
    if (view.current) replaceText(view.current, value);
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: languageConf.current.reconfigure(languageFor(language)) });
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: readOnlyConf.current.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  useEffect(() => {
    view.current?.dispatch({ effects: placeholderConf.current.reconfigure(placeholder ? placeholderExt(placeholder) : []) });
  }, [placeholder]);

  // `errors` is usually a new array each render: the content decides
  const errorKey = JSON.stringify(errors ?? []);
  useEffect(() => {
    const editor = view.current;
    if (editor) editor.dispatch(setDiagnostics(editor.state, diagnostics(editor.state, JSON.parse(errorKey) as SchemaCodeEditorError[])));
  }, [errorKey, value]);

  const revealKey = revealLine?.key;
  useEffect(() => {
    const editor = view.current;
    if (!editor || !revealLine) return;
    const doc = editor.state.doc;
    const line = doc.line(Math.min(Math.max(Math.trunc(revealLine.line) || 1, 1), doc.lines));
    const anchor = Math.min(line.from + Math.max(Math.trunc(revealLine.column) - 1 || 0, 0), line.to);
    editor.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
    editor.focus();
    // Only a new key moves the cursor again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey]);

  const style = useMemo(() => (minHeight ? ({ '--code-editor-min-height': minHeight } as React.CSSProperties) : undefined), [minHeight]);
  return <div ref={host} className={`qcli-code-editor min-w-0${fill ? " h-full" : ""}`} data-fill={fill || undefined} data-language={language} data-readonly={readOnly || undefined} style={style} />;
}
