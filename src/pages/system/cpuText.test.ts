import { describe, expect, it } from 'vitest';
import { cpuText } from './cpuText';

const t = (key: string, params?: Record<string, string | number>) => `${key}|${Object.values(params ?? {}).join('|')}`;
const fmt = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat('en', options).format(value);

describe('cpuText', () => {
  it('shows the share of the machine when the cores are known', () => {
    expect(cpuText(116, 8, t as never, fmt)).toBe('system.cpuOfCores|14.5|8');
    expect(cpuText(14, 1, t as never, fmt)).toBe('system.cpuOfOne|14');
  });
  it('says "of one core" when they are not', () => {
    expect(cpuText(116, undefined, t as never, fmt)).toBe('system.cpuOfOne|116');
    expect(cpuText(116, null, t as never, fmt)).toBe('system.cpuOfOne|116');
    expect(cpuText(116, 0, t as never, fmt)).toBe('system.cpuOfOne|116');
  });
});
