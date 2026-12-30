import { FormField } from '../form/FormField';
import type { FormState } from '../form/useForm';
import { FileInput, type FileInputProps } from './FileInput';
import type { PickedFile } from './types';

type Values = Record<string, unknown>;
type SingleKeys<F extends Values> = { [P in keyof F]: F[P] extends PickedFile | null | undefined ? P : never }[keyof F];
type ManyKeys<F extends Values> = { [P in keyof F]: F[P] extends readonly PickedFile[] | null | undefined ? P : never }[keyof F];

interface CommonProps extends Pick<FileInputProps, 'kind' | 'accept' | 'startPath' | 'fetch' | 'canWrite' | 'disabled'> {
  label: string;
  hint?: string;
  /** Marks the label with * and the field with `aria-required` (the rules decide: `required()` refuses `null` and `[]`). */
  required?: boolean;
  className?: string;
}

/**
 * A labelled file choice for a `useForm` form: the field holds a `PickedFile` (`null` while none is chosen), or with
 * {@link FileManyField} a list of them. Label, error, hint, `aria-invalid` and "touched" work as for `FormField`; a form whose
 * rules include `required()` keeps its Save disabled (`SubmitButton`) until a file is chosen.
 */
export function FileField<F extends Values, K extends SingleKeys<F>>({ form, name, label, hint, required, className, onValueChange, ...rest }: CommonProps & {
  form: FormState<F>;
  name: K;
  onValueChange?: (file: PickedFile | null) => void;
}) {
  return (
    <FormField form={form} name={name} label={label} hint={hint} required={required} className={className}>
      {props => {
        const current = props.value as PickedFile | null | undefined;
        return (
          <FileInput
            {...rest}
            id={props.id}
            name={props.name}
            label={label}
            required={required}
            invalid={props['aria-invalid']}
            describedBy={props['aria-describedby']}
            value={current ? [current] : []}
            onChange={files => { props.onChange(files[0] ?? null); onValueChange?.(files[0] ?? null); }}
            onBlur={props.onBlur}
          />
        );
      }}
    </FormField>
  );
}

/** Like {@link FileField}, for a field holding a list of files (`PickedFile[]`); the picker adds to the list. */
export function FileManyField<F extends Values, K extends ManyKeys<F>>({ form, name, label, hint, required, className, onValueChange, ...rest }: CommonProps & {
  form: FormState<F>;
  name: K;
  onValueChange?: (files: PickedFile[]) => void;
}) {
  return (
    <FormField form={form} name={name} label={label} hint={hint} required={required} className={className}>
      {props => (
        <FileInput
          {...rest}
          multiple
          id={props.id}
          name={props.name}
          label={label}
          required={required}
          invalid={props['aria-invalid']}
          describedBy={props['aria-describedby']}
          value={(props.value as PickedFile[] | null | undefined) ?? []}
          onChange={files => { props.onChange(files); onValueChange?.(files); }}
          onBlur={props.onBlur}
        />
      )}
    </FormField>
  );
}
