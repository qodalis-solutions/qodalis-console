// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ReportDefinition, ReportParameter, ReportSource } from './api';
import {
  groupSources, missingParameters, sourceKey, sourceModes, newDataset,
  conditionProblem, cronFromParts, defaultValues, inlineLiterals, isCron, moveItem, newBlock, outputNames, paramProblems, paramsFromQuery, paramsToQuery, partsFromCron,
  readPins, sqlLiteral, sqlParameterNames, spanClass, toRequestParams, togglePin, validateDefinition, valuesFromRequest, withChartKind, writePins,
} from './reportsView';

const PARAMS: ReportParameter[] = [
  { key: 'range', label: 'Period', type: 'dateRange', default: 'last-7-days', required: true },
  { key: 'plan', label: 'Plan', type: 'enum', options: [{ value: 'free', label: 'Free' }] },
  { key: 'countries', label: 'Countries', type: 'multiEnum', options: [{ value: 'MD', label: 'MD' }] },
  { key: 'n', label: 'N', type: 'integer', min: 1, max: 10 },
  { key: 'ratio', label: 'Ratio', type: 'number' },
  { key: 'on', label: 'On', type: 'boolean', default: true },
  { key: 'name', label: 'Name', type: 'string', min: 2, max: 4 },
  { key: 'day', label: 'Day', type: 'date' },
];

describe('parameter values', () => {
  it('starts from the defaults', () => {
    const v = defaultValues(PARAMS);
    expect(v.range).toEqual({ preset: 'last-7-days', from: '', to: '' });
    expect(v.on).toBe(true);
    expect(v.countries).toEqual([]);
    expect(v.plan).toBe('');
    expect(defaultValues([{ key: 'r', label: 'R', type: 'dateRange', default: { from: '2026-01-01T00:00:00Z', to: '2026-02-01T00:00:00Z' } }]).r).toEqual({ preset: '', from: '2026-01-01', to: '2026-01-31' });
  });

  it('builds the run request: typed, without the empty optional ones', () => {
    const v = { ...defaultValues(PARAMS), plan: 'free', countries: ['MD'], n: '3', ratio: '0.5', name: 'ab', day: '2026-03-01' };
    expect(toRequestParams(PARAMS, v)).toEqual({ range: 'last-7-days', plan: 'free', countries: ['MD'], n: 3, ratio: 0.5, on: true, name: 'ab', day: '2026-03-01' });
    // An optional parameter without a value is null
    expect(toRequestParams(PARAMS, defaultValues(PARAMS))).toMatchObject({ plan: null, countries: null, n: null, ratio: null, name: null, day: null });
    // The picked last day is included: `to` is the start of the next day
    expect(toRequestParams(PARAMS, { ...v, range: { preset: '', from: '2026-01-01', to: '2026-01-31' } }).range).toEqual({ from: '2026-01-01', to: '2026-02-01' });
    expect(toRequestParams(PARAMS, { ...v, range: { preset: '', from: '2026-02-01', to: '2026-02-28' } }).range).toEqual({ from: '2026-02-01', to: '2026-03-01' });
  });

  it('finds what is wrong with a value', () => {
    const v = { ...defaultValues(PARAMS), n: '11', ratio: 'abc', name: 'abcde', range: { preset: '', from: '2026-02-02', to: '2026-02-01' } };
    expect(paramProblems(PARAMS, v)).toEqual({ n: { code: 'max', bound: 10 }, ratio: { code: 'number' }, name: { code: 'maxLength', bound: 4 }, range: { code: 'range' } });
    expect(paramProblems(PARAMS, { ...defaultValues(PARAMS), range: { preset: '', from: '', to: '' } }).range).toEqual({ code: 'required' });
    expect(paramProblems(PARAMS, { ...defaultValues(PARAMS), n: '1.5' }).n).toEqual({ code: 'integer' });
    expect(paramProblems(PARAMS, { ...defaultValues(PARAMS), n: '0' }).n).toEqual({ code: 'min', bound: 1 });
    expect(paramProblems(PARAMS, { ...defaultValues(PARAMS), name: 'a' }).name).toEqual({ code: 'minLength', bound: 2 });
  });

  it('round-trips a share link', () => {
    const v = { ...defaultValues(PARAMS), plan: 'free', countries: ['MD', 'RO'], range: { preset: '', from: '2026-01-01', to: '2026-02-01' }, on: false };
    const query = new URLSearchParams(paramsToQuery(PARAMS, v));
    expect(query.get('p.range')).toBe('2026-01-01..2026-02-01');
    expect(query.getAll('p.countries')).toEqual(['MD', 'RO']);
    expect(paramsFromQuery(PARAMS, query)).toEqual({ ...v });
    // A link without parameters is the defaults; keys that are not parameters are ignored
    expect(paramsFromQuery(PARAMS, new URLSearchParams('page=2&tab=runs'))).toEqual(defaultValues(PARAMS));
  });

  it('reads the params of a stored run back into the form', () => {
    expect(valuesFromRequest(PARAMS, { range: { from: '2026-01-01T00:00:00Z', to: '2026-02-01T00:00:00Z' }, plan: 'free', countries: ['MD'], n: 4, on: false }))
      .toMatchObject({ range: { preset: '', from: '2026-01-01', to: '2026-01-31' }, plan: 'free', countries: ['MD'], n: '4', on: false });
  });
});

describe('layout', () => {
  it('clamps widths to the 12-column grid', () => {
    expect(spanClass(undefined)).toContain('sm:col-span-12');
    expect(spanClass(4)).toContain('sm:col-span-4');
    expect(spanClass(0)).toContain('sm:col-span-1');
    expect(spanClass(40)).toContain('sm:col-span-12');
    expect(spanClass(6)).toContain('col-span-1 ');
  });
});

const valid = (): ReportDefinition => ({
  id: 'r1', title: 'R', parameters: [], datasets: [{ id: 'd', source: { provider: 'data-explorer', source: 's', query: 'SELECT 1' } }], blocks: [{ id: 'b1', type: 'table', dataset: 'd' }],
});

describe('validateDefinition', () => {
  const codes = (d: ReportDefinition, isNew = true) => validateDefinition(d, { isNew }).map(p => `${p.path}:${p.code}`);

  it('accepts a complete report', () => expect(codes(valid())).toEqual([]));

  it('checks ids, title and blocks', () => {
    expect(codes({ ...valid(), id: '', title: ' ', blocks: [] })).toEqual(['id:required', 'title:required', 'blocks:blocks']);
    expect(codes({ ...valid(), id: 'Bad' })).toEqual(['id:idFormat']);
    // The id of a saved report is not checked again
    expect(codes({ ...valid(), id: 'Bad' }, false)).toEqual([]);
  });

  it('checks parameters', () => {
    const d = valid();
    d.parameters = [{ key: '1x', label: 'A', type: 'string' }, { key: 'ok', label: '', type: 'enum', options: [] }, { key: 'ok', label: 'B', type: 'integer', min: 5, max: 1 }];
    expect(codes(d)).toEqual(['parameters[0].key:keyFormat', 'parameters[1].label:required', 'parameters[1].options:options', 'parameters[2].key:duplicate', 'parameters[2].min:minMax']);
  });

  it('checks datasets and what blocks refer to', () => {
    const d = valid();
    d.datasets = [{ id: 'd', source: { provider: 'data-explorer', source: '', query: '' } }, { id: 'd', source: { provider: 'data-explorer', source: 's', model: { from: { table: '' }, columns: [] } } }];
    expect(codes(d)).toEqual(expect.arrayContaining(['datasets[0].source:required', 'datasets[0].query:required', 'datasets[1].id:duplicate', 'datasets[1].table:required', 'datasets[1].columns:columns']));
    expect(codes({ ...valid(), blocks: [{ id: 'b', type: 'stat', dataset: 'zzz', value: '' }] })).toEqual(['blocks[0].dataset:dataset', 'blocks[0].value:required']);
  });

  it('needs a provider and a source; a code source needs nothing more, a query source a query', () => {
    const d = valid();
    d.datasets = [
      { id: 'd', source: { provider: '', source: '' } },
      { id: 'b', source: { provider: 'code', source: 'sales.plans' } },
      { id: 'c', source: { provider: 'http', source: 'rates', query: '  ' } },
      { id: 'e', source: { provider: 'http', source: 'rates', query: '$.rates' } },
    ];
    expect(codes(d)).toEqual(['datasets[0].source:required', 'datasets[2].query:required']);
  });

  it('checks block ids, widths and chart forms', () => {
    const d = valid();
    d.blocks = [
      { id: 'a', type: 'text', markdown: '' },
      { id: 'a b', type: 'chart', dataset: 'd', width: 13, chart: { kind: 'donut', x: '', series: [{ column: 'a' }, { column: '' }] } },
    ];
    expect(codes(d)).toEqual(['blocks[0].markdown:required', 'blocks[1].id:blockIdFormat', 'blocks[1].width:width', 'blocks[1].x:required', 'blocks[1].series:series', 'blocks[1].series:donutSeries']);
  });

  it('checks the joins, filters and orders of a visual query', () => {
    const d = valid();
    d.datasets = [{
      id: 'd',
      source: { provider: 'data-explorer', source: 's', model: { from: { table: 'a', alias: 't0' }, columns: [{ column: '' }], joins: [{ table: 'b', alias: 't1', type: 'inner', on: [{ left: '', right: '' }] }], where: [{ column: 't0.x', op: '=' }], orderBy: [{ column: '' }] } },
    }];
    expect(codes(d)).toEqual(expect.arrayContaining(['datasets[0].columns:columnEmpty', 'datasets[0].joins[0]:join', 'datasets[0].where[0]:condition', 'datasets[0].orderBy:order']));
  });

  it('knows which conditions lack a value', () => {
    expect(conditionProblem({ column: 'a', op: 'isNull' })).toBe(false);
    expect(conditionProblem({ column: 'a', op: '=' })).toBe(true);
    expect(conditionProblem({ column: 'a', op: '=', value: 0 })).toBe(false);
    expect(conditionProblem({ column: 'a', op: '=', value: { param: 'p' } })).toBe(false);
    expect(conditionProblem({ column: 'a', op: 'in', value: [] })).toBe(true);
    expect(conditionProblem({ column: 'a', op: 'in', value: [1] })).toBe(false);
    expect(conditionProblem({ column: 'a', op: 'between', value: [1] })).toBe(true);
    expect(conditionProblem({ column: 'a', op: 'between', value: [1, { param: 'x' }] })).toBe(false);
    expect(conditionProblem({ column: 'a', op: 'inRange', value: { param: 'range' } })).toBe(false);
    expect(conditionProblem({ column: 'a', op: 'inRange' })).toBe(true);
  });
});

describe('builder helpers', () => {
  it('names the output columns of a visual query as the server does', () => {
    expect(outputNames({ from: { table: 'a' }, columns: [{ column: 't0.plan' }, { column: '*', aggregate: 'count' }, { column: 't0.total', aggregate: 'sum' }, { column: 't0.x', as: 'renamed' }, { column: '' }] })).toEqual(['plan', 'count', 'sum_total', 'renamed']);
  });

  it('lists the names a SQL dataset can use', () => {
    expect(sqlParameterNames([{ key: 'range', label: '', type: 'dateRange' }, { key: 'plan', label: '', type: 'enum' }])).toEqual(['range_from', 'range_to', 'plan']);
  });

  it('moves items and makes blocks with free ids', () => {
    expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(newBlock('stat', [{ id: 'b1', type: 'text', markdown: '' }, { id: 'b2', type: 'text', markdown: '' }]).id).toBe('b3');
    expect(newBlock('chart', [], 'd')).toMatchObject({ type: 'chart', dataset: 'd', chart: { kind: 'line', series: [{ column: '' }] } });
  });

  it('keeps chart settings that fit the kind', () => {
    const chart = { kind: 'combo' as const, x: 'd', stacked: true, series: [{ column: 'a', kind: 'bar' as const, axis: 'right' as const }, { column: 'b' }] };
    expect(withChartKind(chart, 'donut')).toEqual({ kind: 'donut', x: 'd', series: [{ column: 'a' }] });
    expect(withChartKind({ ...chart, kind: 'bar', horizontal: true }, 'line').horizontal).toBeUndefined();
  });

  it('writes the literals of a compiled query into its text, leaving the report parameters', () => {
    expect(sqlLiteral("O'Neil")).toBe("'O''Neil'");
    expect(sqlLiteral(true, 'postgres')).toBe('true');
    expect(sqlLiteral(true, 'mssql')).toBe('1');
    expect(sqlLiteral(null)).toBe('NULL');
    expect(inlineLiterals('WHERE a = @p0 AND b >= @range_from AND c IN (@p1)', { p0: "x'y", p1: [1, 2] })).toBe("WHERE a = 'x''y' AND b >= @range_from AND c IN (1, 2)");
    expect(inlineLiterals('SELECT @p0', undefined)).toBe('SELECT @p0');
  });
});

describe('schedules', () => {
  it('makes and reads cron presets', () => {
    expect(cronFromParts({ preset: 'daily', time: '09:05', weekday: 1, day: 1, custom: '' })).toBe('5 9 * * *');
    expect(cronFromParts({ preset: 'weekly', time: '08:00', weekday: 3, day: 1, custom: '' })).toBe('0 8 * * 3');
    expect(cronFromParts({ preset: 'monthly', time: '23:30', weekday: 1, day: 15, custom: '' })).toBe('30 23 15 * *');
    expect(cronFromParts({ preset: 'custom', time: '', weekday: 1, day: 1, custom: ' */5 * * * * ' })).toBe('*/5 * * * *');
    expect(partsFromCron('5 9 * * *')).toMatchObject({ preset: 'daily', time: '09:05' });
    expect(partsFromCron('0 8 * * 3')).toMatchObject({ preset: 'weekly', weekday: 3 });
    expect(partsFromCron('30 23 15 * *')).toMatchObject({ preset: 'monthly', day: 15, time: '23:30' });
    expect(partsFromCron('*/5 * * * *')).toMatchObject({ preset: 'custom', custom: '*/5 * * * *' });
  });

  it('validates a cron expression', () => {
    for (const ok of ['* * * * *', '*/15 8-18 * * 1-5', '0 8 1,15 * *']) expect(isCron(ok), ok).toBe(true);
    for (const bad of ['every day', '* * * *', '* * * * * *', '']) expect(isCron(bad), bad).toBe(false);
  });
});

describe('pins', () => {
  it('keeps them per user in the local storage and toggles one', () => {
    localStorage.clear();
    expect(readPins('u1')).toEqual([]);
    const pin = { reportId: 'r', blockId: 'b', params: { a: 1 } };
    writePins('u1', togglePin([], pin));
    expect(readPins('u1')).toEqual([pin]);
    expect(readPins('u2')).toEqual([]);
    expect(togglePin([pin], pin)).toEqual([]);
  });

  it('ignores a damaged value', () => {
    localStorage.setItem('qcli.reports.pins.u1', '{not json');
    expect(readPins('u1')).toEqual([]);
    localStorage.setItem('qcli.reports.pins.u1', JSON.stringify([{ nope: 1 }, { reportId: 'r', blockId: 'b', params: {} }]));
    expect(readPins('u1')).toHaveLength(1);
  });
});

describe('data providers', () => {
  const source = (provider: string, id: string, extra: Partial<ReportSource['capabilities']> = {}): ReportSource => ({
    provider, id, title: id, capabilities: { query: true, builder: false, schema: false, parameters: false, ...extra },
  });

  it('groups the sources by provider in the providers\' order, and lists an unknown provider by its id', () => {
    const groups = groupSources(
      [{ id: 'data-explorer', title: 'Data explorer' }, { id: 'code', title: 'Code' }, { id: 'empty', title: 'Empty' }],
      [source('code', 'x'), source('data-explorer', 'a'), source('data-explorer', 'b'), source('other', 'z')],
    );
    expect(groups.map(g => [g.provider.title, g.sources.map(s => s.id)])).toEqual([['Data explorer', ['a', 'b']], ['Code', ['x']], ['other', ['z']]]);
  });

  it('derives the modes from the capabilities (the builder also needs the server to have one)', () => {
    expect(sourceModes(source('p', 'a', { builder: true }), true)).toEqual({ builder: true, query: true });
    expect(sourceModes(source('p', 'a', { builder: true }), false)).toEqual({ builder: false, query: true });
    expect(sourceModes(source('code', 'c', { query: false }), true)).toEqual({ builder: false, query: false });
    expect(sourceModes(undefined, true)).toEqual({ builder: false, query: false });
  });

  it('keys a source by provider and id, and starts a dataset in query mode', () => {
    expect(sourceKey('http', 'rates')).not.toBe(sourceKey('data-explorer', 'rates'));
    expect(newDataset([{ id: 'data1', source: { provider: '', source: '' } }], 'http', 'rates')).toEqual({ id: 'data2', source: { provider: 'http', source: 'rates', query: '' } });
  });

  it('lists the declared parameters the report does not have yet, by key', () => {
    const declared: ReportParameter[] = [{ key: 'range', label: 'P', type: 'dateRange' }, { key: 'region', label: 'R', type: 'string' }];
    expect(missingParameters(declared, [{ key: 'range', label: 'Period', type: 'dateRange' }]).map(p => p.key)).toEqual(['region']);
    expect(missingParameters(undefined, [])).toEqual([]);
  });
});
