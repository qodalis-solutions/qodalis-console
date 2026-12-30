/**
 * Two versions of a text side by side (CodeMirror's merge view, read-only), the changed lines marked. Loaded on demand with the
 * rest of CodeMirror by `FileEditor` when a save finds the file changed on the server.
 */
import { useEffect, useRef } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { MergeView } from '@codemirror/merge';
import { syntaxHighlighting } from '@codemirror/language';
import { highlight, theme, v } from '../components/code/editorTheme';
import { isLoadedLanguage } from '../components/code/fileLanguage';
import { loadLanguage } from '../components/code/loadLanguage';
import type { CodeEditorLanguage } from '../components/code/CodeEditor';

const mergeTheme = EditorView.theme({
  '.cm-scroller': { maxHeight: '50vh', minHeight: '10rem' },
  '.cm-changedLine, .cm-insertedLine': { backgroundColor: `color-mix(in srgb, ${v('success')} 12%, transparent)` },
  '.cm-deletedLine, .cm-deletedChunk': { backgroundColor: `color-mix(in srgb, ${v('error')} 12%, transparent)` },
  '.cm-deletedChunk .cm-deletedLine': { backgroundColor: 'transparent' },
  '.cm-changedText, .cm-insertedLine .cm-changedText': { background: `color-mix(in srgb, ${v('success')} 35%, transparent)` },
  '.cm-deletedChunk .cm-changedText': { background: `color-mix(in srgb, ${v('error')} 35%, transparent)` },
  '.cm-changeGutter': { width: '0.25rem' },
  '.cm-merge-a .cm-changedLine': { backgroundColor: `color-mix(in srgb, ${v('error')} 12%, transparent)` },
  '.cm-merge-a .cm-changedText': { background: `color-mix(in srgb, ${v('error')} 35%, transparent)` },
});

export interface DiffViewProps {
  /** Left side: what the server has now. */
  original: string;
  /** Right side: what the person typed. */
  modified: string;
  language: CodeEditorLanguage;
  originalLabel: string;
  modifiedLabel: string;
}

export default function DiffView({ original, modified, language, originalLabel, modifiedLabel }: DiffViewProps) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stale = false;
    let merge: MergeView | undefined;
    const build = (languageExtension: Extension) => {
      if (stale || !host.current) return;
      const side = (label: string): Extension[] => [
        lineNumbers(), syntaxHighlighting(highlight), theme, mergeTheme, EditorView.lineWrapping, languageExtension,
        EditorState.readOnly.of(true),
        EditorView.contentAttributes.of({ 'aria-label': label, role: 'textbox', 'aria-readonly': 'true', 'aria-multiline': 'true' }),
      ];
      merge = new MergeView({
        a: { doc: original, extensions: side(originalLabel) },
        b: { doc: modified, extensions: side(modifiedLabel) },
        parent: host.current,
        highlightChanges: true,
        gutter: true,
      });
    };
    // The language's chunk first, so the sides start highlighted; without it (offline) the diff is plain
    if (isLoadedLanguage(language)) void loadLanguage(language).then(build, () => build([]));
    else build([]);
    return () => {
      stale = true;
      merge?.destroy();
    };
  }, [original, modified, language, originalLabel, modifiedLabel]);
  return <div ref={host} className="qd-diff-view grid" data-testid="diff-view" />;
}
