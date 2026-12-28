import { useId, useState } from 'react';
import { schemaChoiceOptions, schemaChoicesFor } from './choices';
import { useFormErrorText } from '../FormField';
import type { FormError } from '../rules';
import type { SchemaFlowContext } from './choices';
import { Control, type SchemaFormVariable } from './fields';
import { fieldKind, validateAgainstSchema, type JsonSchemaSubset } from './schema';

export type { SchemaFormVariable } from './fields';

export interface SchemaFormProps {
  schema: JsonSchemaSubset;
  value: Record<string, unknown>;
  onChange(value: Record<string, unknown>): void;
  /** Problems by property name (kit message keys or text), from `validateAgainstSchema` or the server. */
  errors?: Record<string, FormError>;
  disabled?: boolean;
  /** Offered by the expression and template fields. */
  variables?: SchemaFormVariable[];
  /** The step may read `secrets.<name>`: the variables menu of its template and expression fields lists the saved secrets. */
  secrets?: boolean;
  /** The flow around the step (the Flows builder), read by the choice lists that depend on it. */
  flow?: SchemaFlowContext;
}

const NO_VARIABLES: SchemaFormVariable[] = [];
const NO_VALUES: Record<string, unknown> = {};

/**
 * A form for the settings a JSON schema describes (`type: object`, see `JsonSchemaSubset`): one labelled field per
 * property, drawn by its type and `format`. It holds no state of its own: keep `value` in `useForm` and check it with
 * `validateAgainstSchema` (see the README). Inside an extension only (the event-type and permission fields ask the server).
 */
export function SchemaForm({ schema, value, onChange, errors = {}, disabled = false, variables = NO_VARIABLES, secrets = false, flow }: SchemaFormProps) {
  const base = useId();
  const errorText = useFormErrorText();
  const required = new Set(schema.required ?? []);
  // Fields whose choices need the same chooser (the project of a step) share one: the first of them shows it
  const [chosen, setChosen] = useState<Record<string, string | undefined>>({});
  const chooserOwners = new Map<string, string>();
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    const kind = fieldKind(prop);
    const chooser = (kind === 'template' || kind === 'list') && schemaChoicesFor(prop.format) ? schemaChoiceOptions(prop.format).chooser : undefined;
    if (chooser && chooser.needed(value ?? NO_VALUES, flow) && !chooserOwners.has(chooser.format)) chooserOwners.set(chooser.format, name);
  }
  const sharedFor = (format: string | undefined, name: string) => {
    const chooser = schemaChoiceOptions(format).chooser;
    return chooser ? { chosen: chosen[chooser.format], set: (v: string | undefined) => setChosen(prev => ({ ...prev, [chooser.format]: v })), owner: chooserOwners.get(chooser.format) === name } : undefined;
  };
  const set = (name: string, next: unknown) => {
    const copy = { ...value };
    if (next === undefined) delete copy[name];
    else copy[name] = next;
    onChange(copy);
  };
  return (
    <div className="space-y-3">
      {Object.entries(schema.properties ?? {}).map(([name, prop]) => {
        const id = `${base}-${name}`;
        const kind = fieldKind(prop);
        const error = errors[name];
        const isRequired = required.has(name);
        const label = prop.title ?? name;
        if (kind === 'group') {
          return (
            <GroupField
              key={name} id={id} label={label} prop={prop} value={value?.[name]} error={error} errorText={errorText}
              disabled={disabled} variables={variables} secrets={secrets} flow={flow} onChange={v => set(name, v)}
            />
          );
        }
        const checkbox = kind === 'boolean';
        const control = (
          <Control
            id={id} name={name} kind={kind} prop={prop} value={value?.[name]} onChange={v => set(name, v)}
            disabled={disabled} invalid={error !== undefined} required={isRequired} variables={variables} secrets={secrets} values={value ?? NO_VALUES} flow={flow}
            sharedChooser={sharedFor(prop.format, name)}
            describedBy={error !== undefined ? `${id}-error` : prop.description ? `${id}-hint` : undefined}
          />
        );
        return (
          <div key={name} className="text-xs space-y-1">
            {checkbox ? (
              <label htmlFor={id} className="flex items-center gap-2 text-muted">
                {control}
                <span>{label}{isRequired ? <span aria-hidden> *</span> : null}</span>
              </label>
            ) : (
              <>
                <label htmlFor={id} className="block text-muted">{label}{isRequired ? <span aria-hidden> *</span> : null}</label>
                {control}
              </>
            )}
            {error !== undefined
              ? <p id={`${id}-error`} role="alert" className="text-error break-words">{errorText(error)}</p>
              : prop.description ? <p id={`${id}-hint`} className="text-subtle">{prop.description}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

/** An object setting with named members: a collapsed section holding a form of its own, open once it has a value or a problem. */
function GroupField({ id, label, prop, value, error, errorText, disabled, variables, secrets, flow, onChange }: {
  id: string; label: string; prop: JsonSchemaSubset; value: unknown; error: FormError | undefined; errorText: (e: FormError) => string;
  disabled: boolean; variables: SchemaFormVariable[]; secrets: boolean; flow?: SchemaFlowContext; onChange(v: Record<string, unknown> | undefined): void;
}) {
  const current = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const filled = Object.values(current).some(v => v !== undefined && v !== '');
  const [open, setOpen] = useState(filled || error !== undefined);
  // A member of the group that is wrong is shown only once something is typed in it (an untouched group is not a problem)
  const inner = filled ? validateAgainstSchema(prop, current) : {};
  return (
    <details open={open || filled || error !== undefined} onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)} className="text-xs rounded border border-border px-2 py-1.5">
      <summary className="cursor-pointer text-muted select-none">{label}</summary>
      <div className="space-y-2 pt-2">
        {prop.description && <p id={`${id}-hint`} className="text-subtle">{prop.description}</p>}
        <SchemaForm
          schema={prop}
          value={current}
          errors={inner}
          disabled={disabled}
          variables={variables}
          secrets={secrets}
          flow={flow}
          onChange={next => onChange(Object.values(next).every(v => v === undefined || v === '') ? undefined : next)}
        />
        {error !== undefined && <p id={`${id}-error`} role="alert" className="text-error break-words">{errorText(error)}</p>}
      </div>
    </details>
  );
}
