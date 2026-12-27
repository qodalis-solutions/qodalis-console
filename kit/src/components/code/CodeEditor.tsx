/**
 * The shared code editor (CodeMirror 6) for SQL, MongoDB shell queries, Redis commands, HTTP requests (Elasticsearch),
 * JSON, YAML and plain text, with line numbers, history, find and replace, run shortcuts and completion (SQL tables and
 * columns, a list of words for the others, keys and values from a JSON Schema for YAML), and the caller's errors
 * underlined with a gutter mark. The kit exports it lazily (`CodeEditor`, see LazyCodeEditor) so CodeMirror stays out of the
 * main bundle; colors come from the Console's theme variables, so it follows light and dark by itself.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react';
import { Compartment, EditorState, Facet, Prec, Transaction, type Extension } from '@codemirror/state';
import {
  EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers,
  placeholder as placeholderExt,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { linter, lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { yaml } from '@codemirror/lang-yaml';
import { MSSQL, MySQL, PostgreSQL, SQLite, StandardSQL, sql, type SQLDialect, type SQLNamespace } from '@codemirror/lang-sql';
import { tags } from '@lezer/highlight';
import { useKitText } from '../../i18n/text';
import { parameterMarksExtension, refreshMarks, type ParameterMarks } from './parameterMarks';
import type { SqlDialectName, SqlNamespace } from '../sql/sqlDialect';
import { httpLanguage } from './languages/http';
import { jsonLanguage } from './languages/json';
import { mongoLanguage } from './languages/mongo';
import { redisLanguage } from './languages/redis';
import { completeAt, type SchemaNode } from './yamlCompletion';

/** A problem to underline (`errors`); line and column start at 1. */
export interface CodeEditorError {
  line: number;
  column: number;
  message: string;
}

/** A word the editor offers while typing (`completions`): its kind picks the icon-less type CodeMirror styles. */
export interface CodeEditorCompletion {
  label: string;
  kind: 'object' | 'field' | 'keyword' | 'function';
  detail?: string;
}

/** What `insertRef` gives the caller. */
export interface CodeEditorHandle {
  /** Replaces the main selection (or inserts at the cursor) and focuses the editor; `select` (offsets within `text`) leaves that part of the inserted text selected. */
  insert(text: string, select?: { from: number; to: number }): void;
  /** Replaces the whole text (a formatter's result), keeping the cursor when the text around it is the same. */
  format(next: string): void;
  /** The offset of the main selection's head. */
  cursor(): number;
  /** Moves the focus into the editor. */
  focus(): void;
  /** Selects the range, scrolls it into view and focuses the editor. */
  select(from: number, to: number): void;
}

export type CodeEditorLanguage = 'sql' | 'mongo' | 'redis' | 'http' | 'json' | 'yaml' | 'text';

export interface CodeEditorProps {
  language: CodeEditorLanguage;
  value: string;
  onChange: (value: string) => void;
  /** Not editable, but the text can be selected and copied. */
  readOnly?: boolean;
  /** The accessible name of the editor. */
  label: string;
  placeholder?: string;
  /** CSS height the editor never shrinks below (default `14rem`). */
  minHeight?: string;
  /** Fills the height of its parent (which must have one) instead of growing with the text up to 70% of the screen; the text scrolls inside. */
  fill?: boolean;
  /** Ctrl+Enter / ⌘+Enter. Bound only when given. */
  onRun?: () => void;
  /** Ctrl+Shift+Enter / ⌘+Shift+Enter (the statement under the cursor). Bound only when given. */
  onRunStatement?: () => void;
  /** Called on every selection change with the selected text of the main selection (`''` when empty). */
  selection?: (text: string) => void;
  /** `sql`: the dialect of keywords and quoting (default `standard`). */
  dialect?: SqlDialectName;
  /** `sql`: tables and columns for completion ({@link toCompletionSchema}). */
  sqlSchema?: Record<string, SqlNamespace>;
  /** `sql`: query parameter names offered as `@name` completions. */
  parameters?: string[];
  /**
   * Problems to underline, each with a gutter mark and its message as a tooltip. The caller checks the text (for example on
   * the server, 400 ms after typing stops) and passes the results; positions outside the text are clamped into it. Giving
   * the prop (even an empty list) turns the gutter on.
   */
  errors?: readonly CodeEditorError[];
  /**
   * `yaml` and `json`: a JSON Schema the text is completed from: keys and values (`oneOf` branches are chosen by a `const`
   * key such as `type`), offered while typing and on Ctrl+Space. YAML only: completion of JSON is not built.
   */
  schema?: object;
  /**
   * Moves the cursor to a position (1-based, clamped into the text), scrolls it into view and focuses the editor: a new
   * `key` does it again (clicking a problem of a list under the editor).
   */
  revealLine?: { line: number; column: number; key: number };
  /** Words offered while typing: matched anywhere in the word before the cursor, any case. */
  completions?: readonly CodeEditorCompletion[];
  /** Highlights the parameters in the text, underlines the ones without a value and shows the value on hover (see `ParameterMarks`). */
  parameterMarks?: ParameterMarks;
  /** Receives a handle to insert text at the cursor, replace the whole text and read the cursor offset. */
  insertRef?: Ref<CodeEditorHandle>;
  /**
   * The identity of the document in the editor (a tab id). While it stays the same, a `value` set from outside is
   * applied as a change that is not undoable; when it changes, the editor starts a new document with `value`: empty
   * undo history, the cursor at the start. Pass it when one editor shows several documents.
   */
  documentKey?: string;
  /** A `value` set from outside goes into the undo history (default: it does not). `SqlEditor` sets it, as it always did. */
  undoableValue?: boolean;
  /** Extra classes on the root element, next to `qcli-code-editor` (`SqlEditor` adds `qcli-sql-editor`). */
  className?: string;
}

const v = (token: string) => `var(--qcli-${token})`;
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const theme = EditorView.theme({
  '&': { color: v('text'), backgroundColor: v('field'), borderRadius: '0.5rem', border: `1px solid ${v('field-border')}`, fontSize: '0.75rem' },
  '.qcli-code-editor[data-fill] &': { height: '100%' },
  // A filling editor takes its container's height exactly: the scroller's own minimum would let it spill over what follows
  '.qcli-code-editor[data-fill] & .cm-scroller': { minHeight: '0', maxHeight: 'none', overflow: 'auto' },
  // The focus is clearly visible: a full-strength primary border and a ring (3:1 against both schemes' field)
  '&.cm-focused': { outline: 'none', borderColor: v('primary'), boxShadow: `0 0 0 1px ${v('primary')}` },
  '.cm-scroller': { fontFamily: MONO, lineHeight: '1.6', minHeight: 'var(--code-editor-min-height, 14rem)', maxHeight: '70vh' },
  '.cm-content': { padding: '0.5rem 0', caretColor: v('heading') },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: v('heading') },
  '.cm-gutters': { backgroundColor: 'transparent', color: v('subtle'), border: 'none', borderRight: `1px solid color-mix(in srgb, ${v('border')} 75%, transparent)` },
  '.cm-activeLine': { backgroundColor: `color-mix(in srgb, ${v('control-hover')} 60%, transparent)` },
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
  '.cm-panels': { backgroundColor: v('popover'), color: v('text'), borderColor: v('border') },
  '.cm-panels-top': { borderBottom: `1px solid ${v('border')}` },
  '.cm-search': { fontSize: '0.75rem', padding: '0.25rem 1.75rem 0.25rem 0.5rem' },
  '.cm-search input.cm-textfield': { backgroundColor: v('field'), color: v('text'), border: `1px solid ${v('field-border')}`, borderRadius: '0.375rem', padding: '0.15rem 0.4rem', margin: '0.15rem' },
  '.cm-search input.cm-textfield:focus': { outline: 'none', borderColor: v('primary') },
  '.cm-search button.cm-button': { backgroundColor: v('control'), backgroundImage: 'none', color: v('text'), border: `1px solid ${v('border')}`, borderRadius: '0.375rem', padding: '0.15rem 0.5rem', margin: '0.15rem' },
  '.cm-search button.cm-button:hover': { backgroundColor: v('control-hover') },
  '.cm-search label': { color: v('muted'), margin: '0 0.35rem' },
  '.cm-search button[name=close]': { color: v('muted') },
  '.cm-searchMatch': { backgroundColor: `color-mix(in srgb, ${v('warning')} 25%, transparent)` },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: `color-mix(in srgb, ${v('warning')} 50%, transparent)` },
  '.cm-selectionMatch': { backgroundColor: `color-mix(in srgb, ${v('accent')} 20%, transparent)` },
  '.cm-diagnostic': { padding: '0.25rem 0.5rem' },
  '.cm-diagnostic-error': { borderLeft: `3px solid ${v('error')}` },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: `underline wavy ${v('error')}`, textUnderlineOffset: '3px' },
  '.cm-lint-marker-error': { content: 'none', backgroundColor: v('error'), borderRadius: '50%', width: '0.55em', height: '0.55em', marginTop: '0.4em' },
});

const highlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: v('primary'), fontWeight: '600' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: v('primary'), fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: v('success') },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: v('warning') },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: v('subtle'), fontStyle: 'italic' },
  { tag: [tags.typeName, tags.standard(tags.name), tags.labelName], color: v('info') },
  { tag: [tags.special(tags.name), tags.quote, tags.function(tags.variableName)], color: v('accent') },
  { tag: [tags.operator, tags.punctuation, tags.separator, tags.bracket, tags.squareBracket, tags.brace], color: v('muted') },
]);

const DIALECTS: Record<SqlDialectName, SQLDialect> = {
  postgresql: PostgreSQL, mysql: MySQL, sqlite: SQLite, mssql: MSSQL, standard: StandardSQL,
};

/** `@name` completion for the given parameter names (not after another `@`, so SQL Server's `@@variables` are left alone). */
const parameterNames = Facet.define<readonly string[], readonly string[]>({ combine: values => values[0] ?? [] });

/** One source for every editor (a new function per call would make the completion query again and again). */
function parameterCompletion() {
  return (context: CompletionContext) => {
    const word = context.matchBefore(/@\w*/);
    if (!word || (word.from === context.pos && !context.explicit)) return null;
    if (word.from > 0 && context.state.doc.sliceString(word.from - 1, word.from) === '@') return null;
    return { from: word.from, options: context.state.facet(parameterNames).map(name => ({ label: `@${name}`, type: 'variable', detail: 'parameter' })), validFor: /^@\w*$/ };
  };
}

const PARAMETER_DATA = [{ autocomplete: parameterCompletion() }];

const COMPLETION_TYPES: Record<CodeEditorCompletion['kind'], string> = { object: 'class', field: 'property', keyword: 'keyword', function: 'function' };

function languageFor(language: CodeEditorLanguage, dialect: SqlDialectName, sqlSchema: Record<string, SqlNamespace> | undefined): Extension {
  switch (language) {
    case 'sql': return [sql({ dialect: DIALECTS[dialect], schema: sqlSchema as SQLNamespace | undefined, upperCaseKeywords: true }), EditorState.languageData.of(() => PARAMETER_DATA)];
    case 'mongo': return mongoLanguage;
    case 'redis': return redisLanguage;
    case 'http': return httpLanguage;
    case 'json': return jsonLanguage;
    case 'yaml': return yaml();
    default: return [];
  }
}

/**
 * Replaces only what differs, so the cursor stays where it was when the text around it is the same. A text set from
 * outside stays out of the undo history (`undoable` false); a formatter's result goes into it.
 */
function replaceText(view: EditorView, next: string, undoable: boolean) {
  const current = view.state.doc.toString();
  if (current === next) return;
  let start = 0;
  while (start < current.length && start < next.length && current[start] === next[start]) start++;
  let end = 0;
  while (end < current.length - start && end < next.length - start && current[current.length - 1 - end] === next[next.length - 1 - end]) end++;
  view.dispatch({
    changes: { from: start, to: current.length - end, insert: next.slice(start, next.length - end) },
    annotations: undoable ? [] : Transaction.addToHistory.of(false),
  });
}

/** The caller's problems as diagnostics, each underlining the word it points at (or one character). */
function diagnostics(state: EditorState, errors: readonly CodeEditorError[]): Diagnostic[] {
  const doc = state.doc;
  return errors.map(error => {
    const line = doc.line(Math.min(Math.max(Math.trunc(error.line) || 1, 1), doc.lines));
    const from = Math.min(line.from + Math.max(Math.trunc(error.column) - 1 || 0, 0), line.to);
    const word = /^[^\s:,\]}]+/.exec(doc.sliceString(from, line.to))?.[0].length ?? 0;
    const to = word > 0 ? from + word : Math.min(from + 1, doc.length);
    return { from, to: Math.max(from, to), severity: 'error', message: error.message };
  });
}

/** The gutter marks and tooltips for the caller's problems (`errors`); the caller checks the text, so the linter itself checks nothing. */
const LINT: Extension = [linter(null), lintGutter()];

/** Enter after "key:" opens the block, indented: phone keyboards make typing spaces slow. YAML only. */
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

/** Completion of YAML keys and values from the schema the caller gave (`schema` prop): none for the other languages. */
function schemaCompletion(latest: { current: { schema?: object; language: CodeEditorLanguage } }) {
  return (context: CompletionContext) => {
    const { schema, language } = latest.current;
    if (!schema || language !== 'yaml') return null;
    const word = context.matchBefore(/[\w.-]*/);
    const linePrefix = context.state.sliceDoc(context.state.doc.lineAt(context.pos).from, context.pos);
    if (!context.explicit && word?.from === word?.to && !/[:-]\s$/.test(linePrefix)) return null;
    const found = completeAt(schema as SchemaNode, context.state.sliceDoc(0, context.pos), context.state.sliceDoc(context.pos));
    if (!found) return null;
    return {
      from: context.pos - found.prefix.length,
      options: found.suggestions.map(s => ({ label: s.label, apply: s.apply, type: s.kind === 'key' ? 'property' : 'constant', detail: s.detail, info: s.info })),
    };
  };
}

/** The attributes of the editable text: its accessible name (it follows the `label` prop) and the ones that keep a phone from correcting code. */
function contentAttributes(label: string): Extension {
  return EditorView.contentAttributes.of({
    'aria-label': label, 'aria-multiline': 'true', role: 'textbox',
    autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'enter',
  });
}

/** Mod-Enter and Mod-Shift-Enter, above every other binding, for the callbacks that exist. */
function runKeymap(run: boolean, runStatement: boolean, callbacks: { current: Pick<CodeEditorProps, 'onRun' | 'onRunStatement'> }): Extension {
  const runKey = (name: 'onRun' | 'onRunStatement') => () => {
    callbacks.current[name]?.();
    return true;
  };
  const bindings = [
    ...(run ? [{ key: 'Mod-Enter', run: runKey('onRun'), preventDefault: true }] : []),
    ...(runStatement ? [{ key: 'Mod-Shift-Enter', run: runKey('onRunStatement'), preventDefault: true }] : []),
  ];
  return bindings.length ? Prec.highest(keymap.of(bindings)) : [];
}

/** The texts of CodeMirror's panels (find and replace), in the Console's language. */
function searchPhrases(t: (key: never) => string): Record<string, string> {
  const text = t as unknown as (key: string) => string;
  return {
    Completions: text('codeCompletions'), Find: text('codeFind'), Replace: text('codeReplace'), next: text('codeNext'),
    previous: text('codePrevious'), all: text('codeAll'), 'match case': text('codeMatchCase'), regexp: text('codeRegexp'),
    'by word': text('codeByWord'), replace: text('codeReplaceOne'), 'replace all': text('codeReplaceAll'), close: text('codeCloseSearch'),
  };
}

/** The caller's words: those that contain the word before the cursor (the whole dotted word, else the part after the last dot). */
function wordCompletion(latest: { current: { completions?: readonly CodeEditorCompletion[] } }) {
  return (context: CompletionContext) => {
    const words = latest.current.completions;
    if (!words?.length) return null;
    const whole = context.matchBefore(/[\w$.:-]*/);
    if (!whole || (whole.from === whole.to && !context.explicit)) return null;
    const offer = (word: { from: number; text: string }) => {
      const typed = word.text.toLowerCase();
      const options = words
        .filter(w => w.label.toLowerCase().includes(typed))
        .map(w => ({ label: w.label, type: COMPLETION_TYPES[w.kind], detail: w.detail }));
      return options.length ? { from: word.from, options } : null;
    };
    // `db.us`: a label such as `db.users` matches the whole word; `users` matches the part after the last dot
    const segment = context.matchBefore(/[\w$:-]*/);
    return offer(whole) ?? (segment && segment.from !== whole.from ? offer(segment) : null);
  };
}

export default function CodeEditor({
  language, value, onChange, readOnly = false, label, placeholder, minHeight, fill, errors, schema, revealLine,
  onRun, onRunStatement, selection, dialect = 'standard', sqlSchema, parameters, parameterMarks, completions, insertRef, documentKey, undoableValue = false, className,
}: CodeEditorProps) {
  const { t } = useKitText();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageConf = useRef(new Compartment());
  const readOnlyConf = useRef(new Compartment());
  const placeholderConf = useRef(new Compartment());
  const attributesConf = useRef(new Compartment());
  const parametersConf = useRef(new Compartment());
  const runConf = useRef(new Compartment());
  const lintConf = useRef(new Compartment());
  const phrasesConf = useRef(new Compartment());
  const latest = useRef({ value, onChange, onRun, onRunStatement, selection, completions, schema, language, dialect, sqlSchema, parameters, readOnly, placeholder, label, hasErrors: errors !== undefined, phrases: searchPhrases(t) });
  const marksRef = useRef<ParameterMarks | undefined>(parameterMarks);
  const phrases = searchPhrases(t);
  const phraseKey = JSON.stringify(phrases);
  useLayoutEffect(() => {
    latest.current = { value, onChange, onRun, onRunStatement, selection, completions, schema, language, dialect, sqlSchema, parameters, readOnly, placeholder, label, hasErrors: errors !== undefined, phrases };
  });

  useImperativeHandle(insertRef, () => ({
    insert(text: string, select?: { from: number; to: number }) {
      const editor = view.current;
      if (!editor) return;
      const start = editor.state.selection.main.from;
      editor.dispatch(editor.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' });
      if (select) editor.dispatch({ selection: { anchor: start + select.from, head: start + select.to } });
      editor.focus();
    },
    format(next: string) {
      if (view.current) replaceText(view.current, next, true);
    },
    cursor: () => view.current?.state.selection.main.head ?? 0,
    focus: () => view.current?.focus(),
    select(from: number, to: number) {
      const editor = view.current;
      if (!editor) return;
      const max = editor.state.doc.length;
      editor.dispatch({ selection: { anchor: Math.min(from, max), head: Math.min(to, max) }, scrollIntoView: true });
      editor.focus();
    },
  }), []);

  // The editor state for a document, from the props as they are now (new documents are built the same way as the first)
  const createState = useCallback((doc: string) => {
    const now = latest.current;
    const completeWords = wordCompletion(latest);
    const completeSchema = schemaCompletion(latest);
    return EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        bracketMatching(),
        closeBrackets(),
        indentOnInput(),
        indentUnit.of('  '),
        EditorState.tabSize.of(2),
        autocompletion({ icons: false }),
        EditorState.languageData.of(() => [{ autocomplete: completeWords }, { autocomplete: completeSchema }]),
        highlightActiveLine(),
        EditorView.lineWrapping,
        search({ top: true }),
        highlightSelectionMatches(),
        runConf.current.of(runKeymap(!!now.onRun, !!now.onRunStatement, latest)),
        lintConf.current.of(now.hasErrors ? LINT : []),
        keymap.of([
          { key: 'Enter', run: view => latest.current.language === 'yaml' && newlineIntoBlock(view) },
          { key: 'Mod-/', run: toggleComment },
          ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab,
        ]),
        syntaxHighlighting(highlight),
        theme,
        phrasesConf.current.of(EditorState.phrases.of(now.phrases)),
        languageConf.current.of(languageFor(now.language, now.dialect, now.sqlSchema)),
        parametersConf.current.of(parameterNames.of(now.parameters ?? [])),
        parameterMarksExtension(marksRef),
        readOnlyConf.current.of(EditorState.readOnly.of(now.readOnly)),
        placeholderConf.current.of(now.placeholder ? placeholderExt(now.placeholder) : []),
        attributesConf.current.of(contentAttributes(now.label)),
        EditorView.updateListener.of(update => {
          if (update.docChanged) latest.current.onChange(update.state.doc.toString());
          if (update.selectionSet && latest.current.selection) {
            const range = update.state.selection.main;
            latest.current.selection(update.state.sliceDoc(range.from, range.to));
          }
        }),
      ],
    });
  }, []);

  useEffect(() => {
    const editor = new EditorView({ parent: host.current!, state: createState(latest.current.value) });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [createState]);

  // Another document (a tab): a new state, so the undo history and the cursor do not carry over
  const shownKey = useRef(documentKey);
  useEffect(() => {
    if (shownKey.current === documentKey) return;
    shownKey.current = documentKey;
    if (!view.current) return;
    view.current.setState(createState(latest.current.value));
    latest.current.selection?.('');
  }, [documentKey, createState]);

  // The text set from outside (a file, the visual editor, a restored version): not part of the undo history
  useEffect(() => {
    if (view.current) replaceText(view.current, value, undoableValue);
    // `undoableValue` only says how a change is recorded: it never makes one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // The find and replace panel follows the Console's language
  useEffect(() => {
    view.current?.dispatch({ effects: phrasesConf.current.reconfigure(EditorState.phrases.of(JSON.parse(phraseKey))) });
  }, [phraseKey]);

  useEffect(() => {
    view.current?.dispatch({ effects: languageConf.current.reconfigure(languageFor(language, dialect, sqlSchema)) });
  }, [language, dialect, sqlSchema]);

  // The marks are read by the extension through a ref; a new object draws them again
  useEffect(() => {
    marksRef.current = parameterMarks;
    view.current?.dispatch({ effects: refreshMarks.of(null) });
  }, [parameterMarks]);

  const parameterKey = (parameters ?? []).join('\n');
  useEffect(() => {
    view.current?.dispatch({ effects: parametersConf.current.reconfigure(parameterNames.of(parameterKey ? parameterKey.split('\n') : [])) });
  }, [parameterKey]);

  // The run shortcuts exist only while their callback is given
  const hasRun = !!onRun;
  const hasRunStatement = !!onRunStatement;
  useEffect(() => {
    view.current?.dispatch({ effects: runConf.current.reconfigure(runKeymap(hasRun, hasRunStatement, latest)) });
  }, [hasRun, hasRunStatement]);

  useEffect(() => {
    view.current?.dispatch({ effects: readOnlyConf.current.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  useEffect(() => {
    view.current?.dispatch({ effects: placeholderConf.current.reconfigure(placeholder ? placeholderExt(placeholder) : []) });
  }, [placeholder]);

  useEffect(() => {
    view.current?.dispatch({ effects: attributesConf.current.reconfigure(contentAttributes(label)) });
  }, [label]);

  // The problems come with a gutter and tooltips of their own, which an editor without `errors` does not have
  const hasErrors = errors !== undefined;
  useEffect(() => {
    view.current?.dispatch({ effects: lintConf.current.reconfigure(hasErrors ? LINT : []) });
  }, [hasErrors]);

  // `errors` is usually a new array each render: the content decides
  const errorKey = JSON.stringify(errors ?? []);
  useEffect(() => {
    const editor = view.current;
    if (editor && hasErrors) editor.dispatch(setDiagnostics(editor.state, diagnostics(editor.state, JSON.parse(errorKey) as CodeEditorError[])));
  }, [errorKey, hasErrors, value, documentKey]);

  // Only a new key moves the cursor again
  const revealKey = revealLine?.key;
  useEffect(() => {
    const editor = view.current;
    if (!editor || !revealLine) return;
    const doc = editor.state.doc;
    const line = doc.line(Math.min(Math.max(Math.trunc(revealLine.line) || 1, 1), doc.lines));
    const anchor = Math.min(line.from + Math.max(Math.trunc(revealLine.column) - 1 || 0, 0), line.to);
    editor.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
    editor.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey]);

  const style = useMemo(() => (minHeight ? ({ '--code-editor-min-height': minHeight } as React.CSSProperties) : undefined), [minHeight]);
  return <div ref={host} className={`qcli-code-editor${className ? ` ${className}` : ''} min-w-0${fill ? ' h-full' : ''}`} data-fill={fill || undefined} data-language={language} data-dialect={language === 'sql' ? dialect : undefined} data-readonly={readOnly || undefined} style={style} />;
}
