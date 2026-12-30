import { describe, expect, it } from 'vitest';
import { nextSteps, stepTarget, stepsOpen } from './overviewView';
import { relativeTime } from './timeView';

const base = { logoMediaId: null, faviconMediaId: null, description: '', pathPrefix: '', hosts: [], baseUrl: '', activeVersionId: null };

describe('the next steps', () => {
  it('ticks each one from the real state of the site', () => {
    const open = nextSteps(base, 0);
    expect(open.map(s => [s.id, s.done])).toEqual([['home', false], ['logo', false], ['description', false], ['address', false], ['publish', false]]);
    const some = nextSteps({ ...base, logoMediaId: 'm1', faviconMediaId: 'm2', description: ' hi ', pathPrefix: '/blog' }, 3);
    expect(some.map(s => [s.id, s.done])).toEqual([['home', true], ['logo', true], ['description', true], ['address', true], ['publish', false]]);
    expect(nextSteps({ ...base, logoMediaId: 'm1' }, 1).find(s => s.id === 'logo')?.done).toBe(false);
  });

  it('counts a published site as having an address, and leaves out the home step while the page is unknown', () => {
    expect(nextSteps({ ...base, activeVersionId: 'v1' }, null).map(s => s.id)).toEqual(['logo', 'description', 'address', 'publish']);
    expect(nextSteps({ ...base, activeVersionId: 'v1' }, null).find(s => s.id === 'address')?.done).toBe(true);
  });

  it('is hidden when everything is done', () => {
    const done = nextSteps({ logoMediaId: 'a', faviconMediaId: 'b', description: 'd', pathPrefix: '/x', hosts: [], baseUrl: '', activeVersionId: 'v' }, 2);
    expect(stepsOpen(done)).toBe(false);
    expect(stepsOpen(nextSteps(base, 2))).toBe(true);
  });

  it('each step is done where it belongs', () => {
    expect(stepTarget('home')).toBe('editor');
    expect(stepTarget('logo')).toBe('general');
    expect(stepTarget('description')).toBe('general');
    expect(stepTarget('address')).toBe('address');
  });
});

describe('relative time', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  it('says it in the language, and gives up after a year', () => {
    expect(relativeTime('2026-12-30T11:59:50Z', now, 'en')).toBe('now');
    expect(relativeTime('2026-12-30T09:00:00Z', now, 'en')).toBe('3 hours ago');
    expect(relativeTime('2026-12-28T12:00:00Z', now, 'en')).toBe('2 days ago');
    expect(relativeTime('2026-12-29T12:00:00Z', now, 'en')).toBe('yesterday');
    expect(relativeTime('2026-12-29T12:00:00Z', now, 'de')).toBe('gestern');
    expect(relativeTime('2024-01-01T00:00:00Z', now, 'en')).toBeNull();
    expect(relativeTime('not a date', now, 'en')).toBeNull();
  });
});
