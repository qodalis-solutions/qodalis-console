import { cleanParameters, validateParameters, type ParameterDef } from '@qodalis/console-kit';
import { MAX_JOB_TAGS, MAX_JOB_TAG_LENGTH, parseTags } from '../jobForm';
import type { JobDefinition, JobRun, OverlapPolicy, RetryStrategy } from './types';

/** When the job runs: a cron schedule (with its time zone), a fixed interval, an event of the server, or only by hand. */
export type When = 'schedule' | 'interval' | 'event' | 'manual';

/** The editor's fields, as typed. */
export interface DefinitionForm {
  name: string;
  title: string;
  description: string;
  enabled: boolean;
  when: When;
  schedule: string;
  timeZone: string;
  interval: string;
  onEvent: string;
  filter: string;
  /** `run.type`. */
  kind: string;
  /** The kind's settings, as the schema form edits them (a plugin's step: what goes under `run.with`). */
  settings: Record<string, unknown>;
  permissions: string[];
  /** What a person fills in when starting the job (spec section 7b). */
  params: ParameterDef[];
  retryTimes: string;
  retryDelay: string;
  retryStrategy: '' | RetryStrategy;
  timeout: string;
  overlap: OverlapPolicy;
  notifyOnFailure: boolean;
  group: string;
  /** Comma-separated. */
  tags: string;
}

export const NAME_PATTERN = /^[a-z][a-z0-9-]{0,59}$/;
export const BUILT_IN_KINDS = ['command', 'http', 'flow'] as const;
export const MIN_INTERVAL_SECONDS = 10;
export const MAX_TIMEOUT_SECONDS = 24 * 3600;
export const MAX_RETRIES = 10;
const DURATION = /^(\d+)(s|m|h|d)$/;
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;

/** A duration such as `30s`, `5m`, `2h`, `1d` in seconds; null when it is none. */
export function parseDuration(text: string): number | null {
  const m = DURATION.exec(text.replace(/\s+/g, '').toLowerCase());
  return m ? Number(m[1]) * UNIT_SECONDS[m[2] as keyof typeof UNIT_SECONDS] : null;
}

const normalizeDuration = (text: string) => text.replace(/\s+/g, '').toLowerCase();

export const emptyForm = (kind = 'command'): DefinitionForm => ({
  name: '', title: '', description: '', enabled: true,
  when: 'manual', schedule: '', timeZone: '', interval: '', onEvent: '', filter: '',
  kind, settings: {}, permissions: [], params: [],
  retryTimes: '', retryDelay: '', retryStrategy: '', timeout: '', overlap: 'skip', notifyOnFailure: false, group: '', tags: '',
});

const isBuiltIn = (kind: string) => (BUILT_IN_KINDS as readonly string[]).includes(kind);

/** The form of a stored definition. */
export function formFromDefinition(def: JobDefinition): DefinitionForm {
  const { type, with: nested, ...rest } = def.run ?? { type: 'command' };
  const settings: Record<string, unknown> = isBuiltIn(type) ? { ...rest } : { ...(nested ?? {}) };
  const when: When = def.schedule ? 'schedule' : def.interval ? 'interval' : def.onEvent ? 'event' : 'manual';
  return {
    name: def.name ?? '', title: def.title ?? '', description: def.description ?? '', enabled: def.enabled !== false,
    when, schedule: def.schedule ?? '', timeZone: def.timeZone ?? '', interval: def.interval ?? '', onEvent: def.onEvent ?? '', filter: def.filter ?? '',
    kind: type, settings, permissions: [...(def.permissions ?? [])], params: (def.params ?? []).map(p => ({ ...p, options: p.options ? [...p.options] : undefined })),
    retryTimes: def.retry?.times !== undefined ? String(def.retry.times) : '', retryDelay: def.retry?.delay ?? '', retryStrategy: def.retry?.strategy ?? '',
    timeout: def.timeout ?? '', overlap: def.overlap ?? 'skip', notifyOnFailure: !!def.notifyOnFailure, group: def.group ?? '', tags: (def.tags ?? []).join(', '),
  };
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0);

/** The settings without what is blank (a list of blank lines counts as none). */
export function cleanSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    const v = Array.isArray(value) ? value.filter(x => !(typeof x === 'string' && x.trim() === '')) : typeof value === 'string' ? value : value;
    if (!isEmpty(v)) out[key] = v;
  }
  return out;
}

/** The definition a form describes; only what is set is written (the server has the defaults). */
export function definitionFromForm(form: DefinitionForm): JobDefinition {
  const settings = cleanSettings(form.settings);
  let run: JobRun;
  if (isBuiltIn(form.kind)) run = { type: form.kind, ...settings };
  else run = Object.keys(settings).length > 0 ? { type: form.kind, with: settings } : { type: form.kind };
  const def: JobDefinition = { name: form.name.trim(), run };
  if (form.title.trim()) def.title = form.title.trim();
  if (form.description.trim()) def.description = form.description.trim();
  def.enabled = form.enabled;
  if (form.when === 'schedule') {
    def.schedule = form.schedule.trim().split(/\s+/).join(' ');
    if (form.timeZone.trim()) def.timeZone = form.timeZone.trim();
  } else if (form.when === 'interval') {
    def.interval = normalizeDuration(form.interval);
  } else if (form.when === 'event') {
    def.onEvent = form.onEvent.trim();
    if (form.filter.trim()) def.filter = form.filter.trim();
  }
  if (form.permissions.length) def.permissions = [...form.permissions];
  if (form.params.length) def.params = cleanParameters(form.params);
  const retry: NonNullable<JobDefinition['retry']> = {};
  if (form.retryTimes.trim() !== '') retry.times = Number(form.retryTimes);
  if (form.retryDelay.trim()) retry.delay = normalizeDuration(form.retryDelay);
  if (form.retryStrategy) retry.strategy = form.retryStrategy;
  if (Object.keys(retry).length) def.retry = retry;
  if (form.timeout.trim()) def.timeout = normalizeDuration(form.timeout);
  if (form.overlap !== 'skip') def.overlap = form.overlap;
  if (form.notifyOnFailure) def.notifyOnFailure = true;
  if (form.group.trim()) def.group = form.group.trim();
  const tags = parseTags(form.tags);
  if (tags.length) def.tags = tags;
  return def;
}

export type FormErrorKey =
  | 'definitions.error.name' | 'definitions.error.schedule' | 'definitions.error.timeZone' | 'definitions.error.interval' | 'definitions.error.event'
  | 'definitions.error.retryTimes' | 'definitions.error.retryDelay' | 'definitions.error.timeout' | 'definitions.error.tags'
  | 'definitions.error.kind' | 'definitions.error.commands' | 'definitions.error.url' | 'definitions.error.expectStatus' | 'definitions.error.flow'
  | 'definitions.error.params' | 'definitions.error.paramsScheduled' | 'definitions.error.httpPermission' | 'definitions.error.flowPermission' | 'definitions.error.flowsRequired';

export type FormField = 'name' | 'schedule' | 'timeZone' | 'interval' | 'onEvent' | 'retryTimes' | 'retryDelay' | 'timeout' | 'tags' | 'kind' | 'settings' | 'permissions' | 'when' | 'params';

/** A cron expression of five fields (minute, hour, day, month, weekday) of numbers, `*`, lists, ranges and steps. */
export const isCron = (text: string) => {
  const fields = text.trim().split(/\s+/);
  return fields.length === 5 && fields.every(f => /^[\d*/,\-?LW#A-Za-z]+$/.test(f));
};

const isTimeZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

const EVENT = /^[A-Za-z0-9_.-]+:(\*|[A-Za-z0-9_.-]+)$/;

export interface ValidateOptions {
  /** A new job also needs a valid name. */
  isNew: boolean;
  /** The flows plugin is installed: the flow kind and the on-event trigger are allowed. */
  flowsInstalled: boolean;
}

/** The problem of each field that has one (the message keys, in form order). Settings of a plugin's step are the schema form's. */
export function validateDefinitionForm(form: DefinitionForm, { isNew, flowsInstalled }: ValidateOptions): Partial<Record<FormField, FormErrorKey>> {
  const errors: Partial<Record<FormField, FormErrorKey>> = {};
  if (isNew && !NAME_PATTERN.test(form.name.trim())) errors.name = 'definitions.error.name';
  if (form.when === 'schedule') {
    if (!isCron(form.schedule)) errors.schedule = 'definitions.error.schedule';
    if (form.timeZone.trim() && !isTimeZone(form.timeZone.trim())) errors.timeZone = 'definitions.error.timeZone';
  }
  if (form.when === 'interval') {
    const seconds = parseDuration(form.interval);
    if (seconds === null || seconds < MIN_INTERVAL_SECONDS) errors.interval = 'definitions.error.interval';
  }
  if (form.when === 'event') {
    if (!flowsInstalled) errors.when = 'definitions.error.flowsRequired';
    else if (!EVENT.test(form.onEvent.trim())) errors.onEvent = 'definitions.error.event';
  }
  if (!form.kind) errors.kind = 'definitions.error.kind';
  const settings = cleanSettings(form.settings);
  if (form.kind === 'command') {
    if (!Array.isArray(settings.commands) || settings.commands.length === 0) errors.settings = 'definitions.error.commands';
  } else if (form.kind === 'http') {
    const url = typeof settings.url === 'string' ? settings.url.trim() : '';
    if (!/^https?:\/\/[^\s/]+/i.test(url)) errors.settings = 'definitions.error.url';
    else if (settings.expectStatus !== undefined && !(Number.isInteger(Number(settings.expectStatus)) && Number(settings.expectStatus) >= 100 && Number(settings.expectStatus) <= 599)) errors.settings = 'definitions.error.expectStatus';
    else if (!form.permissions.includes('http:request')) errors.permissions = 'definitions.error.httpPermission';
  } else if (form.kind === 'flow') {
    if (!flowsInstalled) errors.kind = 'definitions.error.flowsRequired';
    else if (typeof settings.flow !== 'string' || !settings.flow) errors.settings = 'definitions.error.flow';
    else if (!form.permissions.includes('flows:run')) errors.permissions = 'definitions.error.flowPermission';
  }
  if (form.retryTimes.trim() !== '') {
    const times = Number(form.retryTimes);
    if (!Number.isInteger(times) || times < 0 || times > MAX_RETRIES) errors.retryTimes = 'definitions.error.retryTimes';
  }
  if (form.retryDelay.trim() && parseDuration(form.retryDelay) === null) errors.retryDelay = 'definitions.error.retryDelay';
  if (form.timeout.trim()) {
    const seconds = parseDuration(form.timeout);
    if (seconds === null || seconds <= 0 || seconds > MAX_TIMEOUT_SECONDS) errors.timeout = 'definitions.error.timeout';
  }
  if (Object.keys(validateParameters(form.params)).length > 0) errors.params = 'definitions.error.params';
  // A run that starts by itself uses the defaults: a required parameter needs one
  else if (form.when !== 'manual' && form.params.some(p => p.required && (p.default === undefined || p.default === null || p.default === ''))) errors.params = 'definitions.error.paramsScheduled';
  const tags = parseTags(form.tags);
  if (tags.length > MAX_JOB_TAGS || tags.some(t => t.length > MAX_JOB_TAG_LENGTH)) errors.tags = 'definitions.error.tags';
  return errors;
}

/** Whether the form differs from `initial` (the definitions they describe differ). */
export const sameForm = (a: DefinitionForm, b: DefinitionForm) => JSON.stringify(definitionFromForm(a)) === JSON.stringify(definitionFromForm(b));
