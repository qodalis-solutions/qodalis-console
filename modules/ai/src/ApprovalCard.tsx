import { useContext, useEffect, useRef, useState } from 'react';
import { AtEndContext } from './useFollowEnd';
import { Badge, OutputBlocks, PRIMARY_BUTTON_CLASS, BUTTON_CLASS, SubmitButton, INPUT_CLASS, useForm } from '@qodalis/console-kit';
import ArgsList from './ArgsList';
import ArgsForm, { argsFrom, fieldsOf, initialValues, rulesFor } from './ArgsForm';
import { errorMessage } from './api';
import type { ToolItem } from './conversation';
import type { Decision } from './useConversation';
import { useI18n } from './i18n';

const isShell = (tool: string) => tool.startsWith('shell_');
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const DANGER_BUTTON_CLASS = 'px-3 py-1.5 text-xs font-medium bg-error text-on-primary enabled:hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error';

/**
 * What a call will do, and the person's answer: Run (once; "Run anyway" for a destructive call), Always allow this tool in
 * this conversation (only when the server says the call can be granted), Don't run, with a reason the person can add. The arguments can be edited first; the
 * server checks and classifies the edited ones again. Run and the grant stay disabled while the edited arguments are not valid.
 */
export default function ApprovalCard({ item, onDecide, onAnswering }: { item: ToolItem; onDecide(decision: Decision): Promise<unknown>; /** Called as the person answers, before anything is disabled, with whether the focus was in the card. */ onAnswering?(hadFocus: boolean): void }) {
  const { t } = useI18n();
  const approval = item.approval!;
  const args = (approval.args ?? {}) as Record<string, unknown>;
  const fields = fieldsOf(args);
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonOpen, setReasonOpen] = useState(false);
  const card = useRef<HTMLFormElement>(null);
  const isAtEnd = useContext(AtEndContext);
  const reasonField = useRef<HTMLInputElement>(null);
  // A card that appears is brought into view where the person reads; the focus stays where it is
  useEffect(() => {
    // Only for a person who is reading the end: someone who scrolled up gets the "New messages" pill instead
    if (isAtEnd()) card.current?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (reasonOpen) reasonField.current?.focus();
  }, [reasonOpen]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Record<string, unknown>>({ initial: initialValues(args), rules: rulesFor(fields) });
  const shell = isShell(approval.tool);
  const destructive = approval.class === 'destructive';

  /** Sends the decision; an approval is sent with the edited arguments only when the person changed some. */
  async function answer(decision: Decision) {
    // Noted now: a button that becomes disabled loses the focus (a browser blurs it), so later the card cannot tell
    onAnswering?.(document.getElementById(form.formId)?.contains(document.activeElement) === true);
    setBusy(true);
    setError(null);
    try {
      await onDecide(decision);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const approve = (scope: 'once' | 'conversation') =>
    form.handleSubmit(values => answer({ decision: 'approve', scope, ...(editing && form.dirty ? { args: argsFrom(values, fields) } : {}) }));
  const off = busy || form.saving;

  return (
    <form ref={card} id={form.formId} onSubmit={approve('once')} role="group" aria-label={t('approval.label', { title: item.name })} className="rounded-lg border border-warning/40 bg-warning/5 p-3 space-y-3 text-sm">
      <div className="space-y-1 rounded outline-none focus-visible:ring-2 focus-visible:ring-primary" data-approval-heading tabIndex={-1}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-text">{t('approval.wants')}</span>
          <span className="font-mono font-medium text-heading">{item.name}</span>
          {destructive ? <Badge variant="error">{t('class.destructive')}</Badge> : <Badge variant="warning">{t('class.change')}</Badge>}
        </div>
        {item.title && item.title !== item.name && <p title={item.title} className="line-clamp-2 text-xs text-muted">{item.title}</p>}
      </div>

      {shell && typeof args.command === 'string' ? (
        <div className="space-y-1">
          <pre className="overflow-x-auto rounded-lg bg-control p-2 font-mono text-xs"><code>{text(args.command)}</code></pre>
          {text(args.cwd) && (
            <p className="text-xs text-muted">
              {t('approval.cwd')}: <code className="font-mono">{text(args.cwd)}</code>
            </p>
          )}
        </div>
      ) : editing ? (
        <ArgsForm form={form} fields={fields} disabled={off} />
      ) : (
        <ArgsList args={args} />
      )}

      {approval.preview && approval.preview.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted">{t('approval.preview')}</p>
          <OutputBlocks blocks={approval.preview} />
        </div>
      )}

      {editing && shell && <ArgsForm form={form} fields={fields} disabled={off} />}
      {fields.length > 0 && (
        <button type="button" onClick={() => { setEditing(!editing); if (editing) form.reset(); }} disabled={off} className="text-xs text-accent underline disabled:opacity-60">
          {editing ? t('approval.useOriginal') : t('approval.edit')}
        </button>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <SubmitButton form={form} savingLabel={t('approval.running')} className={destructive ? DANGER_BUTTON_CLASS : PRIMARY_BUTTON_CLASS} disabled={busy}>
            {destructive ? t('approval.runAnyway') : t('approval.run')}
          </SubmitButton>
          {!shell && approval.canGrant === true && (
            <button type="button" disabled={!form.valid || off} onClick={() => void approve('conversation')()} className={BUTTON_CLASS}>
              {t('approval.runAlways')}
            </button>
          )}
          <button type="button" disabled={off} onClick={() => void answer({ decision: 'deny', ...(reason.trim() ? { reason: reason.trim() } : {}) })} className={BUTTON_CLASS}>
            {t('approval.no')}
          </button>
        </div>
        {reasonOpen ? (
          <label className="block text-xs text-muted">
            {t('approval.reason')}
            <input ref={reasonField} type="text" value={reason} onChange={e => setReason(e.target.value)} disabled={off} className={`${INPUT_CLASS} mt-1`} />
          </label>
        ) : (
          <button type="button" onClick={() => setReasonOpen(true)} disabled={off} className="text-xs text-accent underline disabled:opacity-60">{t('approval.addReason')}</button>
        )}
        {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      </div>
    </form>
  );
}
