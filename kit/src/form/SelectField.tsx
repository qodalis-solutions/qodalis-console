import { MultiSelect, Select, type SelectItem, type SelectSize, type SelectWidth } from '../components/Select';
import { FormField } from './FormField';
import type { FormState } from './useForm';

type Values = Record<string, unknown>;
/** The fields holding one string (or none: `''`, `null`). */
type TextKeys<F extends Values> = { [P in keyof F]: F[P] extends string | null | undefined ? P : never }[keyof F];
/** The fields holding a list of strings. */
type ListKeys<F extends Values> = { [P in keyof F]: F[P] extends readonly string[] | null | undefined ? P : never }[keyof F];

interface CommonProps {
  label: string;
  hint?: string;
  /** Marks the label with * and the field with `aria-required` (the rules decide whether blank is refused). */
  required?: boolean;
  className?: string;
  options: readonly SelectItem[];
  placeholder?: string;
  searchable?: boolean;
  size?: SelectSize;
  width?: SelectWidth;
  disabled?: boolean;
  onCreate?: (text: string) => string | void;
  /** With `onCreate`: text this refuses gets no "Add" row. */
  isCreatable?: (text: string) => boolean;
  /** MultiSelectField: how pasted text is split into values (see `MultiSelect`). */
  splitOnPaste?: RegExp | false;
  loading?: boolean;
  onSearch?: (text: string) => void;
}

/**
 * A labelled `Select` for a string field of a `useForm` form (`''` or `null` is no selection). The label, error and
 * hint, `aria-invalid`, `aria-describedby` and "touched on blur" are wired as for `FormField`.
 */
export function SelectField<F extends Values, K extends TextKeys<F>>({
  form, name, label, hint, required, className, size = 'md', width = 'full', onClear, onValueChange, options, ...rest
}: CommonProps & {
  form: FormState<F>;
  name: K;
  /** Makes it clearable: an × while a value is chosen; clicking it sets the field to `''` and then calls this. */
  onClear?: () => void;
  onValueChange?: (value: string) => void;
}) {
  return (
    <FormField form={form} name={name} label={label} hint={hint} required={required} className={className}>
      {props => {
        const current = typeof props.value === 'string' && props.value !== '' ? props.value : null;
        return (
          <Select
            {...rest}
            options={options}
            id={props.id}
            name={props.name}
            size={size}
            width={width}
            required={required}
            value={current}
            onChange={v => { props.onChange(v); onValueChange?.(v); }}
            onClear={onClear ? () => { props.onChange(''); onClear(); onValueChange?.(''); } : undefined}
            onBlur={props.onBlur}
            aria-invalid={props['aria-invalid']}
            aria-describedby={props['aria-describedby']}
          />
        );
      }}
    </FormField>
  );
}

/** Like `SelectField`, for a field holding a list of strings. */
export function MultiSelectField<F extends Values, K extends ListKeys<F>>({
  form, name, label, hint, required, className, size = 'md', width = 'full', onValueChange, options, clearable, ...rest
}: CommonProps & {
  form: FormState<F>;
  name: K;
  max?: number;
  clearable?: boolean;
  maxChips?: number;
  onValueChange?: (value: string[]) => void;
}) {
  return (
    <FormField form={form} name={name} label={label} hint={hint} required={required} className={className}>
      {props => {
        const current = Array.isArray(props.value) ? (props.value as string[]) : [];
        return (
          <MultiSelect
            {...rest}
            options={options}
            id={props.id}
            name={props.name}
            size={size}
            width={width}
            required={required}
            clearable={clearable}
            value={current}
            onChange={v => { props.onChange(v); onValueChange?.(v); }}
            onBlur={props.onBlur}
            aria-invalid={props['aria-invalid']}
            aria-describedby={props['aria-describedby']}
          />
        );
      }}
    </FormField>
  );
}
