import { useEffect, useRef, useState } from 'react';
import { INPUT_CLASS, BUTTON_CLASS, PRIMARY_BUTTON_CLASS, required, useForm } from '@qodalis/console-kit';
import { PaperclipIcon, SendIcon, StopIcon } from './icons';
import type { Attachment, Capabilities, MessageContext } from './api';
import { useI18n } from './i18n';

export const MAX_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const IMAGES = 'image/png,image/jpeg,image/webp,image/gif';

/** The file's bytes as base64 (the part of a data URL after the comma). */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * The message field of the panel: text (Enter sends, Shift+Enter breaks the line), the page the person is on as a chip they can remove,
 * attached files (only when the model reads images or files) and Send, which is disabled while the message is empty and becomes Stop while a turn runs.
 * The field grows with its text up to about eight rows. Send is a plain button, not the kit's `SubmitButton`: that one explains a disabled state
 * with "Fill in: Message", noise in a chat.
 */
export default function Composer({
  running, disabled = false, capabilities, chip, onRemoveChip, onSend, onStop,
}: {
  running: boolean;
  /** Nothing can be typed or sent (the server restarts). */
  disabled?: boolean;
  capabilities?: Capabilities;
  /** The page the message is about, shown as "About: flow Invoice reminders"; removing it sends the message without it. */
  chip?: NonNullable<MessageContext['page']>;
  onRemoveChip(): void;
  /** Resolves true when the message was taken (the field is emptied), false when it was refused (the text stays). */
  onSend(text: string, attachments: Attachment[]): Promise<boolean>;
  onStop(): void;
}) {
  const { t } = useI18n();
  const form = useForm({ initial: { text: '' }, rules: { text: required() } });
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = form.values.text;
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const images = capabilities?.images === true;
  const files = capabilities?.files === true;
  // A model without file support still gets a text file (the server puts it into the message as text)
  const accept = [images ? IMAGES : '', files ? 'application/pdf,text/*' : '', images && !files ? 'text/*' : ''].filter(Boolean).join(',');

  async function attach(list: FileList | null) {
    setProblem(null);
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;
    if (attachments.length + picked.length > MAX_ATTACHMENTS) return setProblem(t('attach.tooMany', { max: MAX_ATTACHMENTS }));
    const added: Attachment[] = [];
    for (const file of picked) {
      if (file.size > MAX_ATTACHMENT_BYTES) return setProblem(t('attach.tooBig', { name: file.name }));
      try {
        added.push({ kind: file.type.startsWith('image/') ? 'image' : 'file', name: file.name, mediaType: file.type || 'application/octet-stream', data: await readBase64(file) });
      } catch {
        return setProblem(t('attach.unreadable', { name: file.name }));
      }
    }
    setAttachments(prev => [...prev, ...added]);
  }

  const submit = form.handleSubmit(async ({ text }) => {
    if (await onSend(text.trim(), attachments)) {
      form.reset();
      setAttachments([]);
    }
  });

  return (
    <form id={form.formId} onSubmit={submit} className="space-y-2 border-t border-border p-3">
      {chip && (
        <div className="inline-flex max-w-full items-center gap-1 rounded-full bg-control px-2.5 py-1 text-xs text-text">
          <span className="truncate">{t('chip', { kind: chip.kind, title: chip.title })}</span>
          <button type="button" onClick={onRemoveChip} aria-label={t('chip.remove')} className="shrink-0 text-muted hover:text-text">
            <span aria-hidden>✕</span>
          </button>
        </div>
      )}
      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {attachments.map(a => (
            <li key={a.name} className="inline-flex items-center gap-1 rounded-full bg-control px-2 py-0.5 text-xs">
              <span className="truncate">{a.name}</span>
              <button type="button" aria-label={t('attach.remove', { name: a.name })} onClick={() => setAttachments(prev => prev.filter(x => x !== a))} className="text-muted hover:text-text">
                <span aria-hidden>✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={field}
        disabled={disabled}
        {...form.field('text')}
        aria-label={t('message')}
        placeholder={t('message.placeholder')}
        rows={1}
        style={{ maxHeight: '10rem' }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (form.valid && !running && !disabled && !form.saving) void submit();
          }
        }}
        className={`${INPUT_CLASS} resize-none overflow-y-auto`}
      />
      {problem && <p role="alert" className="text-xs text-error">{problem}</p>}
      <div className="flex items-center gap-2">
        {(images || files) && (
          <>
            <input ref={picker} type="file" multiple accept={accept} aria-label={t('attach')} className="sr-only" tabIndex={-1} onChange={e => { void attach(e.target.files); e.target.value = ''; }} />
            <button type="button" onClick={() => picker.current?.click()} title={t('attach.button')} aria-label={t('attach.button')} className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-control hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              <PaperclipIcon />
            </button>
          </>
        )}
        <span className="min-w-0 flex-1 truncate text-[11px] text-subtle">{t('composer.hint')}</span>
        {running ? (
          <button type="button" onClick={onStop} className={`${BUTTON_CLASS} inline-flex items-center gap-1.5 border border-border bg-transparent`}>
            <StopIcon width={12} height={12} />{t('stop')}
          </button>
        ) : (
          <button type="submit" form={form.formId} disabled={!form.valid || form.saving || disabled} className={`${PRIMARY_BUTTON_CLASS} inline-flex items-center gap-1.5`}>
            {form.saving ? t('sending') : <>{t('send')}<SendIcon width={12} height={12} /></>}
          </button>
        )}
      </div>
    </form>
  );
}
