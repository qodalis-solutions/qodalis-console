import { Suspense, lazy } from 'react';
import { SkeletonGroup, Skeleton } from '../Skeleton';
import type { CodeEditorProps } from './CodeEditor';

// CodeMirror is loaded when an editor first shows (its own chunk, not the main bundle)
const Editor = lazy(() => import('./CodeEditor'));

/** The shared YAML/JSON editor, loaded on demand; a placeholder of the same height stands in while CodeMirror loads. */
export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense
      fallback={
        <SkeletonGroup className="rounded-lg border border-border bg-control p-3" >
          <div style={{ minHeight: props.minHeight ?? '14rem' }} className="space-y-2">
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        </SkeletonGroup>
      }
    >
      <Editor {...props} />
    </Suspense>
  );
}
