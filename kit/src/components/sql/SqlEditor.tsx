/**
 * The shared SQL editor (CodeMirror 6; the data explorer and the reports builder use it). The kit exports it lazily
 * (`SqlEditor`, see LazySqlEditor) so CodeMirror stays out of the main bundle; colors come from the Console's theme
 * variables, so it follows the light/dark scheme by itself.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Compartment, EditorState, Facet, Prec } from '@codemirror/state';
import {
  EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers,
  placeholder as placeholderExt,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { MSSQL, MySQL, PostgreSQL, SQLite, StandardSQL, sql, type SQLDialect, type SQLNamespace } from '@codemirror/lang-sql';
import { tags } from '@lezer/highlight';
import type { SqlDialectName, SqlNamespace } from './sqlDialect';

export interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Ctrl+Enter / ⌘+Enter. */
  onRun: () => void;
  dialect: SqlDialectName;
  /** Tables and columns for completion ({@link toCompletionSchema}). */
  schema?: Record<string, SqlNamespace>;
  placeholder?: string;
  ariaLabel: string;
  /** Query parameter names offered as `@name` completions (a report's parameters). */
  parameters?: string[];
}

const DIALECTS: Record<SqlDialectName, SQLDialect> = {
  postgresql: PostgreSQL, mysql: MySQL, sqlite: SQLite, mssql: MSSQL, standard: StandardSQL,
};

const v = (token: string) => `var(--qcli-${token})`;

const theme = EditorView.theme({
  '&': { color: v('text'), backgroundColor: v('field'), borderRadius: '0.5rem', border: `1px solid ${v('field-border')}`, fontSize: '0.75rem' },
  '&.cm-focused': { outline: 'none', borderColor: v('primary'), boxShadow: `0 0 0 1px ${v('primary')}` },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.6', minHeight: '9rem', maxHeight: '50vh' },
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
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', maxHeight: '14rem' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '0.15rem 0.5rem !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: `color-mix(in srgb, ${v('primary')} 25%, transparent)`, color: v('heading') },
  '.cm-completionDetail': { color: v('subtle'), fontStyle: 'normal', marginLeft: '0.75rem' },
  '.cm-completionMatchedText': { color: v('accent'), textDecoration: 'none' },
});

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: v('primary'), fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: v('success') },
  { tag: [tags.number, tags.bool, tags.null], color: v('warning') },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: v('subtle'), fontStyle: 'italic' },
  { tag: [tags.typeName, tags.standard(tags.name)], color: v('info') },
  { tag: [tags.special(tags.name), tags.quote], color: v('accent') },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: v('muted') },
]);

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

function language(dialect: SqlDialectName, schema: Record<string, SqlNamespace> | undefined) {
  return sql({ dialect: DIALECTS[dialect], schema: schema as SQLNamespace | undefined, upperCaseKeywords: true });
}

export default function SqlEditor({ value, onChange, onRun, dialect, schema, placeholder, ariaLabel, parameters }: SqlEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageConf = useRef(new Compartment());
  const placeholderConf = useRef(new Compartment());
  // Latest callbacks, read by the extensions created once
  const callbacks = useRef({ onChange, onRun });
  const parametersConf = useRef(new Compartment());
  useLayoutEffect(() => {
    callbacks.current = { onChange, onRun };
  });

  useEffect(() => {
    const run = () => {
      callbacks.current.onRun();
      return true;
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
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion({ icons: false }),
          highlightActiveLine(),
          EditorView.lineWrapping,
          Prec.highest(keymap.of([{ key: 'Mod-Enter', run, preventDefault: true }])),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
          EditorState.languageData.of(() => PARAMETER_DATA),
          parametersConf.current.of(parameterNames.of(parameters ?? [])),
          syntaxHighlighting(highlight),
          theme,
          languageConf.current.of(language(dialect, schema)),
          placeholderConf.current.of(placeholder ? placeholderExt(placeholder) : []),
          EditorView.contentAttributes.of({
            'aria-label': ariaLabel, 'aria-multiline': 'true', role: 'textbox',
            autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'enter',
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged) callbacks.current.onChange(update.state.doc.toString());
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

  // A value set from outside (template, "Query this table", another source's query)
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current !== value) editor.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: languageConf.current.reconfigure(language(dialect, schema)) });
  }, [dialect, schema]);

  const parameterKey = (parameters ?? []).join('\n');
  useEffect(() => {
    view.current?.dispatch({ effects: parametersConf.current.reconfigure(parameterNames.of(parameterKey ? parameterKey.split('\n') : [])) });
  }, [parameterKey]);

  useEffect(() => {
    view.current?.dispatch({ effects: placeholderConf.current.reconfigure(placeholder ? placeholderExt(placeholder) : []) });
  }, [placeholder]);

  return <div ref={host} className="qcli-sql-editor min-w-0" data-dialect={dialect} />;
}
