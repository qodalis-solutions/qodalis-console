import { useEffect, useRef, useState } from 'react';
import { Modal, Spinner, errorText } from '@qodalis/console-kit';
import { getStack, putStackCompose, stackUp, type Operation } from './api';
import { useApi, useDocker } from './DockerContext';
import { STACK_NAME } from './format';
import { useI18n } from './i18n';
import { starterCompose } from './rules';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';

/** What the editor works on: a new stack (a name to type) or the file of an existing one. */
export type EditorTarget = { kind: 'new' } | { kind: 'edit'; name: string };

interface Props {
  target: EditorTarget | null;
  /** Names of the stacks that exist (a new stack cannot take one). */
  taken: string[];
  onClose: () => void;
  /** The file was saved; `operation` is the deploy that started when "Save and deploy" was used. */
  onSaved: (name: string, operation?: Operation) => void;
  /** "Save and deploy" saved the file but the deploy was refused: the server's text. */
  onDeployFailed: (name: string, message: string) => void;
}

/**
 * The compose file editor: a monospace textarea (Tab inserts two spaces; Shift+Tab leaves it, so the keyboard is not
 * trapped), Save and Save and deploy. A refused file (400 with compose's message) is shown under the editor, text kept.
 */
export default function ComposeEditor(props: Props) {
  const { target } = props;
  // Mounted per target, so every opening starts from a clean state
  return target ? <EditorModal key={target.kind === 'edit' ? target.name : '\0new'} {...props} target={target} /> : null;
}

function EditorModal({ target, taken, onClose, onSaved, onDeployFailed }: Props & { target: EditorTarget }) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const [name, setName] = useState('');
  const editing = target.kind === 'edit' ? target.name : null;
  // A new stack starts from an editable starter file (real content, not a placeholder)
  const [content, setContent] = useState(() => (editing ? '' : starterCompose()));
  const [loading, setLoading] = useState(editing !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'deploy' | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) return;
    let live = true;
    getStack(api, editing, host)
      .then(res => live && setContent(res.composeFile?.content ?? ''))
      .catch(e => live && setLoadError(errorText(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [api, host, editing]);

  const trimmed = name.trim();
  const nameError = editing || !trimmed ? null : !STACK_NAME.test(trimmed) ? t('docker.stackNameInvalid') : taken.includes(trimmed) ? t('docker.stackNameTaken') : null;
  const stackName = editing ?? trimmed;
  const ready = !!stackName && !nameError && content.trim() !== '' && !loading && !loadError && busy === null;

  const submit = async (deploy: boolean) => {
    setError(null);
    setBusy(deploy ? 'deploy' : 'save');
    try {
      await putStackCompose(api, stackName, content, host);
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
      return;
    }
    if (!deploy) {
      setBusy(null);
      onSaved(stackName);
      return;
    }
    try {
      const { operation } = await stackUp(api, stackName, { pull: false }, host);
      setBusy(null);
      onSaved(stackName, operation);
    } catch (e) {
      setBusy(null);
      onDeployFailed(stackName, errorText(e));
    }
  };

  // Tab inserts two spaces; the change goes through the DOM so undo and the caret behave
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end');
    setContent(el.value);
  };

  return (
    <Modal
      open
      onClose={() => busy === null && onClose()}
      title={editing ? t('docker.editStackTitle', { name: editing }) : t('docker.newStack')}
      size="lg"
      actions={
        <>
          <button type="button" className={BUTTON} disabled={busy !== null} onClick={onClose}>{t('docker.cancel')}</button>
          <button type="button" className={BUTTON} disabled={!ready} onClick={() => void submit(false)}>{busy === 'save' ? t('docker.saving') : t('docker.save')}</button>
          <button type="button" className={PRIMARY_BUTTON} disabled={!ready} onClick={() => void submit(true)}>{busy === 'deploy' ? t('docker.saving') : t('docker.saveDeploy')}</button>
        </>
      }
    >
      <div className="space-y-3">
        {!editing && (
          <div className="space-y-1">
            <label htmlFor="docker-stack-name" className="block text-xs text-muted">{t('docker.stackName')}</label>
            <input id="docker-stack-name" value={name} onChange={e => setName(e.target.value)} className={INPUT} autoFocus autoComplete="off" spellCheck={false} maxLength={63} aria-invalid={nameError ? true : undefined} aria-describedby="docker-stack-name-hint" />
            <span id="docker-stack-name-hint" className={nameError ? 'block text-xs text-error' : 'block text-xs text-subtle'}>{nameError ?? t('docker.stackNameHint')}</span>
          </div>
        )}
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted"><Spinner />{t('docker.loading')}</div>
        ) : loadError ? (
          <p role="alert" className="text-sm text-error break-all">{loadError}</p>
        ) : (
          <label className="block text-xs text-muted space-y-1">
            {t('docker.composeYaml')}
            <textarea
              ref={area}
              value={content}
              onChange={e => setContent(e.target.value)}
              onKeyDown={onKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              className={`${INPUT} min-h-[16rem] sm:min-h-[22rem] resize-y font-mono text-xs leading-5 whitespace-pre overflow-auto`}
            />
          </label>
        )}
        {error && <pre role="alert" className="m-0 p-2 rounded-lg bg-control text-xs font-mono text-error whitespace-pre-wrap break-words max-h-48 overflow-auto">{error}</pre>}
      </div>
    </Modal>
  );
}
