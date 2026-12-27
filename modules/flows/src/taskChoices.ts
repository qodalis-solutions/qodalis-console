import { registerSchemaChoices, type SchemaChoice, type SchemaChoiceLoader, type SchemaFlowContext } from '@qodalis/console-kit';

/** The schema `format`s the tasks plugin's steps and trigger use for the settings that are choices from its lists. */
export const TASK_PROJECT_FORMAT = 'task-project';
export const TASK_STATUS_FORMAT = 'task-status';
export const TASK_PEOPLE_FORMAT = 'task-people';
export const TASK_LABELS_FORMAT = 'task-labels';

const API = '/api/v1/qcli/tasks';
const hasTemplate = (text: string) => text.includes('{{');
const REF = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

const text1 = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const literal = (v: unknown) => { const t = text1(v); return t !== '' && !hasTemplate(t) ? t : undefined; };

/** The project a `tasks.create` step names for itself, when it is written out. */
const createdIn = (flow: SchemaFlowContext | undefined, id: string) => {
  const node = flow?.nodes.find(n => n.id === id && n.type === 'tasks.create');
  return literal(node?.config.project)?.toUpperCase();
};

/**
 * The project a step works in, when it can be known while the flow is built, in this order: its own `project` setting, the
 * project of a written task reference (`RB-42` is in `RB`), the project of the flow's `trigger.task`, the project of the one
 * `tasks.create` step the ref template points at (`{{ steps.<id>.output.ref }}`), and what the person picked in the chooser.
 * A template or an empty setting is unknown at each stage.
 */
export function projectOf(values: Record<string, unknown>, flow?: SchemaFlowContext, chosen?: string): string | undefined {
  const own = literal(values.project);
  if (own) return own.toUpperCase();
  const ref = literal(values.ref);
  const match = ref ? REF.exec(ref) : null;
  if (match) return match[1].toUpperCase();
  const trigger = flow?.trigger?.type === 'trigger.task' ? literal(flow.trigger.config.project) : undefined;
  if (trigger) return trigger.toUpperCase();
  const refText = text1(values.ref);
  const named = [...refText.matchAll(/\{\{\s*steps\.([A-Za-z0-9_-]+)\.output\.ref\s*\}\}/g)].map(m => m[1]);
  if (named.length === 1 && refText.replace(/\{\{[^}]*\}\}/g, '').trim() === '') {
    const made = createdIn(flow, named[0]);
    if (made) return made;
  }
  return chosen ? chosen.toUpperCase() : undefined;
}

/** What the project-bound lists reload on. */
export const projectDependency = (values: Record<string, unknown>, flow?: SchemaFlowContext, chosen?: string): string => projectOf(values, flow, chosen) ?? '';

/** Whether the project of a step is still unknown, so its lists need the chooser. */
const projectUnknown = (values: Record<string, unknown>, flow?: SchemaFlowContext) => projectOf(values, flow) === undefined;

const CHOOSER: Record<string, [string, string, string]> = {
  en: ['Statuses of project …', 'People and labels of project …', 'People and labels of project …'],
  es: ['Estados del proyecto …', 'Personas y etiquetas del proyecto …', 'Personas y etiquetas del proyecto …'],
  fr: ['Statuts du projet …', 'Personnes et étiquettes du projet …', 'Personnes et étiquettes du projet …'],
  de: ['Status des Projekts …', 'Personen und Labels des Projekts …', 'Personen und Labels des Projekts …'],
  pt: ['Estados do projeto …', 'Pessoas e etiquetas do projeto …', 'Pessoas e etiquetas do projeto …'],
  it: ['Stati del progetto …', 'Persone ed etichette del progetto …', 'Persone ed etichette del progetto …'],
  ja: ['プロジェクトのステータス …', 'プロジェクトのメンバーとラベル …', 'プロジェクトのメンバーとラベル …'],
  ko: ['프로젝트의 상태 …', '프로젝트의 사람과 레이블 …', '프로젝트의 사람과 레이블 …'],
  zh: ['项目的状态 …', '项目的成员和标签 …', '项目的成员和标签 …'],
  ru: ['Статусы проекта …', 'Люди и метки проекта …', 'Люди и метки проекта …'],
  ro: ['Statusurile proiectului …', 'Persoanele și etichetele proiectului …', 'Persoanele și etichetele proiectului …'],
};

/** The text of the project chooser above a status (0), people (1) or label (2) list, in the Console's language (English for another). */
export const chooserLabel = (locale: string, kind: 0 | 1 | 2 = 0): string => (CHOOSER[locale] ?? CHOOSER.en)[kind];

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
export const loadStatusChoices: SchemaChoiceLoader = async ({ q, api, values, flow, chosen }) => {
  const project = projectOf(values, flow, chosen);
  if (!project) return [];
  const rows = rowsOf(await api.get<unknown>(`${API}/projects/${encodeURIComponent(project)}/statuses`, { quiet: true }));
  return rows.flatMap((r): SchemaChoice[] => (text(r.name) && matches(q, r.name, r.category) ? [{ value: r.name as string, label: r.name as string, description: text(r.category) }] : []));
};

/** The labels of the step's project (`GET /tasks/projects/{key}/labels`): the name. */
export const loadLabelChoices: SchemaChoiceLoader = async ({ q, api, values, flow, chosen }) => {
  const project = projectOf(values, flow, chosen);
  if (!project) return [];
  const rows = rowsOf(await api.get<unknown>(`${API}/projects/${encodeURIComponent(project)}/labels`, { quiet: true }));
  return rows.flatMap((r): SchemaChoice[] => (text(r.name) && matches(q, r.name) ? [{ value: r.name as string, label: r.name as string }] : []));
};

/** The accounts that can see the step's project (`GET /tasks/people?project=&q=`): the id is the value, the name the label. */
export const loadPeopleChoices: SchemaChoiceLoader = async ({ q, api, values, flow, chosen }) => {
  const project = projectOf(values, flow, chosen);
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
  const chooser = (kind: 0 | 1 | 2) => ({ format: TASK_PROJECT_FORMAT, label: (locale: string) => chooserLabel(locale, kind), needed: projectUnknown });
  registerSchemaChoices(TASK_STATUS_FORMAT, loadStatusChoices, { note: true, depends: projectDependency, chooser: chooser(0) });
  registerSchemaChoices(TASK_PEOPLE_FORMAT, loadPeopleChoices, { note: true, depends: projectDependency, chooser: chooser(1) });
  registerSchemaChoices(TASK_LABELS_FORMAT, loadLabelChoices, { note: true, depends: projectDependency, chooser: chooser(2) });
}
