import { PermissionMultiSelect, PermissionSelect, type PermissionMultiSelectProps, type PermissionSelectProps } from '../components/PermissionSelect';
import type { SelectSize, SelectWidth } from '../components/Select';
import { FormField } from './FormField';
import type { FormState } from './useForm';

type Values = Record<string, unknown>;
type TextKeys<F extends Values> = { [P in keyof F]: F[P] extends string | null | undefined ? P : never }[keyof F];
type ListKeys<F extends Values> = { [P in keyof F]: F[P] extends readonly string[] | null | undefined ? P : never }[keyof F];

interface CommonProps {
  label: string;
  hint?: string;
  /** Marks the label with * and the field with `aria-required` (the rules decide whether blank is refused). */
  required?: boolean;
  className?: string;
  placeholder?: string;
  size?: SelectSize;
  width?: SelectWidth;
  disabled?: boolean;
  all?: boolean;
  allowWildcard?: boolean;
}

/** A labelled {@link PermissionSelect} for a string field of a `useForm` form (`''` or `null`: none). Clearable. */
export function PermissionSelectField<F extends Values, K extends TextKeys<F>>({
  form, name, label, hint, required, className, size = 'md', width = 'full', clearable = true, onValueChange, ...rest
}: CommonProps & Pick<PermissionSelectProps, 'clearable'> & {
  form: FormState<F>;
  name: K;
  onValueChange?: (value: string) => void;
}) {
  return (
    <FormField form={form} name={name} label={label} hint={hint} required={required} className={className}>
      {props => (
        <PermissionSelect
          {...rest}
          id={props.id}
          name={props.name}
          size={size}
          width={width}
          required={required}
          clearable={clearable}
          value={typeof props.value === 'string' && props.value !== '' ? props.value : null}
          onChange={v => { props.onChange(v); onValueChange?.(v); }}
          onBlur={props.onBlur}
          aria-invalid={props['aria-invalid']}
          aria-describedby={props['aria-describedby']}
        />
      )}
    </FormField>
  );
}

/** Like {@link PermissionSelectField}, for a field holding a list of permissions. */
export function PermissionMultiSelectField<F extends Values, K extends ListKeys<F>>({
  form, name, label, hint, required, className, size = 'md', width = 'full', onValueChange, ...rest
}: CommonProps & Pick<PermissionMultiSelectProps, 'clearable' | 'max' | 'maxChips'> & {
  form: FormState<F>;
  name: K;
  onValueChange?: (value: string[]) => void;
}) {
  return (
    <FormField form={form} name={name} label={label} hint={hint} required={required} className={className}>
      {props => (
        <PermissionMultiSelect
          {...rest}
          id={props.id}
          name={props.name}
          size={size}
          width={width}
          required={required}
          value={Array.isArray(props.value) ? (props.value as string[]) : []}
          onChange={v => { props.onChange(v); onValueChange?.(v); }}
          onBlur={props.onBlur}
          aria-invalid={props['aria-invalid']}
          aria-describedby={props['aria-describedby']}
        />
      )}
    </FormField>
  );
}
