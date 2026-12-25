import {
  PARAMETER_NAME, cleanParameters, parametersToSchema, validateAgainstSchema, validateParameters, type FormError, type JsonSchemaSubset, type ParameterDef, type SchemaFormVariable,
} from '@qodalis/console-kit';
import type { Translate } from '../i18n';
import type { ActionDefinition, ActionKind, FlowIssue } from '../types';

/** `^[a-z][a-z0-9_]{0,39}$` (spec section 7a). */
export const ACTION_NAME = /^[a-z][a-z0-9_]{0,39}$/;
/** The palette group of an action that names none. */
export const DEFAULT_GROUP = 'Custom';
/** The schema `format` of a setting holding a flow's name (the flow kind's `flow`); the flows page fills its choices. */
export const FLOW_NAME_FORMAT = 'flow-name';

export interface ActionForm {
  name: string;
  title: string;
  description: string;
  icon: string;
  group: string;
  permissions: string[];
  inputs: ParameterDef[];
  kind: ActionKind;
  /** The kind's settings, the keys of `run` without `type`. */
  run: Record<string, unknown>;
  /** The result: `expression` is `output`, `fields` is `outputFields` (templates by key), `json` a list or nested object kept as JSON text. */
  outputMode: OutputMode;
  output: string;
  outputFields: Record<string, unknown>;
  outputJson: string;
}

export type OutputMode = 'expression' | 'fields' | 'json';

export const emptyForm = (): ActionForm => ({ name: '', title: '', description: '', icon: '', group: '', permissions: [], inputs: [], kind: 'command', run: {}, outputMode: 'expression', output: '', outputFields: {}, outputJson: '' });

const isPlainFields = (v: unknown): v is Record<string, string> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'string');

export function formFromDefinition(def: ActionDefinition): ActionForm {
  const { type, ...run } = def.run ?? { type: 'command' };
  const out = def.output;
  const outputMode: OutputMode = out === undefined || typeof out === 'string' ? 'expression' : isPlainFields(out) ? 'fields' : 'json';
  return {
    name: def.name ?? '', title: def.title ?? '', description: def.description ?? '', icon: def.icon ?? '', group: def.group ?? '', permissions: [...(def.permissions ?? [])],
    inputs: (def.inputs ?? []).map(i => ({ ...i, options: i.options ? [...i.options] : undefined })), kind: type ?? 'command', run, outputMode,
    output: typeof out === 'string' ? out : '', outputFields: outputMode === 'fields' ? { ...(out as Record<string, string>) } : {}, outputJson: outputMode === 'json' ? JSON.stringify(out, null, 2) : '',
  };
}

const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** The definition the server stores: empty optional values are left out. */
export function definitionFromForm(form: ActionForm): ActionDefinition {
  const inputs = cleanParameters(form.inputs);
  const run = Object.fromEntries(Object.entries(form.run).filter(([, v]) => !blank(v) && v !== false)) as Record<string, unknown>;
  // `wait` defaults to true, so only false is written for it; `continueOnError` is written when true
  if (form.kind === 'flow' && form.run.wait === false) run.wait = false;
  const def: ActionDefinition = { name: form.name.trim(), run: { type: form.kind, ...run } };
  if (form.title.trim()) def.title = form.title.trim();
  if (form.description.trim()) def.description = form.description.trim();
  if (form.icon.trim()) def.icon = form.icon.trim();
  if (form.group.trim()) def.group = form.group.trim();
  if (form.permissions.length > 0) def.permissions = [...form.permissions];
  if (inputs.length > 0) def.inputs = inputs;
  if (form.outputMode === 'expression' && form.output.trim()) def.output = form.output.trim();
  if (form.outputMode === 'fields' && Object.keys(form.outputFields).length > 0) def.output = form.outputFields;
  if (form.outputMode === 'json' && form.outputJson.trim()) {
    try { def.output = JSON.parse(form.outputJson) as ActionDefinition['output']; } catch { /* the form shows the error */ }
  }
  return def;
}

export const sameForm = (a: ActionForm, b: ActionForm) => JSON.stringify(definitionFromForm(a)) === JSON.stringify(definitionFromForm(b));

/** The settings of each kind of `run` (the keys of a runtime job's `run`), with the module's texts. */
export function kindSchema(kind: ActionKind, t: Translate): JsonSchemaSubset {
  switch (kind) {
    case 'command':
      return {
        type: 'object', required: ['commands'],
        properties: {
          commands: { type: 'array', items: { type: 'string' }, title: t('flows.actions.f.commands') },
          continueOnError: { type: 'boolean', title: t('flows.actions.f.continueOnError') },
        },
      };
    case 'http':
      return {
        type: 'object', required: ['url'],
        properties: {
          method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], default: 'GET', title: t('flows.step.action.http.f.method') },
          url: { type: 'string', title: t('flows.step.action.http.f.url') },
          headers: { type: 'object', title: t('flows.step.action.http.f.headers') },
          body: { type: 'string', format: 'json', title: t('flows.step.action.http.f.body') },
          expectStatus: { type: 'array', items: { type: 'string' }, title: t('flows.step.action.http.f.expectStatus'), description: t('flows.step.action.http.h.expectStatus') },
        },
      };
    default:
      return {
        type: 'object', required: ['flow'],
        properties: {
          flow: { type: 'string', format: FLOW_NAME_FORMAT, title: t('flows.actions.f.flow') },
          input: { type: 'string', format: 'json', title: t('flows.actions.f.flowInput') },
          wait: { type: 'boolean', default: true, title: t('flows.actions.f.wait') },
        },
      };
  }
}

/** The schema of the Test panel's form (the inputs as the step's settings). */
export const testSchema = (inputs: ParameterDef[]): JsonSchemaSubset => parametersToSchema(inputs);

/** `input.<name>` for every input (and `secrets`): what the templates of the action's `run` can refer to. */
export function variablesOf(inputs: ParameterDef[], t: Translate, extra: SchemaFormVariable[] = []): SchemaFormVariable[] {
  return [
    ...inputs.filter(i => PARAMETER_NAME.test(i.name)).map(i => ({ path: `input.${i.name}`, label: i.title || i.name })),
    { path: 'secrets.name', label: t('flows.actions.var.secrets') },
    ...extra,
  ];
}

export type FieldErrors = Record<string, FormError>;

/** What is wrong with the form before the server sees it, keyed by field: `name`, `inputs.<i>.name`, `inputs.<i>.options`, `inputs.list`, `run.<key>`. */
export function localErrors(form: ActionForm, t: Translate): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.name.trim()) errors.name = { key: 'formRequired' };
  else if (!ACTION_NAME.test(form.name.trim())) errors.name = t('flows.actions.f.nameInvalid');
  for (const [key, error] of Object.entries(validateParameters(form.inputs))) errors[`inputs.${key}`] = error;
  if (form.outputMode === 'json' && form.outputJson.trim()) {
    try { JSON.parse(form.outputJson); } catch { errors.output = { key: 'formJson' } as FormError; }
  }
  for (const [key, error] of Object.entries(validateAgainstSchema(kindSchema(form.kind, t), form.run))) errors[`run.${key}`] = error;
  return errors;
}

/** `inputs[2].name` and `inputs.2.name` are the same field. */
export const normalizeField = (field: string) => field.replace(/\[(\d+)\]/g, '.$1').replace(/^definition\./, '');

/** The server's issues by field (the first of a field wins); the others are listed on their own. */
export function issuesByField(issues: FlowIssue[]): { byField: Record<string, string>; loose: FlowIssue[] } {
  const byField: Record<string, string> = {};
  const loose: FlowIssue[] = [];
  for (const issue of issues) {
    const field = issue.field ? normalizeField(issue.field) : '';
    if (field && /^(name|title|description|icon|group|permissions|output|inputs\.\d+\.[a-z]+|run\.[A-Za-z]+)$/.test(field)) byField[field] ??= issue.message;
    else loose.push(issue);
  }
  return { byField, loose };
}
