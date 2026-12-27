import { useEffect, useRef } from 'react';
import type { DataExplorerConfirmation } from '../api';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';

const KIND_LABELS = {
  insert: 'editor.confirmKind_insert', update: 'editor.confirmKind_update', delete: 'editor.confirmKind_delete', ddl: 'editor.confirmKind_ddl',
} as const;

export interface ConfirmWritesProps {
  confirmation: DataExplorerConfirmation;
  /** The earlier confirmation expired (or was refused): this one is new. */
  renewed?: boolean;
  /** "Run anyway": the same request again with the confirmation's token. */
  onConfirm: () => void;
  /** "Cancel": the question goes away and nothing runs. */
  onCancel: () => void;
}

/** The question the server asks before it changes data: what each statement does and about how many rows, then Run anyway or Cancel. */
export default function ConfirmWrites({ confirmation, renewed, onConfirm, onCancel }: ConfirmWritesProps) {
  const { t } = useI18n();
  // The question takes the focus when it appears (a keyboard user is not left in the editor, and Tab goes to its buttons)
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section role="alert" aria-label={t('editor.confirmTitle')} className="p-4 rounded-xl border border-warning/40 bg-warning/10 space-y-3">
      <h3 ref={heading} tabIndex={-1} className="text-sm font-medium text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">{t('editor.confirmTitle')}</h3>
      {renewed && <p className="text-xs text-warning">{t('editor.confirmExpired')}</p>}
      <ul className="space-y-2">
        {confirmation.statements.map((s, i) => {
          const label = KIND_LABELS[s.kind as keyof typeof KIND_LABELS] ?? 'editor.confirmKind_other';
          return (
            <li key={i} className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-medium text-text">{t(label)}</span>
                {s.object && <span className="text-muted">{t('editor.confirmOn', { object: s.object })}</span>}
                <span className="text-subtle" aria-hidden>·</span>
                <span className="text-muted">
                  {s.estimatedRows !== undefined ? t('editor.confirmRows', { count: s.estimatedRows }) : t('editor.confirmRowsUnknown')}
                </span>
              </div>
              <code className="block font-mono text-xs text-text break-all whitespace-pre-wrap bg-control border border-border rounded-lg px-2 py-1">{s.statement}</code>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onConfirm} className="px-4 py-1.5 text-xs font-medium rounded-lg transition-colors bg-error/20 hover:bg-error/30 text-error focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {t('editor.confirmRun')}
        </button>
        <button type="button" onClick={onCancel} className={BUTTON}>{t('editor.confirmCancel')}</button>
      </div>
    </section>
  );
}
