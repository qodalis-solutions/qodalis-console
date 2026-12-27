import { describe, expect, it } from 'vitest';
import type { ExtensionApi } from '@qodalis/console-kit';
import { chooserLabel, loadLabelChoices, loadPeopleChoices, loadProjectChoices, loadStatusChoices, projectOf, projectDependency } from './taskChoices';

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

describe('the project of a step from the flow around it', () => {
  const flow = (trigger: { type: string; config: Record<string, unknown> } | undefined, ...nodes: Array<{ id: string; type: string; config: Record<string, unknown> }>) =>
    ({ nodeId: 'move', trigger, nodes: [...(trigger ? [{ id: 'trigger', ...trigger }] : []), ...nodes] });
  const TEMPLATE = { ref: '{{ trigger.input.task.ref }}' };

  it('takes the step\u2019s own project, then a written ref, then the trigger\u2019s project', () => {
    const f = flow({ type: 'trigger.task', config: { project: 'trg' } });
    expect(projectOf({ ...TEMPLATE, project: 'own' }, f)).toBe('OWN');
    expect(projectOf({ ref: 'RB-1' }, f)).toBe('RB');
    expect(projectOf(TEMPLATE, f)).toBe('TRG');
  });

  it('ignores a trigger that is not the task trigger or has a template project', () => {
    expect(projectOf(TEMPLATE, flow({ type: 'trigger.event', config: { project: 'X' } }))).toBeUndefined();
    expect(projectOf(TEMPLATE, flow({ type: 'trigger.task', config: { project: '{{ vars.p }}' } }))).toBeUndefined();
  });

  it('follows a ref template to the single tasks.create step it names', () => {
    const make = { id: 'make', type: 'tasks.create', config: { project: 'ops' } };
    const f = flow({ type: 'trigger.manual', config: {} }, make, { id: 'other', type: 'tasks.create', config: { project: 'dev' } });
    expect(projectOf({ ref: '{{ steps.make.output.ref }}' }, f)).toBe('OPS');
    expect(projectOf({ ref: '{{ steps.nope.output.ref }}' }, f)).toBeUndefined();
    expect(projectOf({ ref: '{{ steps.make.output.ref }} / {{ steps.other.output.ref }}' }, f)).toBeUndefined();
    // the create step's project may be a template: unknown
    expect(projectOf({ ref: '{{ steps.q.output.ref }}' }, flow(undefined, { id: 'q', type: 'tasks.create', config: { project: '{{ vars.p }}' } }))).toBeUndefined();
  });

  it('takes what the person picked in the chooser last', () => {
    expect(projectOf(TEMPLATE, flow(undefined), 'pick')).toBe('PICK');
    expect(projectOf(TEMPLATE, flow({ type: 'trigger.task', config: { project: 'trg' } }), 'pick')).toBe('TRG');
  });

  it('has the chooser\u2019s label in all 11 languages', () => {
    for (const code of ['en', 'es', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'zh', 'ru', 'ro']) expect(chooserLabel(code), code).toContain('…');
    expect(chooserLabel('xx')).toBe(chooserLabel('en'));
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

  it('the statuses of a template ref come from the flow\u2019s trigger project', async () => {
    const { api, asked } = fakeApi({ '/api/v1/qcli/tasks/projects/TRG/statuses': { items: [{ name: 'Open', category: 'todo' }], total: 1 } });
    const flow = { nodeId: 'm', trigger: { type: 'trigger.task', config: { project: 'trg' } }, nodes: [] };
    expect((await loadStatusChoices({ q: '', api, values: { ref: '{{ trigger.input.task.ref }}' }, flow })).map(c => c.value)).toEqual(['Open']);
    expect(asked).toEqual(['/api/v1/qcli/tasks/projects/TRG/statuses']);
    expect((await loadStatusChoices({ q: '', api, values: { ref: '{{ x }}' }, chosen: 'trg' })).length).toBe(1);
  });

  it('a failure reaches the field (it falls back to plain text)', async () => {
    const { api } = fakeApi({});
    await expect(loadProjectChoices({ q: '', api, values: {} })).rejects.toThrow();
    await expect(loadStatusChoices({ q: '', api, values: { project: 'X' } })).rejects.toThrow();
  });
});
