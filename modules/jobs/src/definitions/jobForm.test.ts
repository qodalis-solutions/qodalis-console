import { describe, expect, it } from 'vitest';
import { definitionFromForm, emptyForm, formFromDefinition, isCron, parseDuration, sameForm, validateDefinitionForm, type DefinitionForm } from './jobForm';
import type { JobDefinition } from './types';

const ok = { isNew: true, flowsInstalled: true };
const command = (over: Partial<DefinitionForm> = {}): DefinitionForm => ({ ...emptyForm('command'), name: 'prune', settings: { commands: ['flows runs prune --yes'] }, ...over });
const errors = (form: DefinitionForm, options = ok) => validateDefinitionForm(form, options);

describe('parseDuration', () => {
  it('reads a number and a unit in seconds', () => {
    expect(parseDuration('30s')).toBe(30);
    expect(parseDuration('5m')).toBe(300);
    expect(parseDuration(' 2 H ')).toBe(7200);
    expect(parseDuration('1d')).toBe(86400);
  });
  it('is null for anything else', () => {
    for (const bad of ['', '10', 's', '1.5h', '-5m', '5 min', '1w']) expect(parseDuration(bad), bad).toBeNull();
  });
});

describe('isCron', () => {
  it('wants five fields', () => {
    expect(isCron('0 3 * * *')).toBe(true);
    expect(isCron('*/5 9-17 * * 1-5')).toBe(true);
    expect(isCron('0 3 * *')).toBe(false);
    expect(isCron('0 0 3 * * *')).toBe(false);
    expect(isCron('')).toBe(false);
    expect(isCron('0 3 * * ;')).toBe(false);
  });
});

describe('definitionFromForm and formFromDefinition', () => {
  it('writes only what is set, with the defaults left to the server', () => {
    expect(definitionFromForm(command())).toEqual({ name: 'prune', enabled: true, run: { type: 'command', commands: ['flows runs prune --yes'] } });
  });

  it('round-trips a full command job', () => {
    const def: JobDefinition = {
      name: 'prune-flow-runs', title: 'Prune', description: 'Keeps a month', enabled: false, schedule: '0 3 * * *', timeZone: 'Europe/Bucharest',
      permissions: ['commands:execute'], run: { type: 'command', commands: ['a', 'b'], continueOnError: true },
      retry: { times: 2, delay: '1m', strategy: 'exponential' }, timeout: '10m', overlap: 'queue', notifyOnFailure: true, group: 'maintenance', tags: ['flows', 'ops'],
    };
    expect(definitionFromForm(formFromDefinition(def))).toEqual(def);
  });

  it('round-trips an http job, an interval, an on-event job with its filter, and a manual one', () => {
    const http: JobDefinition = { name: 'ping', enabled: true, interval: '30s', permissions: ['http:request'], run: { type: 'http', method: 'POST', url: 'https://example.com/hook', headers: { a: 'b' }, body: '{}', expectStatus: 204 } };
    expect(definitionFromForm(formFromDefinition(http))).toEqual(http);
    const event: JobDefinition = { name: 'react', enabled: true, onEvent: 'store:*', filter: 'data.total > 10', run: { type: 'flow', flow: 'big-orders', input: { a: 1 }, wait: false }, permissions: ['flows:run'] };
    expect(definitionFromForm(formFromDefinition(event))).toEqual(event);
    const manual: JobDefinition = { name: 'by-hand', enabled: true, run: { type: 'command', commands: ['echo hi'] } };
    const form = formFromDefinition(manual);
    expect(form.when).toBe('manual');
    expect(definitionFromForm(form)).toEqual(manual);
  });

  it('keeps a plugin step’s settings under with', () => {
    const def: JobDefinition = { name: 'tell', enabled: true, schedule: '0 9 * * *', run: { type: 'messaging.send', with: { channel: 'email', to: 'a@b.c' } } };
    const form = formFromDefinition(def);
    expect(form.kind).toBe('messaging.send');
    expect(form.settings).toEqual({ channel: 'email', to: 'a@b.c' });
    expect(definitionFromForm(form)).toEqual(def);
  });

  it('writes the trigger the form says and drops the others’ values', () => {
    const base = command({ schedule: '0 3 * * *', timeZone: 'UTC', interval: '1m', onEvent: 'a:b', filter: 'x' });
    expect(definitionFromForm({ ...base, when: 'schedule' })).toMatchObject({ schedule: '0 3 * * *', timeZone: 'UTC' });
    expect(definitionFromForm({ ...base, when: 'schedule' })).not.toHaveProperty('interval');
    expect(definitionFromForm({ ...base, when: 'interval' })).toMatchObject({ interval: '1m' });
    expect(definitionFromForm({ ...base, when: 'interval' })).not.toHaveProperty('schedule');
    expect(definitionFromForm({ ...base, when: 'event' })).toMatchObject({ onEvent: 'a:b', filter: 'x' });
    const manual = definitionFromForm({ ...base, when: 'manual' });
    for (const key of ['schedule', 'interval', 'onEvent', 'timeZone', 'filter']) expect(manual).not.toHaveProperty(key);
  });

  it('normalizes cron spacing, durations and tags, and drops blank commands', () => {
    const def = definitionFromForm(command({ when: 'schedule', schedule: ' 0   3 * * * ', timeout: ' 10 M ', tags: 'a, b,A, ,c', settings: { commands: ['x', '  ', ''] } }));
    expect(def.schedule).toBe('0 3 * * *');
    expect(def.timeout).toBe('10m');
    expect(def.tags).toEqual(['a', 'b', 'c']);
    expect((def.run as { commands: string[] }).commands).toEqual(['x']);
  });

  it('sends the retry only when something is set, and a zero count', () => {
    expect(definitionFromForm(command())).not.toHaveProperty('retry');
    expect(definitionFromForm(command({ retryTimes: '0' })).retry).toEqual({ times: 0 });
    expect(definitionFromForm(command({ retryTimes: '3', retryDelay: '30s', retryStrategy: 'linear' })).retry).toEqual({ times: 3, delay: '30s', strategy: 'linear' });
  });

  it('sameForm compares what would be saved', () => {
    expect(sameForm(command(), command({ title: ' ' }))).toBe(true);
    expect(sameForm(command(), command({ title: 'x' }))).toBe(false);
  });
});

describe('validateDefinitionForm', () => {
  it('a valid command job has no problem', () => expect(errors(command())).toEqual({}));

  it('the name of a new job follows the pattern; an existing job’s name is not checked', () => {
    for (const bad of ['', 'Prune', '1abc', 'a_b', 'a b', 'x'.repeat(61)]) expect(errors(command({ name: bad })).name, bad).toBe('definitions.error.name');
    for (const good of ['a', 'prune-flow-runs', 'x'.repeat(60)]) expect(errors(command({ name: good })).name, good).toBeUndefined();
    expect(errors(command({ name: 'Old Name' }), { ...ok, isNew: false }).name).toBeUndefined();
  });

  it('a schedule is a cron of five fields, with a known time zone', () => {
    expect(errors(command({ when: 'schedule', schedule: '0 3 * * *', timeZone: 'Europe/Bucharest' }))).toEqual({});
    expect(errors(command({ when: 'schedule', schedule: '0 3 * *' })).schedule).toBe('definitions.error.schedule');
    expect(errors(command({ when: 'schedule', schedule: '0 3 * * *', timeZone: 'Mars/Olympus' })).timeZone).toBe('definitions.error.timeZone');
  });

  it('an interval is at least ten seconds', () => {
    expect(errors(command({ when: 'interval', interval: '10s' }))).toEqual({});
    expect(errors(command({ when: 'interval', interval: '9s' })).interval).toBe('definitions.error.interval');
    expect(errors(command({ when: 'interval', interval: 'soon' })).interval).toBe('definitions.error.interval');
    expect(errors(command({ when: 'interval', interval: '' })).interval).toBe('definitions.error.interval');
  });

  it('an event is a type or a namespace with *, and needs the flows plugin', () => {
    expect(errors(command({ when: 'event', onEvent: 'store:order.created' }))).toEqual({});
    expect(errors(command({ when: 'event', onEvent: 'job:*' }))).toEqual({});
    expect(errors(command({ when: 'event', onEvent: 'nothing' })).onEvent).toBe('definitions.error.event');
    expect(errors(command({ when: 'event', onEvent: 'a:b' }), { ...ok, flowsInstalled: false }).when).toBe('definitions.error.flowsRequired');
  });

  it('a command job needs at least one command', () => {
    expect(errors(command({ settings: { commands: [] } })).settings).toBe('definitions.error.commands');
    expect(errors(command({ settings: { commands: [' '] } })).settings).toBe('definitions.error.commands');
    expect(errors(command({ settings: {} })).settings).toBe('definitions.error.commands');
  });

  it('an http job needs an http(s) URL, a sensible expected status and http:request', () => {
    const http = (over: Partial<DefinitionForm> = {}): DefinitionForm => ({ ...emptyForm('http'), name: 'ping', permissions: ['http:request'], settings: { url: 'https://example.com' }, ...over });
    expect(errors(http())).toEqual({});
    expect(errors(http({ settings: {} })).settings).toBe('definitions.error.url');
    expect(errors(http({ settings: { url: 'ftp://x' } })).settings).toBe('definitions.error.url');
    expect(errors(http({ settings: { url: 'https://x', expectStatus: 99 } })).settings).toBe('definitions.error.expectStatus');
    expect(errors(http({ permissions: [] })).permissions).toBe('definitions.error.httpPermission');
  });

  it('a flow job needs a flow, flows:run and the flows plugin', () => {
    const flow = (over: Partial<DefinitionForm> = {}): DefinitionForm => ({ ...emptyForm('flow'), name: 'f', permissions: ['flows:run'], settings: { flow: 'big-orders' }, ...over });
    expect(errors(flow())).toEqual({});
    expect(errors(flow({ settings: {} })).settings).toBe('definitions.error.flow');
    expect(errors(flow({ permissions: [] })).permissions).toBe('definitions.error.flowPermission');
    expect(errors(flow(), { ...ok, flowsInstalled: false }).kind).toBe('definitions.error.flowsRequired');
  });

  it('retries 0 to 10, delay and timeout as durations, a timeout of at most 24 hours', () => {
    expect(errors(command({ retryTimes: '10', retryDelay: '5s', timeout: '24h' }))).toEqual({});
    expect(errors(command({ retryTimes: '11' })).retryTimes).toBe('definitions.error.retryTimes');
    expect(errors(command({ retryTimes: '-1' })).retryTimes).toBe('definitions.error.retryTimes');
    expect(errors(command({ retryTimes: '1.5' })).retryTimes).toBe('definitions.error.retryTimes');
    expect(errors(command({ retryDelay: 'later' })).retryDelay).toBe('definitions.error.retryDelay');
    expect(errors(command({ timeout: '25h' })).timeout).toBe('definitions.error.timeout');
    expect(errors(command({ timeout: '1441m' })).timeout).toBe('definitions.error.timeout');
    expect(errors(command({ timeout: '0s' })).timeout).toBe('definitions.error.timeout');
    expect(errors(command({ timeout: 'x' })).timeout).toBe('definitions.error.timeout');
  });

  it('twenty tags at most, each at most 64 characters', () => {
    expect(errors(command({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`).join(',') })).tags).toBe('definitions.error.tags');
    expect(errors(command({ tags: 'x'.repeat(65) })).tags).toBe('definitions.error.tags');
    expect(errors(command({ tags: 'a, b' })).tags).toBeUndefined();
  });
});
