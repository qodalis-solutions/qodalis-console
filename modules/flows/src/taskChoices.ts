import { registerSchemaChoices, type SchemaChoice, type SchemaChoiceLoader } from '@qodalis/console-kit';

/** The schema `format`s the tasks plugin's steps and trigger use for the settings that are choices from its lists. */
export const TASK_PROJECT_FORMAT = 'task-project';
export const TASK_STATUS_FORMAT = 'task-status';
export const TASK_PEOPLE_FORMAT = 'task-people';
export const TASK_LABELS_FORMAT = 'task-labels';

const API = '/api/v1/qcli/tasks';
const hasTemplate = (text: string) => text.includes('{{');
const REF = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

/**
 * The project a step works in, when it can be known while the flow is built: its `project` setting, else the project of the
 * task reference (`RB-42` is in `RB`). A template or an empty setting is unknown (the choice lists are then empty and typing is free).
 */
export function projectOf(values: Record<string, unknown>): string | undefined {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const project = text(values.project);
  if (project !== '' && !hasTemplate(project)) return project.toUpperCase();
  const ref = text(values.ref);
  const match = ref !== '' && !hasTemplate(ref) ? REF.exec(ref) : null;
  return match ? match[1].toUpperCase() : undefined;
}

/** What the project-bound lists reload on. */
export const projectDependency = (values: Record<string, unknown>): string => projectOf(values) ?? '';

type Row = Record<string, unknown>;
const rowsOf = (answer: unknown): Row[] => {
  const items = Array.isArray(answer) ? answer : (answer as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new Error('Unexpected answer of a tasks list');
  return items as Row[];
};
const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
const matches = (q: string, ...values: unknown[]) => !q.trim() || values.some(v => text(v)?.toLowerCase().includes(q.trim().toLowerCase()));

/** The projects the person can see (`GET /tasks/projects?q=`, one page of 50): the key is the value, the name goes with it. */
export const loadProjectChoices: SchemaChoiceLoader = async ({ q, api }) => {
  const params = new URLSearchParams({ page: '1', size: '50' });
  if (q.trim()) params.set('q', q.trim());
  const rows = rowsOf(await api.get<unknown>(`${API}/projects?${params}`, { quiet: true }));
  return rows.flatMap((r): SchemaChoice[] => (text(r.key) ? [{ value: r.key as string, label: text(r.name) ? `${r.key} · ${r.name}` : (r.key as string) }] : []));
};

/** The statuses of the step's project (`GET /tasks/projects/{key}/statuses`): the name is the value, the category the second line. */
export const loadStatusChoices: SchemaChoiceLoader = async ({ q, api, values }) => {
  const project = projectOf(values);
  if (!project) return [];
  const rows = rowsOf(await api.get<unknown>(`${API}/projects/${encodeURIComponent(project)}/statuses`, { quiet: true }));
  return rows.flatMap((r): SchemaChoice[] => (text(r.name) && matches(q, r.name, r.category) ? [{ value: r.name as string, label: r.name as string, description: text(r.category) }] : []));
};

/** The labels of the step's project (`GET /tasks/projects/{key}/labels`): the name. */
export const loadLabelChoices: SchemaChoiceLoader = async ({ q, api, values }) => {
  const project = projectOf(values);
  if (!project) return [];
  const rows = rowsOf(await api.get<unknown>(`${API}/projects/${encodeURIComponent(project)}/labels`, { quiet: true }));
  return rows.flatMap((r): SchemaChoice[] => (text(r.name) && matches(q, r.name) ? [{ value: r.name as string, label: r.name as string }] : []));
};

/** The accounts that can see the step's project (`GET /tasks/people?project=&q=`): the id is the value, the name the label. */
export const loadPeopleChoices: SchemaChoiceLoader = async ({ q, api, values }) => {
  const project = projectOf(values);
  if (!project) return [];
  const params = new URLSearchParams({ project, page: '1', size: '30' });
  if (q.trim()) params.set('q', q.trim());
  const rows = rowsOf(await api.get<unknown>(`${API}/people?${params}`, { quiet: true }));
  return rows.flatMap((r): SchemaChoice[] => (text(r.id) ? [{ value: r.id as string, label: text(r.name) ?? (r.id as string), description: r.id as string }] : []));
};

/**
 * Makes the settings of the tasks formats lists of the tasks plugin's data. The plugin absent (404) or the person without
 * `tasks:use` (403): the field is plain text with a quiet note, and the step's own template affordance stays.
 */
export function registerTaskChoices(): void {
  registerSchemaChoices(TASK_PROJECT_FORMAT, loadProjectChoices, { note: true });
  registerSchemaChoices(TASK_STATUS_FORMAT, loadStatusChoices, { note: true, depends: projectDependency });
  registerSchemaChoices(TASK_PEOPLE_FORMAT, loadPeopleChoices, { note: true, depends: projectDependency });
  registerSchemaChoices(TASK_LABELS_FORMAT, loadLabelChoices, { note: true, depends: projectDependency });
}
