import { describe, expect, it } from 'vitest';
import type { ExtensionApi } from '@qodalis/console-kit';
import { loadLabelChoices, loadPeopleChoices, loadProjectChoices, loadStatusChoices, projectOf, projectDependency } from './taskChoices';

const fakeApi = (answers: Record<string, unknown>) => {
  const asked: string[] = [];
  const api = { get: async (path: string) => { asked.push(path); const hit = Object.entries(answers).find(([p]) => path.startsWith(p)); if (!hit) throw new Error(`404 ${path}`); return hit[1]; } } as unknown as ExtensionApi;
  return { api, asked };
};

describe('the project a tasks step works in', () => {
  it('is the project setting, upper-cased, or the project of a written task reference', () => {
    expect(projectOf({ project: 'demo' })).toBe('DEMO');
    expect(projectOf({ ref: 'RB-42' })).toBe('RB');
    expect(projectOf({ project: 'A1', ref: 'RB-42' })).toBe('A1');
    expect(projectOf({ parent: 'XY-1' })).toBeUndefined();
  });

  it('is unknown while it is a template or empty', () => {
    expect(projectOf({ project: '{{ vars.p }}' })).toBeUndefined();
    expect(projectOf({ ref: '{{ trigger.input.task.ref }}' })).toBeUndefined();
    expect(projectOf({})).toBeUndefined();
    expect(projectDependency({ ref: 'rb-1' })).toBe('RB');
    expect(projectDependency({})).toBe('');
  });
});

describe('the choice loaders of the tasks formats', () => {
  it('projects: key and name, searched on the server, one page', async () => {
    const { api, asked } = fakeApi({ '/api/v1/qcli/tasks/projects': { items: [{ key: 'DEMO', name: 'Demo project' }], total: 1 } });
    expect(await loadProjectChoices({ q: ' dem ', api, values: {} })).toEqual([{ value: 'DEMO', label: 'DEMO · Demo project' }]);
    expect(asked).toEqual(['/api/v1/qcli/tasks/projects?page=1&size=50&q=dem']);
  });

  it('statuses: the names of the project, filtered by the typed text; none while the project is unknown', async () => {
    const { api, asked } = fakeApi({ '/api/v1/qcli/tasks/projects/DEMO/statuses': { items: [{ name: 'Todo', category: 'todo' }, { name: 'In review', category: 'active' }, { name: 'Done', category: 'done' }], total: 3 } });
    expect(await loadStatusChoices({ q: 'rev', api, values: { project: 'DEMO' } })).toEqual([{ value: 'In review', label: 'In review', description: 'active' }]);
    expect((await loadStatusChoices({ q: '', api, values: { ref: 'demo-5' } })).map(c => c.value)).toEqual(['Todo', 'In review', 'Done']);
    expect(await loadStatusChoices({ q: '', api, values: {} })).toEqual([]);
    expect(asked).toHaveLength(2);
  });

  it('labels: the names of the project', async () => {
    const { api } = fakeApi({ '/api/v1/qcli/tasks/projects/DEMO/labels': { items: [{ name: 'bug' }, { name: 'ui' }], total: 2 } });
    expect(await loadLabelChoices({ q: 'ui', api, values: { project: 'DEMO' } })).toEqual([{ value: 'ui', label: 'ui' }]);
  });

  it('people: the account id with the name, searched on the server, of the project', async () => {
    const { api, asked } = fakeApi({ '/api/v1/qcli/tasks/people': { items: [{ id: 'u1', name: 'Ann' }], total: 1 } });
    expect(await loadPeopleChoices({ q: 'an', api, values: { project: 'DEMO' } })).toEqual([{ value: 'u1', label: 'Ann', description: 'u1' }]);
    expect(asked).toEqual(['/api/v1/qcli/tasks/people?project=DEMO&page=1&size=30&q=an']);
    expect(await loadPeopleChoices({ q: '', api, values: {} })).toEqual([]);
  });

  it('a failure reaches the field (it falls back to plain text)', async () => {
    const { api } = fakeApi({});
    await expect(loadProjectChoices({ q: '', api, values: {} })).rejects.toThrow();
    await expect(loadStatusChoices({ q: '', api, values: { project: 'X' } })).rejects.toThrow();
  });
});
