import { useState } from 'react';
import { Badge, OutputBlocks, PRIMARY_BUTTON_CLASS, BUTTON_CLASS, SubmitButton, INPUT_CLASS, useForm } from '@qodalis/console-kit';
import ArgsForm, { argsFrom, fieldsOf, initialValues, rulesFor } from './ArgsForm';
import { errorMessage } from './api';
import type { ToolItem } from './conversation';
import type { Decision } from './useConversation';
import { useI18n } from './i18n';

const isShell = (tool: string) => tool.startsWith('shell_');
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * What a call will do, and the person's answer: Run (once), Run and don't ask again for this tool in this conversation (only
 * when the server says the call can be granted), No with an optional reason. The arguments can be edited first; the
 * server checks and classifies the edited ones again. Run and the grant stay disabled while the edited arguments are not valid.
 */
export default function ApprovalCard({ item, onDecide }: { item: ToolItem; onDecide(decision: Decision): Promise<unknown> }) {
  const { t } = useI18n();
  const approval = item.approval!;
  const args = (approval.args ?? {}) as Record<string, unknown>;
  const fields = fieldsOf(args);
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Record<string, unknown>>({ initial: initialValues(args), rules: rulesFor(fields) });
  const shell = isShell(approval.tool);
  const destructive = approval.class === 'destructive';

  /** Sends the decision; an approval is sent with the edited arguments only when the person changed some. */
  async function answer(decision: Decision) {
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
    <form id={form.formId} onSubmit={approve('once')} role="group" aria-label={t('approval.label', { title: item.title })} className="rounded-lg border border-warning/40 bg-warning/5 p-3 space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-heading">{item.title}</span>
        {destructive ? <Badge variant="error">{t('class.destructive')}</Badge> : <Badge variant="warning">{t('class.change')}</Badge>}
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
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          {fields.map(({ name }) => (
            <div key={name} className="contents">
              <dt className="text-muted">{name}</dt>
              <dd className="font-mono text-text break-all">{typeof args[name] === 'string' ? (args[name] as string) : JSON.stringify(args[name])}</dd>
            </div>
          ))}
        </dl>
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
        <label className="block text-xs text-muted">
          {t('approval.reason')}
          <input type="text" value={reason} onChange={e => setReason(e.target.value)} disabled={off} className={`${INPUT_CLASS} mt-1`} />
        </label>
        <div className="flex flex-wrap gap-2">
          <SubmitButton form={form} savingLabel={t('approval.running')} className={PRIMARY_BUTTON_CLASS} disabled={busy}>
            {t('approval.run')}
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
        {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      </div>
    </form>
  );
}
