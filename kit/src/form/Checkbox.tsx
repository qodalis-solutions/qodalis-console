import { useId, type ReactNode } from 'react';

export interface CheckboxProps {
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
  /** Drawn beside the box; clicking it toggles. Also the box's accessible name. */
  label?: ReactNode;
  /** A hint under the label, the box's accessible description. */
  description?: ReactNode;
  className?: string;
}

/**
 * An option that belongs to an action or a dialog being submitted ("Also install on the server", "I understand...", "Remember
 * this"), one item among several that can be picked together, a filter of a toolbar, and a boolean cell inside a dense grid of
 * rows (`items` rows, parameter lists). A setting that reads as a state in a settings form ("Enabled", "Read-only") is a `Switch`.
 * Table row selection draws its own box (`SelectCheckbox`) because it needs the indeterminate state.
 */
export function Checkbox({ checked, onChange, disabled, id, name, label, description, className = '', title, ...aria }: CheckboxProps) {
  const auto = useId();
  const labelId = label ? `${id ?? auto}-label` : undefined;
  const descriptionId = description ? `${id ?? auto}-description` : undefined;
  const control = (
    <input
      id={id}
      name={name}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      title={title}
      aria-label={aria['aria-label']}
      aria-labelledby={aria['aria-labelledby'] ?? (aria['aria-label'] ? undefined : labelId)}
      aria-describedby={[aria['aria-describedby'], descriptionId].filter(Boolean).join(' ') || undefined}
      aria-invalid={aria['aria-invalid']}
      onChange={e => onChange(e.target.checked)}
      className={`h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed ${label || description ? 'mt-0.5' : className}`}
    />
  );
  if (!label && !description) return control;
  return (
    <label className={`flex items-start gap-2 ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'} ${className}`}>
      {control}
      <span className="min-w-0 text-text">
        <span id={labelId}>{label}</span>
        {description && <span id={descriptionId} className="block text-xs text-subtle">{description}</span>}
      </span>
    </label>
  );
}
