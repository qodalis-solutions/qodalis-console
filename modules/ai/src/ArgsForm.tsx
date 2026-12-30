import { Checkbox, FormField, INPUT_CLASS, json, number, type FormRules, type FormState, type Rule } from '@qodalis/console-kit';

/** How an argument is edited, from the value the model sent: text, a number, a switch, or JSON for anything with structure. */
export type ArgKind = 'text' | 'number' | 'boolean' | 'json';

export interface ArgField {
  name: string;
  kind: ArgKind;
}

type Values = Record<string, unknown>;

const kindOf = (value: unknown): ArgKind =>
  typeof value === 'string' ? 'text' : typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'json';

export const fieldsOf = (args: Record<string, unknown>): ArgField[] => Object.keys(args).map(name => ({ name, kind: kindOf(args[name]) }));

/** The form's values for the arguments: text as it is, numbers and JSON as the text a field holds, switches as booleans. */
export function initialValues(args: Record<string, unknown>): Values {
  return Object.fromEntries(
    fieldsOf(args).map(({ name, kind }) => [name, kind === 'text' || kind === 'boolean' ? args[name] : kind === 'number' ? String(args[name]) : JSON.stringify(args[name], null, 2)]),
  );
}

export function rulesFor(fields: ArgField[]): FormRules<Values> {
  const rules: FormRules<Values> = {};
  for (const { name, kind } of fields) {
    if (kind === 'number') rules[name] = number() as Rule<unknown, Values>;
    else if (kind === 'json') rules[name] = json() as Rule<unknown, Values>;
  }
  return rules;
}

/** The arguments the form holds, back from its values (a blank number or JSON field is `null`). */
export function argsFrom(values: Values, fields: ArgField[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.map(({ name, kind }) => {
      const value = values[name];
      if (kind === 'number') return [name, String(value).trim() === '' ? null : Number(value)];
      if (kind === 'json') return [name, String(value).trim() === '' ? null : JSON.parse(String(value))];
      return [name, value];
    }),
  );
}

/** One labelled field per argument of a call, as the editor of an approval card; the validation is the form's. */
export default function ArgsForm({ form, fields, disabled }: { form: FormState<Values>; fields: ArgField[]; disabled?: boolean }) {
  return (
    <div className="space-y-2">
      {fields.map(({ name, kind }) =>
        kind === 'boolean' ? (
          <Checkbox key={name} checked={form.values[name] === true} onChange={next => form.setValue(name, next)} label={name} disabled={disabled} />
        ) : (
          <FormField key={name} form={form} name={name} label={name}>
            {props =>
              kind === 'json' ? (
                <textarea {...props} value={String(props.value ?? '')} rows={3} disabled={disabled} spellCheck={false} className={`${INPUT_CLASS} font-mono text-xs`} />
              ) : (
                <input {...props} value={String(props.value ?? '')} inputMode={kind === 'number' ? 'decimal' : undefined} disabled={disabled} className={INPUT_CLASS} />
              )
            }
          </FormField>
        ),
      )}
    </div>
  );
}
