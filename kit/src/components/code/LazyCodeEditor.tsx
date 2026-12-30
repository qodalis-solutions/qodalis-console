import { Suspense, lazy } from 'react';
import Spinner from '../Spinner';
import { useKitText } from '../../i18n/text';
import type { CodeEditorProps } from './CodeEditor';
import { HostedCodeEditor } from './HostedCodeEditor';

// Set by a module's build (`moduleConfig`): the editor then comes from the Console shell, and CodeMirror is not in the module
declare const __QD_HOSTED_EDITOR__: boolean | undefined;
const HOSTED = typeof __QD_HOSTED_EDITOR__ !== 'undefined' && __QD_HOSTED_EDITOR__;

// CodeMirror is loaded when an editor first shows (its own chunk, not the main bundle)
const Editor = HOSTED ? undefined : lazy(() => import('./CodeEditor'));

function Loading({ minHeight }: { minHeight?: string }) {
  const { t } = useKitText();
  return (
    <div
      style={{ minHeight: minHeight ?? '14rem' }}
      className="w-full flex items-center justify-center bg-field border border-field-border rounded-lg text-subtle"
    >
      <Spinner label={t('loading')} />
    </div>
  );
}

/** The shared code editor, loaded on demand; a placeholder of `minHeight` stands in while CodeMirror loads. */
export function CodeEditor(props: CodeEditorProps) {
  if (!Editor) return <HostedCodeEditor {...props} />;
  return (
    <Suspense fallback={<Loading minHeight={props.minHeight} />}>
      <Editor {...props} />
    </Suspense>
  );
}
