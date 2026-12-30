import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './i18n';
import { SubmitButton, Tooltip, copyText, useConsole, type FormState } from '@qodalis/console-kit';
import { Icon } from './icons';
import { BUTTON } from './ui';

/** A small square button with an icon (its `label` is the accessible name and the tooltip). */
export const ICON_BUTTON = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition-colors enabled:hover:bg-control-hover enabled:hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** Copies `text` to the clipboard: an icon button with a tooltip that says "Copied" for two seconds after, and a toast when it fails. */
export function CopyButton({ text, label, done, failed }: { text: string; label: string; done: string; failed: string }) {
  const { notify } = useConsole();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const ok = await copyText(text);
    if (!ok) return void notify(failed, 'error');
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Tooltip content={() => <span>{copied ? done : label}</span>}>
      {describedBy => (
        <button type="button" aria-label={label} aria-describedby={describedBy} className={`${ICON_BUTTON} ${copied ? 'text-success' : ''}`} onClick={() => void copy()}>
          <Icon name={copied ? 'check' : 'copy'} />
          <span aria-live="polite" className="sr-only">{copied ? done : ''}</span>
        </button>
      )}
    </Tooltip>
  );
}

/** A disclosure row: a button with a chevron that turns, and the content under it while open (replaces the unstyled native one). */
export function Collapsible({ title, hint, open, onToggle, children }: { title: string; hint?: string; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(!open)}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-text transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="font-medium">{title}</span>
        {hint && <span className="ml-auto truncate text-xs text-muted">{hint}</span>}
      </button>
      {open && <div className="border-t border-border p-3">{children}</div>}
    </div>
  );
}

/**
 * The bar of a settings form: it appears (stuck to the bottom of the page) only while something changed, with "Unsaved changes", Discard and the save button, which the
 * shared form keeps disabled while the form is invalid or saving. The save button submits the form `form.formId`.
 */
export function SaveBar<F extends Record<string, unknown>>({ form, labels, saveLabel, savingLabel }: { form: FormState<F>; labels?: Partial<Record<keyof F, string>>; saveLabel: string; savingLabel: string }) {
  const { t } = useI18n();
  if (!form.dirty) return null;
  return (
    <div
      role="region"
      aria-label={t('site.savebar.label')}
      className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-solid px-4 py-3 shadow-[0_-6px_16px_rgba(0,0,0,0.12)] sm:-mx-6 sm:px-6"
    >
      <span className="flex items-center gap-2 text-sm text-text"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />{t('site.savebar.unsaved')}</span>
      <div className="flex items-center gap-2">
        <button type="button" className={BUTTON} disabled={form.saving} onClick={() => form.reset()}>{t('site.savebar.discard')}</button>
        <SubmitButton form={form} labels={labels} requireDirty savingLabel={savingLabel}>{saveLabel}</SubmitButton>
      </div>
    </div>
  );
}

/** One choice of a radio group as a card: a title, one line, and optional extra content; the selected card has the accent border. The radio itself stays in the page for the keyboard and assistive technology. */
export function RadioCard({ name, checked, onChange, title, hint, children, preview, disabled = false }: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  hint?: string;
  children?: ReactNode;
  /** A picture above the text (the starter's wireframe). */
  preview?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={`relative flex cursor-pointer flex-col gap-2 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${checked ? 'border-primary bg-primary/5' : 'border-border hover:bg-control-hover'}`}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} aria-label={title} className="sr-only" />
      {preview}
      <span className="flex items-start gap-3">
        <span aria-hidden="true" className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${checked ? 'border-primary bg-primary text-on-primary' : 'border-subtle'}`}>
          {checked && <Icon name="check" className="h-2.5 w-2.5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-heading">{title}</span>
          {hint && <span className="block text-xs text-muted">{hint}</span>}
          {children}
        </span>
      </span>
    </label>
  );
}
