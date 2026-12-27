// The 25 tables of the IT schema used to judge the layout (also created in the demo PostgreSQL for a look in the browser).
import type { DataExplorerRelations } from '../api';
import type { LayoutEdge, LayoutNode } from './layout';

/** table: [its foreign keys as column > referenced table]; every table has an `id` key. */
export const IT_SCHEMA: Record<string, string[]> = {
  organizations: [],
  departments: ['org_id>organizations', 'parent_id>departments'],
  employees: ['department_id>departments', 'manager_id>employees'],
  roles: [],
  employee_roles: ['employee_id>employees', 'role_id>roles'],
  projects: ['org_id>organizations', 'owner_id>employees'],
  project_members: ['project_id>projects', 'employee_id>employees'],
  task_statuses: [],
  priorities: [],
  tasks: ['project_id>projects', 'assignee_id>employees', 'reporter_id>employees', 'status_id>task_statuses', 'priority_id>priorities', 'parent_task_id>tasks'],
  comments: ['task_id>tasks', 'author_id>employees'],
  attachments: ['task_id>tasks', 'uploader_id>employees'],
  labels: [],
  task_labels: ['task_id>tasks', 'label_id>labels'],
  sprints: ['project_id>projects'],
  sprint_tasks: ['sprint_id>sprints', 'task_id>tasks'],
  time_entries: ['task_id>tasks', 'employee_id>employees'],
  customers: ['org_id>organizations'],
  contracts: ['customer_id>customers', 'project_id>projects'],
  invoices: ['contract_id>contracts', 'customer_id>customers'],
  invoice_lines: ['invoice_id>invoices', 'task_id>tasks'],
  audit_log: ['employee_id>employees'],
  notifications: ['employee_id>employees', 'task_id>tasks'],
  feature_flags: [],
  settings: [],
};

/** The answer of `GET /relations` for a schema given as `IT_SCHEMA` (a `schema` puts the objects in a namespace). */
export function relationsOf(spec: Record<string, string[]>, namespaces: (table: string) => string | undefined = () => undefined): DataExplorerRelations {
  const objects = Object.entries(spec).map(([name, keys]) => {
    const fks = keys.map(k => k.split('>')[0]);
    return {
      name, label: name, type: 'table', ...(namespaces(name) ? { namespace: namespaces(name) } : {}),
      fields: [
        { name: 'id', type: 'integer', key: 'primary' as const, nullable: false },
        ...fks.map(f => ({ name: f, type: 'integer', key: 'foreign' as const, nullable: f.includes('parent') || f.includes('manager') })),
        { name: 'name', type: 'text' },
      ],
    };
  });
  const relations = Object.entries(spec).flatMap(([from, keys]) => keys.map(k => {
    const [column, to] = k.split('>');
    return { name: `${from}_${column}_fkey`, from: { object: from, fields: [column] }, to: { object: to, fields: ['id'] }, onDelete: 'no action', onUpdate: 'no action' };
  }));
  return { source: 'pg', truncated: false, objects, relations };
}

/** Boxes of keys only (a header and a row per key) and their edges, as the layout takes them. */
export function layoutInput(spec: Record<string, string[]>, width = 180): { nodes: LayoutNode[]; edges: LayoutEdge[] } {
  const nodes = Object.entries(spec).map(([id, keys]) => ({ id, width, height: 30 + (1 + keys.length) * 20 + 4 }));
  const edges = Object.entries(spec).flatMap(([from, keys]) => keys.map((k, i): LayoutEdge => {
    const [column, to] = k.split('>');
    return { id: `${from}.${column}`, from, to, fromY: 30 + (1 + i) * 20 + 10, toY: 30 + 10 };
  }));
  return { nodes, edges };
}
