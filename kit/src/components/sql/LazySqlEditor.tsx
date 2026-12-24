import { Suspense, lazy } from 'react';
import type { SqlEditorProps } from './SqlEditor';

// CodeMirror is loaded when an editor first shows (its own chunk, not the main bundle)
const Editor = lazy(() => import('./SqlEditor'));

/** The shared SQL editor, loaded on demand; a plain text area stands in while CodeMirror loads. */
export function SqlEditor(props: SqlEditorProps) {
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
