import { describe, expect, it } from 'vitest';
import { firstLine, shortTime } from './format';

describe('firstLine', () => {
  it('is the first line that has text, trimmed', () => {
    expect(firstLine('\n  \n  SELECT 1\nFROM t')).toBe('SELECT 1');
    expect(firstLine('')).toBe('');
  });
  it('cuts a long line with an ellipsis', () => {
    const cut = firstLine('x'.repeat(200), 20);
    expect(cut).toHaveLength(20);
    expect(cut.endsWith('…')).toBe(true);
    expect(firstLine('short', 20)).toBe('short');
  });
});

describe('shortTime', () => {
  it('milliseconds under a second, seconds under a minute, then minutes', () => {
    expect(shortTime(0)).toBe('0 ms');
    expect(shortTime(450.4)).toBe('450 ms');
    expect(shortTime(1400)).toBe('1.4 s');
    expect(shortTime(12000)).toBe('12 s');
    expect(shortTime(125000)).toBe('2 min 5 s');
    expect(shortTime(-5)).toBe('0 ms');
  });

  it('uses the language\'s units when it is given the page\'s number formatter', () => {
    const fr = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat('fr', options).format(value);
    expect(shortTime(1400, fr)).toBe(new Intl.NumberFormat('fr', { style: 'unit', unit: 'second', unitDisplay: 'short', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(1.4));
    expect(shortTime(450, fr)).toMatch(/^450\s*ms$/);
    expect(shortTime(125000, fr)).toMatch(/^2\s*min\s+5\s*s/);
  });
});
