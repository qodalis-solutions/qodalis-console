import { Suspense, lazy } from 'react';
import type { SqlEditorProps } from './SqlEditor';
import { HostedCodeEditor } from '../code/HostedCodeEditor';

// Set by the build of a module that bundles its own copy of the kit (`__QD_HOSTED_EDITOR__`, see LazyCodeEditor): the
// editor then comes from the Console shell and CodeMirror is not in the module (this file must not import it)
declare const __QD_HOSTED_EDITOR__: boolean | undefined;
const HOSTED = typeof __QD_HOSTED_EDITOR__ !== 'undefined' && __QD_HOSTED_EDITOR__;

// CodeMirror is loaded when an editor first shows (its own chunk, not the main bundle)
const Editor = HOSTED ? undefined : lazy(() => import('./SqlEditor'));

/** The shared SQL editor, loaded on demand; a plain text area stands in while CodeMirror loads. */
export function SqlEditor(props: SqlEditorProps) {
  if (!Editor) {
    const { value, onChange, onRun, dialect, schema, placeholder, ariaLabel, parameters } = props;
    // The same props `SqlEditor` gives the code editor
    return (
      <HostedCodeEditor
        language="sql" value={value} onChange={onChange} onRun={onRun} dialect={dialect} sqlSchema={schema}
        parameters={parameters} undoableValue placeholder={placeholder} label={ariaLabel} minHeight="9rem" className="qd-sql-editor"
      />
    );
  }
  return (
    <Suspense
      fallback={
        <textarea
          aria-label={props.ariaLabel}
          value={props.value}
          onChange={e => props.onChange(e.target.value)}
          placeholder={props.placeholder}
          rows={6}
          spellCheck={false}
          className="w-full px-3 py-2 text-xs font-mono bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
        />
      }
    >
      <Editor {...props} />
    </Suspense>
  );
}
