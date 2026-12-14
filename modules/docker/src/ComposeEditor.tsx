import { useEffect, useRef, useState } from 'react';
import { FormField, Modal, Spinner, SubmitButton, custom, errorText, pattern, required, useForm } from '@qodalis/console-kit';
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
  const editing = target.kind === 'edit' ? target.name : null;
  // A new stack starts from an editable starter file (real content, not a placeholder)
  const form = useForm({
    initial: { name: '', content: editing ? '' : starterCompose() },
    rules: {
      name: editing ? [] : [required(), pattern(STACK_NAME, t('docker.stackNameInvalid')), custom<string, { name: string; content: string }>(v => taken.includes(v.trim()) && t('docker.stackNameTaken'))],
      content: required(),
    },
  });
  const { name, content } = form.values;
  const setContent = (value: string) => form.setValue('content', value);
  // Which button was pressed: both submit the form
  const deploy = useRef(false);
  const [loading, setLoading] = useState(editing !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'deploy' | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) return;
    let live = true;
    getStack(api, editing, host)
      .then(res => live && form.setValue('content', res.composeFile?.content ?? ''))
      .catch(e => live && setLoadError(errorText(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, host, editing]);

  const stackName = editing ?? name.trim();
  const blocked = loading || !!loadError || busy !== null;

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
          <SubmitButton form={form} labels={LABELS(t)} className={BUTTON} disabled={blocked} onClick={() => (deploy.current = false)}>{busy === 'save' ? t('docker.saving') : t('docker.save')}</SubmitButton>
          <SubmitButton form={form} labels={LABELS(t)} className={PRIMARY_BUTTON} disabled={blocked} onClick={() => (deploy.current = true)}>{busy === 'deploy' ? t('docker.saving') : t('docker.saveDeploy')}</SubmitButton>
        </>
      }
    >
      {/* The request runs outside the form's own save, which would label both buttons "Saving": each button shows its own progress */}
      <form id={form.formId} noValidate onSubmit={e => void form.handleSubmit(() => void submit(deploy.current))(e)} className="space-y-3">
        {!editing && (
          <FormField form={form} name="name" label={t('docker.stackName')} hint={t('docker.stackNameHint')}>
            {p => <input {...p} className={INPUT} autoFocus autoComplete="off" spellCheck={false} maxLength={63} />}
          </FormField>
        )}
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted"><Spinner />{t('docker.loading')}</div>
        ) : loadError ? (
          <p role="alert" className="text-sm text-error break-all">{loadError}</p>
        ) : (
          <FormField form={form} name="content" label={t('docker.composeYaml')}>
            {p => (
            <textarea
              {...p}
              ref={area}
              onKeyDown={onKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              className={`${INPUT} min-h-[16rem] sm:min-h-[22rem] resize-y font-mono text-xs leading-5 whitespace-pre overflow-auto`}
            />
            )}
          </FormField>
        )}
        {error && <pre role="alert" className="m-0 p-2 rounded-lg bg-control text-xs font-mono text-error whitespace-pre-wrap break-words max-h-48 overflow-auto">{error}</pre>}
      </form>
    </Modal>
  );
}

const LABELS = (t: ReturnType<typeof useI18n>['t']) => ({ name: t('docker.stackName'), content: t('docker.composeYaml') });
