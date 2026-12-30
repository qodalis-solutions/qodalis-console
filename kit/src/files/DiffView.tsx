import { Suspense, lazy } from 'react';
import Spinner from '../components/Spinner';
import { useKitText } from '../i18n/text';
import { HostedDiffView } from '../components/code/HostedCodeEditor';
import type { CodeEditorLanguage } from '../components/code/CodeEditor';

// Set by a module's build (`moduleConfig`): the comparison then comes from the Console shell
declare const __QD_HOSTED_EDITOR__: boolean | undefined;
const HOSTED = typeof __QD_HOSTED_EDITOR__ !== 'undefined' && __QD_HOSTED_EDITOR__;
const Impl = HOSTED ? undefined : lazy(() => import('./DiffViewImpl'));

export interface DiffViewProps {
  /** Left side: what the server has now. */
  original: string;
  /** Right side: what the person typed. */
  modified: string;
  language: CodeEditorLanguage;
  originalLabel: string;
  modifiedLabel: string;
}

/** Two versions of a text side by side (CodeMirror's merge view, read-only), loaded on demand. */
export default function DiffView(props: DiffViewProps) {
  const { t } = useKitText();
  if (!Impl) return <HostedDiffView {...props} />;
  return (
    <Suspense fallback={<div className="flex justify-center p-4 text-subtle"><Spinner label={t('loading')} /></div>}>
      <Impl {...props} />
    </Suspense>
  );
}
