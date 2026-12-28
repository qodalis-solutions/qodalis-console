import { registerSchemaChoices, type ExtensionApi, type SchemaChoice, type SchemaChoiceLoader } from '@qodalis/console-kit';
import { loadFlowChoices } from './actions/flowChoices';

/** The schema `format`s of the plugin blocks' settings (spec 7d): each is a list of what the plugin has, loaded when the field opens. */
export const FLOW_FORMAT = 'flow';
export const REPORT_FORMAT = 'report';
export const DATABASE_FORMAT = 'database-connection';
export const CONTAINER_FORMAT = 'docker-container';

type Row = Record<string, unknown>;

/** The rows of a list answer in any of its shapes: a plain list, `{ items }`, or the list under a named key (docker's `containers`). */
const rowsOf = (answer: unknown, key?: string): Row[] => {
  if (Array.isArray(answer)) return answer as Row[];
  const o = (answer ?? {}) as Row;
  const list = (key && Array.isArray(o[key]) ? o[key] : o.items) as unknown;
  if (!Array.isArray(list)) throw new Error('Unexpected answer of a list');
  return list as Row[];
};
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const matches = (q: string, ...values: unknown[]) => !q.trim() || values.some(v => text(v)?.toLowerCase().includes(q.trim().toLowerCase()));

async function load(api: ExtensionApi, path: string, q: string, key: string | undefined, choice: (row: Row) => SchemaChoice | null, search = true): Promise<SchemaChoice[]> {
  const params = new URLSearchParams({ page: '1', size: '50' });
  if (search && q.trim()) params.set('q', q.trim());
  const answer = await api.get<unknown>(`${path}${path.includes('?') ? '&' : '?'}${params}`, { quiet: true });
  return rowsOf(answer, key).map(choice).filter((c): c is SchemaChoice => !!c && matches(q, c.value, c.label, c.description)).slice(0, 50);
}

/** The reports plugin's reports (`GET /api/v1/qcli/reports?q=`): the report's id; its title is the label. */
export const loadReportChoices: SchemaChoiceLoader = ({ q, api }) =>
  load(api, '/api/v1/qcli/reports', q, undefined, r => (text(r.id) ? { value: r.id as string, label: text(r.title) || (r.id as string), description: r.id as string } : null));

/** The databases plugin's databases (`GET /api/v1/qcli/databases`, answered as `{ databases }`, `{ items }` or a bare list): the database's name; its dialect is the second line. */
export const loadDatabaseChoices: SchemaChoiceLoader = ({ q, api }) =>
  load(api, '/api/v1/qcli/databases', q, 'databases', r => (text(r.name) ? { value: r.name as string, label: r.name as string, description: text(r.dialect) } : null), false);

/** The docker plugin's containers, stopped ones too (`GET /api/v1/qcli/docker/containers?all=true&q=`): the container's name; its image is the second line. */
export const loadContainerChoices: SchemaChoiceLoader = ({ q, api }) =>
  load(api, '/api/v1/qcli/docker/containers?all=true', q, 'containers', r => (text(r.name) ? { value: (r.name as string).replace(/^\//, ''), label: (r.name as string).replace(/^\//, ''), description: text(r.image) } : null));

/** Makes the settings of these formats lists of the server's flows, reports, databases and containers. A plugin that is not there answers an error: the field stays plain text. */
export function registerBlockChoices(): void {
  registerSchemaChoices(FLOW_FORMAT, loadFlowChoices);
  registerSchemaChoices(REPORT_FORMAT, loadReportChoices);
  registerSchemaChoices(DATABASE_FORMAT, loadDatabaseChoices);
  registerSchemaChoices(CONTAINER_FORMAT, loadContainerChoices);
}
