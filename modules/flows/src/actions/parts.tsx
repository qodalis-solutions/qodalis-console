import type { ReactNode } from 'react';
import { useFormErrorText, type FormError } from '@qodalis/console-kit';

/** A titled card of the editor. */
export function Card({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section aria-label={title} id={id} className="rounded-xl border border-border bg-surface p-4 space-y-3 min-w-0">
      <h2 className="text-sm font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}

/** A label above a control, with the field's hint or its problem (a kit message key or text) under it. */
export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: FormError | string | null; children: ReactNode }) {
  const errorText = useFormErrorText();
  const problem = error ? errorText(error) : null;
  return (
    <div className="text-xs space-y-1 min-w-0">
      <label htmlFor={id} className="block text-muted">{label}</label>
      {children}
      {problem ? <p id={`${id}-error`} role="alert" className="text-error break-words">{problem}</p> : hint ? <p className="text-subtle">{hint}</p> : null}
    </div>
  );
}

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warning' | 'error'; children: ReactNode; action?: ReactNode }) {
  const color = tone === 'error' ? 'border-error/40 bg-error/10 text-error' : tone === 'warning' ? 'border-warning/40 bg-warning/10 text-warning' : 'border-info/40 bg-info/10 text-info';
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${color}`}>
      <div className="min-w-0 break-words">{children}</div>
      {action && <div className="flex gap-2">{action}</div>}
    </div>
  );
}
