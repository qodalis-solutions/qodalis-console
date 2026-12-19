import { describe, expect, it } from 'vitest';
import { columnLabel, formatReportValue } from './formatReportValue';
import type { ReportColumn } from './types';

const col = (over: Partial<ReportColumn>): ReportColumn => ({ key: 'c', type: 'number', ...over });
const fmt = (value: unknown, over: Partial<ReportColumn>, row?: Record<string, unknown>, locale = 'en') => formatReportValue(value, col(over), locale, row);

describe('formatReportValue', () => {
  it('shows an empty value as a dash', () => {
    expect(fmt(null, {})).toBe('—');
    expect(fmt(undefined, { format: 'currency' })).toBe('—');
  });

  it('formats numbers with the column decimals and the reader language', () => {
    expect(fmt(1234.5678, {})).toBe('1,234.57');
    expect(fmt(1234.5678, { decimals: 1 })).toBe('1,234.6');
    expect(fmt(3, { decimals: 2 })).toBe('3.00');
    expect(fmt(1234.5, { type: 'integer' })).toBe('1,235');
    expect(fmt(1234.5, {}, undefined, 'de')).toBe('1.234,5');
  });

  it('keeps a bigint sent as text exact', () => {
    expect(fmt('9007199254740993', { type: 'integer' })).toBe('9,007,199,254,740,993');
  });

  it('formats currencies from the column or from the row', () => {
    expect(fmt(12.5, { format: 'currency', currency: 'EUR' })).toBe('€12.50');
    expect(fmt(12.5, { format: 'currency', currencyColumn: 'cur' }, { cur: 'USD' })).toBe('$12.50');
    expect(fmt(1500, { format: 'currency', currency: 'MDL', decimals: 0 }, undefined, 'en')).toMatch(/1,500/);
    // No known currency: the number, with the text of the column when it is one
    expect(fmt(12.5, { format: 'currency' })).toBe('12.5');
    expect(fmt(12.5, { format: 'currency', currencyColumn: 'cur' }, { cur: 'euro' })).toBe('12.5 euro');
  });

  it('formats a percentage (25 is 25 %)', () => {
    expect(fmt(25.6, { format: 'percent' })).toBe('25.6%');
    expect(fmt(50, { format: 'percent' })).toBe('50%');
    expect(fmt(12.345, { format: 'percent', decimals: 2 })).toBe('12.35%');
  });

  it('formats dates without moving a calendar day, and date-times', () => {
    expect(fmt('2026-03-05', { type: 'date' })).toBe('Mar 5, 2026');
    expect(fmt('2026-03-05T10:30:00Z', { type: 'datetime' })).toMatch(/Mar 5, 2026/);
    expect(fmt('not a date', { type: 'date' })).toBe('not a date');
  });

  it('formats durations (ms) and bytes', () => {
    expect(fmt(90_000, { type: 'duration' })).toBe('1m 30s');
    expect(fmt(850, { format: 'duration' })).toBe('850ms');
    expect(fmt(1536, { format: 'bytes' })).toBe('1.5 KB');
  });

  it('shows text, badges, links and booleans as they are', () => {
    expect(fmt('pro', { type: 'string', format: 'badge' })).toBe('pro');
    expect(fmt('https://x.example', { type: 'string', format: 'link' })).toBe('https://x.example');
    expect(fmt(true, { type: 'boolean' })).toBe('true');
    expect(fmt('abc', { format: 'number' })).toBe('abc');
  });

  it('labels a column by its label, else its key', () => {
    expect(columnLabel({ key: 'k', label: 'Label' })).toBe('Label');
    expect(columnLabel({ key: 'k' })).toBe('k');
  });
});
