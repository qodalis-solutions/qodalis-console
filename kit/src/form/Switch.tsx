import { useId, type KeyboardEventHandler, type ReactNode } from 'react';

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  title?: string;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
  /** Drawn beside the switch; clicking it toggles. Also the switch's accessible name. */
  label?: ReactNode;
  /** A hint under the label, the switch's accessible description. */
  description?: ReactNode;
  className?: string;
}

/**
 * A setting that turns something on or off by itself and reads as a state ("Enabled", "Read-only", "Use SSL", "Allow sign-up"),
 * in a settings form where each field has its own row and label: a `role="switch"` button (Space and Enter toggle), 36x20 with a
 * 14px thumb. An option of an action or a dialog being submitted, an item among several, a table row and a boolean cell in a
 * dense grid of rows is a `Checkbox` instead.
 */
export function Switch({ checked, onChange, disabled, id, name, label, description, className = '', title, onKeyDown, ...aria }: SwitchProps) {
  const auto = useId();
  const labelId = label ? `${id ?? auto}-label` : undefined;
  const descriptionId = description ? `${id ?? auto}-description` : undefined;
  const control = (
    <button
      id={id}
      name={name}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={aria['aria-label']}
      aria-labelledby={aria['aria-labelledby'] ?? (aria['aria-label'] ? undefined : labelId)}
      aria-describedby={[aria['aria-describedby'], descriptionId].filter(Boolean).join(' ') || undefined}
      aria-invalid={aria['aria-invalid']}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      onKeyDown={onKeyDown}
      className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${checked ? 'bg-primary' : 'bg-subtle'} ${label || description ? '' : className}`}
    >
      <span aria-hidden className={`inline-block h-3.5 w-3.5 transform rounded-full bg-on-primary transition-transform motion-reduce:transition-none ${checked ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  );
  if (!label && !description) return control;
  return (
    <label className={`flex ${description ? 'items-start' : 'items-center'} gap-2 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'} ${className}`}>
      {control}
      <span className="min-w-0 text-text">
        <span id={labelId}>{label}</span>
        {description && <span id={descriptionId} className="block text-xs text-subtle">{description}</span>}
      </span>
    </label>
  );
}
