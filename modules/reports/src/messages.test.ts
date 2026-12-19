import { describe, expect, it } from 'vitest';
import { LOCALES } from '@qodalis/console-kit';
import { BUCKETS, DATE_RANGE_PRESETS, OPERATORS, PARAMETER_TYPES } from './api';
import { messages } from './messages';

const en = messages.reports.en as Record<string, string>;

describe('reports messages', () => {
  it('translates every English text in the 10 other languages', () => {
    for (const { code } of LOCALES) {
      if (code === 'en') continue;
      const table = (messages.reports as Record<string, Record<string, string>>)[code];
      expect(Object.keys(en).filter(key => !table[key]), code).toEqual([]);
      // No language has keys English lacks
      expect(Object.keys(table).filter(key => !(key in en)), code).toEqual([]);
    }
  });

  it('keeps the {placeholders} of every text in every language', () => {
    for (const { code } of LOCALES) {
      const table = (messages.reports as Record<string, Record<string, string>>)[code];
      for (const [key, text] of Object.entries(en)) {
        const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
        expect(names(table[key]), `${code} ${key}`).toEqual(names(text));
      }
    }
  });

  it('has the texts the code builds keys for', () => {
    const wanted = [
      ...DATE_RANGE_PRESETS.map(p => `preset.${p}`),
      ...PARAMETER_TYPES.map(p => `param.type.${p}`),
      ...BUCKETS.map(b => `bucket.${b}`),
      ...OPERATORS.map(o => `visual.op.${o}`),
      ...['count', 'countDistinct', 'sum', 'avg', 'min', 'max'].map(a => `visual.agg.${a}`),
      ...['sum', 'avg', 'count', 'min', 'max', 'first', 'last'].map(a => `agg.${a}`),
      ...['line', 'area', 'bar', 'donut', 'scatter', 'combo'].map(k => `chart.kind.${k}`),
      ...['stat', 'chart', 'table', 'text'].map(k => `block.type.${k}`),
      ...['number', 'currency', 'percent', 'duration', 'bytes'].map(f => `format.${f}`),
      ...['completed', 'partial', 'failed'].map(s => `runs.status.${s}`),
      ...['manual', 'schedule', 'api', 'export'].map(s => `runs.trigger.${s}`),
      ...['daily', 'weekly', 'monthly', 'custom'].map(s => `schedule.preset.${s}`),
      ...['required', 'number', 'integer', 'min', 'max', 'range', 'minLength', 'maxLength'].map(c => `param.problem.${c}`),
      ...['required', 'idFormat', 'keyFormat', 'duplicate', 'options', 'optionValue', 'minMax', 'columns', 'columnEmpty', 'join', 'condition', 'order', 'blockIdFormat', 'blocks', 'width', 'dataset', 'series', 'donutSeries'].map(c => `problem.${c}`),
    ];
    expect(wanted.filter(key => !(key in en))).toEqual([]);
  });
});
