import { useUnsavedChanges } from '../extension/useUnsavedChanges';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { CodeEditor } from '../components/code/LazyCodeEditor';
import DiffView from './DiffView';
import { languageForFile } from '../components/code/fileLanguage';
import type { CodeEditorLanguage } from '../components/code/CodeEditor';
import { ErrorState } from '../components/States';
import { Skeleton } from '../components/Skeleton';
import Spinner from '../components/Spinner';
import { errorText } from '../components/errorText';
import { BUTTON_CLASS, PRIMARY_BUTTON_CLASS } from '../form/styles';
import { Switch } from '../form/Switch';
import { useTranslations } from '../i18n/translations';
import { errorCode } from './api';
import messages from './messages';

// The comparison (CodeMirror's merge view) is fetched only when a save finds a conflict

/** Where a {@link FileEditor} gets its text and puts it back; the file's `etag` travels with it so a save never overwrites a newer version unnoticed. */
export interface FileEditorAdapter {
  load(): Promise<{ content: string; etag: string }>;
  /**
   * Saves `content` over the version with `etag`. A newer version on the server must be refused with status 412 (an `ApiError`
   * or anything with `status: 412`). `etag` is `''` when the file no longer exists: create it then.
   */
  save(content: string, etag: string): Promise<{ etag: string }>;
}

export interface FileEditorHandle {
  /** Whether the text differs from the last saved or loaded version (a host guards closing and navigating with it). */
  isDirty(): boolean;
  /** The text as it is in the editor now. */
  getText(): string;
  /** Saves now; resolves true when the file was saved (false: nothing to save, a failure or a conflict the person must resolve). */
  save(): Promise<boolean>;
  /** Drops the changes. */
  revert(): void;
}

export interface FileEditorProps {
  adapter: FileEditorAdapter;
  /** The file's name: its extension picks the language, and it names the editor. */
  name: string;
  mime?: string;
  /** Overrides the language picked from the name. */
  language?: CodeEditorLanguage;
  readOnly?: boolean;
  /** Starts with word wrap on (default); the person can turn it off. */
  wordWrap?: boolean;
  /** Fills the height of its parent. */
  fill?: boolean;
  minHeight?: string;
  /** Called whenever the file starts or stops differing from its saved version. */
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (etag: string) => void;
  editorRef?: Ref<FileEditorHandle>;
}

type Remote = { content: string; etag: string } | null;

function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/**
 * Edits one text file with the shared code editor: dirty state, Save (Ctrl/⌘+S), Revert, a guard against closing the tab
 * with unsaved changes, and, when the server refuses the save because the file changed meanwhile (412), a side-by-side
 * comparison with "Overwrite" and "Reload". The adapter must be stable (memoize it): a new one reloads the file.
 */
export function FileEditor({ adapter, name, mime, language, readOnly = false, wordWrap = true, fill, minHeight, onDirtyChange, onSaved, editorRef }: FileEditorProps) {
  const { t } = useTranslations(messages);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState<{ content: string; etag: string }>({ content: '', etag: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ remote: Remote } | null>(null);
  const [overwriting, setOverwriting] = useState(false);
  const [wrap, setWrap] = useState(wordWrap);
  const [attempt, setAttempt] = useState(0);
  // Counts the files opened: a new one starts a new editor document (no undo history of the previous file)
  const [opened, setOpened] = useState(0);
  const dirty = phase === 'ready' && text !== saved.content;

  const latest = useRef({ text, saved, saving, dirty, adapter, readOnly, onSaved, onDirtyChange });
  useEffect(() => {
    latest.current = { text, saved, saving, dirty, adapter, readOnly, onSaved, onDirtyChange };
  });

  // Another adapter (another file) or a Retry starts over: show it loading, without the previous file's state
  const [loadKey, setLoadKey] = useState({ adapter, attempt });
  if (loadKey.adapter !== adapter || loadKey.attempt !== attempt) {
    setLoadKey({ adapter, attempt });
    setPhase('loading');
    setLoadError(null);
    setConflict(null);
    setSaveError(null);
  }
  useEffect(() => {
    let stale = false;
    adapter.load().then(
      loaded => {
        if (stale) return;
        setText(loaded.content);
        setSaved(loaded);
        setOpened(n => n + 1);
        setPhase('ready');
      },
      error => {
        if (stale) return;
        setLoadError(error);
        setPhase('error');
      },
    );
    return () => { stale = true; };
  }, [adapter, attempt]);

  const reportedDirty = useRef(false);
  useEffect(() => {
    if (reportedDirty.current === dirty) return;
    reportedDirty.current = dirty;
    latest.current.onDirtyChange?.(dirty);
  }, [dirty]);

  // Closing or reloading the tab with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  const save = useCallback(async (): Promise<boolean> => {
    const now = latest.current;
    if (!now.dirty || now.saving || now.readOnly) return false;
    setSaving(true);
    setSaveError(null);
    const content = now.text;
    try {
      const done = await now.adapter.save(content, now.saved.etag);
      setSaved({ content, etag: done.etag });
      now.onSaved?.(done.etag);
      return true;
    } catch (error) {
      if (statusOf(error) === 412 || errorCode(error) === 'conflict' || errorCode(error) === 'exists') {
        // Someone else saved first (412), or created the file while a new one was being written (409 `exists`): fetch their version to compare with
        try {
          setConflict({ remote: await now.adapter.load() });
        } catch (loadFailure) {
          if (statusOf(loadFailure) === 404) setConflict({ remote: null });
          else setSaveError(errorText(loadFailure));
        }
      } else {
        setSaveError(errorText(error));
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const revert = useCallback(() => {
    setText(latest.current.saved.content);
    setSaveError(null);
  }, []);

  useImperativeHandle(editorRef, () => ({ isDirty: () => latest.current.dirty, getText: () => latest.current.text, save, revert }), [save, revert]);
  // The Console asks before an in-app navigation leaves unsaved text
  useUnsavedChanges(dirty);

  async function overwrite() {
    if (!conflict) return;
    setOverwriting(true);
    try {
      const done = await adapter.save(text, conflict.remote?.etag ?? '');
      setSaved({ content: text, etag: done.etag });
      setConflict(null);
      onSaved?.(done.etag);
    } catch (error) {
      // Changed again while the person looked at the comparison: show the newest version
      if (statusOf(error) === 412 || errorCode(error) === 'conflict') {
        try {
          setConflict({ remote: await adapter.load() });
        } catch {
          setSaveError(errorText(error));
        }
      } else {
        setSaveError(errorText(error));
      }
    } finally {
      setOverwriting(false);
    }
  }

  function reload() {
    if (!conflict?.remote) return;
    setText(conflict.remote.content);
    setSaved(conflict.remote);
    setConflict(null);
    setSaveError(null);
  }

  const resolved: CodeEditorLanguage = language ?? languageForFile(name, mime);

  if (phase === 'loading') {
    return (
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-64 w-full" />
        <span role="status" className="sr-only">{t('files.editorLoading')}</span>
      </div>
    );
  }
  if (phase === 'error') {
    const code = errorCode(loadError);
    const status = statusOf(loadError);
    const title = status === 413 || code === 'too_large' ? t('files.editorTooLarge') : status === 415 || code === 'not_text' ? t('files.editorNotText') : t('files.editorLoadFailed');
    const known = title !== t('files.editorLoadFailed');
    return <ErrorState title={title} error={known ? undefined : loadError} onRetry={known ? undefined : () => setAttempt(n => n + 1)} />;
  }

  const status = saving ? t('files.editorSaving') : dirty ? t('files.editorUnsaved') : t('files.editorSaved');
  return (
    <div className={`flex flex-col gap-2 min-w-0${fill ? ' h-full' : ''}`}>
      <div role="toolbar" aria-label={t('files.editorToolbar')} className="flex flex-wrap items-center gap-2">
        {!readOnly && (
          <>
            <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={!dirty || saving || !!conflict} onClick={() => void save()}>
              {saving ? <span className="inline-flex items-center gap-1.5"><Spinner />{t('files.editorSaving')}</span> : t('files.editorSave')}
            </button>
            <button type="button" className={BUTTON_CLASS} disabled={!dirty || saving} onClick={revert}>{t('files.editorRevert')}</button>
          </>
        )}
        <span role="status" aria-live="polite" className={`text-xs ${dirty ? 'text-warning' : 'text-subtle'}`}>{readOnly ? '' : status}</span>
        <span className="ml-auto"><Switch checked={wrap} onChange={setWrap} label={t('files.editorWrap')} className="text-xs" /></span>
      </div>

      {saveError && <p role="alert" className="text-xs text-error break-words">{t('files.editorSaveFailed', { message: saveError })}</p>}

      {conflict && (
        <section role="alertdialog" aria-labelledby="file-conflict-title" aria-describedby="file-conflict-hint" className="rounded-lg border border-warning/40 bg-warning/[0.06] p-3 space-y-2">
          <h3 id="file-conflict-title" className="text-sm font-medium text-heading">{t('files.conflictTitle')}</h3>
          <p id="file-conflict-hint" className="text-xs text-muted">{conflict.remote ? t('files.conflictHint') : t('files.conflictGone')}</p>
          {conflict.remote && (
            <>
              <div className="grid grid-cols-2 gap-2 text-xs font-medium text-muted"><span>{t('files.conflictServer')}</span><span>{t('files.conflictMine')}</span></div>
              <DiffView original={conflict.remote.content} modified={text} language={resolved} originalLabel={t('files.conflictServer')} modifiedLabel={t('files.conflictMine')} />
            </>
          )}
          <div className="flex flex-wrap gap-2 justify-end">
            {conflict.remote && <button type="button" className={BUTTON_CLASS} disabled={overwriting} onClick={reload}>{t('files.conflictReload')}</button>}
            <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={overwriting} onClick={() => void overwrite()}>
              {overwriting ? t('files.conflictOverwriting') : t('files.conflictOverwrite')}
            </button>
          </div>
        </section>
      )}

      <div className={fill ? 'min-h-0 flex-1' : undefined}>
        <CodeEditor
          language={resolved}
          value={text}
          onChange={setText}
          readOnly={readOnly || !!conflict}
          label={name}
          wordWrap={wrap}
          onSave={readOnly ? undefined : () => void save()}
          fill={fill}
          minHeight={minHeight}
          documentKey={String(opened)}
        />
      </div>
    </div>
  );
}
