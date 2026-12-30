import { describe, expect, it } from 'vitest';
import { relativeTime } from './timeView';

const now = Date.parse('2026-12-30T12:00:00Z');

describe('relativeTime', () => {
  it('says "just now" within 45 seconds, else a relative time', () => {
    expect(relativeTime('2026-12-30T11:59:40Z', now, 'en', 'just now')).toBe('just now');
    expect(relativeTime('2026-12-30T11:55:00Z', now, 'en', 'just now')).toBe('5 minutes ago');
    expect(relativeTime('2026-12-30T09:00:00Z', now, 'en')).toBe('3 hours ago');
  });

  it('gives null for a date that is not a date or is over a year away', () => {
    expect(relativeTime('nope', now, 'en')).toBeNull();
    expect(relativeTime('2020-01-01T00:00:00Z', now, 'en')).toBeNull();
  });
});
