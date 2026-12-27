// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { renderCell } from './cells';

const format = { nullText: 'NULL', formatNumber: (v: number, o?: Intl.NumberFormatOptions) => new Intl.NumberFormat('en', o).format(v) };
const column = { key: '0', label: 'c' };
const html = (value: unknown) => render(<div>{renderCell(value, column, format)}</div>).container.innerHTML;

describe('renderCell', () => {
  it('null and undefined are a dimmed NULL', () => {
    expect(html(null)).toContain('NULL');
    expect(html(undefined)).toContain('text-subtle');
  });

  it('numbers are right-aligned and keep their digits', () => {
    expect(html(1.5)).toContain('text-right');
    expect(html(1.5)).toContain('>1.5<');
    expect(html(0)).toContain('>0<');
  });

  it('binary is its size in bytes', () => {
    expect(html({ $binary: 'AAAA', size: 4300 })).toContain('4.2 KB');
    expect(html({ $binary: 'AA', size: 0 })).toContain('0 B');
  });

  it('objects and arrays are compact JSON', () => {
    const text = (value: unknown) => render(<div>{renderCell(value, column, format)}</div>).container.textContent;
    expect(text({ a: [1, { b: 2 }] })).toBe('{"a":[1,{"b":2}]}');
    expect(text([1, 2])).toBe('[1,2]');
  });

  it('long text is cut and keeps its value in the title', () => {
    const long = 'y'.repeat(500);
    const out = render(<div>{renderCell(long, column, format)}</div>).container.querySelector('span')!;
    expect(out.textContent).toBe(`${'y'.repeat(200)}…`);
    expect(out.getAttribute('title')).toBe(long);
  });

  it('short text and booleans are plain', () => {
    expect(html('hello')).toContain('>hello<');
    expect(html(false)).toContain('false');
  });
});

describe('renderCell by type', () => {
  const typed = (type: string) => ({ key: '0', label: 'c', type });
  const dates = { ...format, formatDate: (v: string, o?: Intl.DateTimeFormatOptions) => `D(${v}${o ? ',date' : ''})` };
  const render_ = (value: unknown, column = column_, f = dates) => render(<div>{renderCell(value, column, f)}</div>).container;
  const column_ = { key: '0', label: 'c' };

  it('right-aligns a bigint or decimal written as text in a numeric column, as written', () => {
    const out = render_('9007199254740993', typed('int8'));
    expect(out.querySelector('span')?.className).toContain('text-right');
    expect(out.textContent).toBe('9007199254740993');
    expect(render_('12.50', typed('numeric(10,2)')).textContent).toBe('12.50');
    // text that looks like a number in a text column stays left
    expect(render_('123', typed('text')).querySelector('span')?.className ?? '').not.toContain('text-right');
  });

  it('shows dates of a date column with the raw value in the title, a date alone without a time zone shift', () => {
    const stamp = render_('2026-03-05T14:30:00Z', typed('timestamptz')).querySelector('span')!;
    expect(stamp.textContent).toBe('D(2026-03-05T14:30:00Z)');
    expect(stamp.getAttribute('title')).toBe('2026-03-05T14:30:00Z');
    expect(render_('2026-03-05', typed('date')).textContent).toBe('D(2026-03-05,date)');
    expect(render_('not a date', typed('date')).textContent).toBe('not a date');
    expect(render_('2026-03-05T14:30:00Z', typed('text')).textContent).toBe('2026-03-05T14:30:00Z');
  });

  it('dims a masked value with its reason', () => {
    const span = render_('***', column_, { ...dates, maskedTitle: 'Masked' }).querySelector('span')!;
    expect(span.className).toContain('text-subtle');
    expect(span.getAttribute('title')).toBe('Masked');
  });

  it('shows bytes as their size with a binary badge', () => {
    const out = render_({ $binary: 'AAAA', size: 4300 }, column_, { ...dates, binaryBadge: 'bin' });
    expect(out.textContent).toBe('4.2 KBbin');
  });
});
