import { describe, expect, it } from 'vitest';
import { exclusivePair, reconcileConfig, taskConfigProblems } from './taskRules';

describe('the settings of the tasks steps that exclude each other', () => {
  it('knows the pairs of the task trigger and of the wait step, and none of the other steps', () => {
    expect(exclusivePair('trigger.task')).toEqual(['toStatus', 'toCategory']);
    expect(exclusivePair('tasks.wait')).toEqual(['status', 'category']);
    expect(exclusivePair('tasks.move')).toBeUndefined();
  });

  it('choosing one clears the other', () => {
    expect(reconcileConfig('trigger.task', { toCategory: 'done' }, { toCategory: 'done', toStatus: 'Review' })).toEqual({ toStatus: 'Review' });
    expect(reconcileConfig('trigger.task', { toStatus: 'Review' }, { toStatus: 'Review', toCategory: 'active' })).toEqual({ toCategory: 'active' });
    expect(reconcileConfig('tasks.wait', { ref: 'A-1', category: 'done' }, { ref: 'A-1', category: 'done', status: 'Done' })).toEqual({ ref: 'A-1', status: 'Done' });
  });

  it('keeps both while the changed one is empty or when nothing of the pair changed', () => {
    expect(reconcileConfig('trigger.task', { toStatus: 'A', toCategory: 'done' }, { toStatus: 'A', toCategory: 'done', project: 'X' })).toEqual({ toStatus: 'A', toCategory: 'done', project: 'X' });
    expect(reconcileConfig('trigger.task', { toStatus: 'A' }, { toStatus: '' })).toEqual({ toStatus: '' });
    expect(reconcileConfig('tasks.move', {}, { status: 'x' })).toEqual({ status: 'x' });
  });
});

describe('the problems of a tasks step the form checks itself', () => {
  it('moved settings need moved among the events', () => {
    expect(taskConfigProblems('trigger.task', { on: ['created'], project: 'A', toCategory: 'done' })).toEqual({ toCategory: 'builder.tasks.onlyMoved' });
    expect(taskConfigProblems('trigger.task', { on: ['moved', 'created'], project: 'A', toStatus: 'Done' })).toEqual({});
    expect(taskConfigProblems('trigger.task', { on: [], project: 'A', toStatus: 'Done' })).toEqual({ toStatus: 'builder.tasks.onlyMoved' });
    expect(taskConfigProblems('trigger.task', { project: 'A' })).toEqual({});
  });

  it('a status and a category together are refused (a definition typed in the code view can hold both)', () => {
    expect(taskConfigProblems('trigger.task', { on: ['moved'], project: 'A', toStatus: 'Done', toCategory: 'done' })).toEqual({ toCategory: 'builder.tasks.notBoth' });
    expect(taskConfigProblems('tasks.wait', { ref: 'A-1', status: 'Done', category: 'done' })).toEqual({ category: 'builder.tasks.notBoth' });
    expect(taskConfigProblems('tasks.wait', { ref: 'A-1', category: 'done' })).toEqual({});
  });

  it('templates are not judged (the server renders them)', () => {
    expect(taskConfigProblems('tasks.wait', { ref: 'A-1', status: '{{ vars.s }}', category: 'done' })).toEqual({ category: 'builder.tasks.notBoth' });
    expect(taskConfigProblems('trigger.task', { on: '{{ vars.on }}', project: 'A', toStatus: 'x' })).toEqual({});
  });

  it('other steps have none', () => {
    expect(taskConfigProblems('action.log', { status: 'a', category: 'b' })).toEqual({});
  });
});
