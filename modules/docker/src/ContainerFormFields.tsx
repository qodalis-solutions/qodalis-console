import { useId, type ReactNode } from 'react';
import type { ContainerForm, SpecIssue } from './containerSpec';
import { useI18n } from './i18n';
import { BUTTON, INPUT } from './ui';

/** The small inputs the container form is made of: labelled fields, switches and lists of rows. */

const LABEL = 'block text-xs text-muted space-y-1';
export const MONO = 'font-mono text-xs';

/** The text of an issue (`docker.form.err.<code>`), led by the row it is about when the path names one (`ports.1.private`). */
export function useIssueText() {
  const { t } = useI18n();
  return (issue: SpecIssue) => {
    const row = /^\w+\.(\d+)\./.exec(issue.path) ?? /^(?:\w+)\.(\d+)$/.exec(issue.path);
    const text = t(`docker.form.err.${issue.code}`, { name: '', mode: '', source: '', field: '', ...issue.params });
    return row ? `${t('docker.form.row', { row: Number(row[1]) + 1 })}: ${text}` : text;
  };
}

/** The issues of a section as a list (the section's paths start with one of `roots`). */
export function Issues({ issues, roots }: { issues: SpecIssue[]; roots: string[] }) {
  const text = useIssueText();
  const mine = issues.filter(i => roots.includes(i.path.split('.')[0]));
  if (mine.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-xs text-error" aria-label={roots.join(' ')}>
      {mine.map((i, n) => <li key={n}>{text(i)}</li>)}
    </ul>
  );
}

export function Section({ title, hint, children, id }: { title: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={`docker-form-${id}`} className="bg-surface border border-border rounded-xl p-4 space-y-3">
      <div>
        <h4 id={`docker-form-${id}`} className="text-xs font-semibold text-subtle uppercase tracking-wide">{title}</h4>
        {hint && <p className="text-xs text-subtle mt-1">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The issue of exactly this field */
  error?: string;
  hint?: string;
  placeholder?: string;
  mono?: boolean;
  list?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onBlur?: () => void;
  className?: string;
}

export function TextField({ label, value, onChange, error, hint, placeholder, mono, list, disabled, autoFocus, onBlur, className = '' }: FieldProps) {
  const note = useId();
  return (
    <div className={`space-y-1 ${className}`}>
      <label className={LABEL}>
        {label}
        <input
          value={value}
          onChange={e => onChange(e.target.value)}
          list={list}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          onBlur={onBlur}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? note : undefined}
          className={`${INPUT} ${mono ? MONO : ''}`}
        />
      </label>
      {error ? <span id={note} className="block text-xs text-error">{error}</span> : hint ? <span id={note} className="block text-xs text-subtle">{hint}</span> : null}
    </div>
  );
}

export function TextArea({ label, value, onChange, hint, placeholder, rows = 3 }: { label: string; value: string; onChange: (value: string) => void; hint?: string; placeholder?: string; rows?: number }) {
  const note = useId();
  return (
    <div className="space-y-1">
      <label className={LABEL}>
        {label}
        <textarea
          value={value}
          onChange={e => onChange(e.target.value)}
          rows={rows}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          aria-describedby={hint ? note : undefined}
          className={`${INPUT} ${MONO} resize-y`}
        />
      </label>
      {hint && <span id={note} className="block text-xs text-subtle">{hint}</span>}
    </div>
  );
}

export function SelectField<V extends string>({ label, value, onChange, options, className = '' }: { label: string; value: V; onChange: (value: V) => void; options: Array<{ value: V; label: string }>; className?: string }) {
  return (
    <label className={`${LABEL} ${className}`}>
      {label}
      <select value={value} onChange={e => onChange(e.target.value as V)} className={INPUT}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm text-text min-h-8">
      <input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} className="mt-1" />
      <span>{label}{hint && <span className="block text-xs text-subtle">{hint}</span>}</span>
    </label>
  );
}

/**
 * A list of rows with "Add" and a remove button on each. `render` gets the row, a patch function and the 1-based
 * number (for the accessible names of the row's inputs).
 */
export function Rows<T>({ title, rows, onChange, blank, addLabel, render }: {
  title: string;
  rows: T[];
  onChange: (rows: T[]) => void;
  blank: () => T;
  addLabel: string;
  render: (row: T, patch: (change: Partial<T>) => void, n: number) => ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      {rows.map((row, i) => (
        <div key={i} role="group" aria-label={`${title} ${i + 1}`} className="flex flex-wrap items-end gap-2">
          {render(row, change => onChange(rows.map((r, j) => (j === i ? { ...r, ...change } : r))), i + 1)}
          <button type="button" className={BUTTON} aria-label={`${t('docker.form.remove')} ${title} ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            {t('docker.form.remove')}
          </button>
        </div>
      ))}
      <button type="button" className={BUTTON} onClick={() => onChange([...rows, blank()])}>{addLabel}</button>
    </div>
  );
}

/** An input inside a row: no visible label (the row's header says what it is), an accessible name instead. */
export function Cell({ label, value, onChange, placeholder, mono, list, className = 'flex-1 min-w-[8rem]', type = 'text', disabled, invalid }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  list?: string;
  className?: string;
  type?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <input
      type={type}
      aria-label={label}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder ?? label}
      list={list}
      disabled={disabled}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      aria-invalid={invalid ? true : undefined}
      className={`${INPUT} ${mono ? MONO : ''} ${className}`}
    />
  );
}

export type Patch = <K extends keyof ContainerForm>(key: K, value: ContainerForm[K]) => void;
