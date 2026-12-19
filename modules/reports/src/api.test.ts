import { describe, expect, it } from 'vitest';
import { asPage, exportQuery, fileNameOf, reportListQueryString } from './api';

describe('api helpers', () => {
  it('reads the file name of a Content-Disposition: the RFC 5987 name first', () => {
    expect(fileNameOf(`attachment; filename="a.csv"; filename*=UTF-8''r%C3%A9sum%C3%A9.csv`, 'x')).toBe('résumé.csv');
    expect(fileNameOf('attachment; filename="sales-2026-03-04-1000.csv"', 'x')).toBe('sales-2026-03-04-1000.csv');
    expect(fileNameOf('attachment; filename=plain.pdf', 'x')).toBe('plain.pdf');
    expect(fileNameOf(null, 'fallback.csv')).toBe('fallback.csv');
    expect(fileNameOf('inline', 'fallback.csv')).toBe('fallback.csv');
  });

  it('builds the export query with the parameters as JSON', () => {
    const q = new URLSearchParams(exportQuery('csv', { range: 'last-7-days', ids: [1, 2] }, 'Europe/Chisinau', { dataset: 'daily' }));
    expect(q.get('format')).toBe('csv');
    expect(JSON.parse(q.get('params')!)).toEqual({ range: 'last-7-days', ids: [1, 2] });
    expect(q.get('timeZone')).toBe('Europe/Chisinau');
    expect(q.get('dataset')).toBe('daily');
    expect(q.has('block')).toBe(false);
  });

  it('builds the list query and leaves out what is empty', () => {
    expect(reportListQueryString({})).toBe('');
    expect(reportListQueryString({ q: ' a b ', category: 'Ops', favorite: true, origin: 'code', page: 2, size: 50 })).toBe('?q=a+b&category=Ops&origin=code&favorite=true&page=2&size=50');
    expect(reportListQueryString({ favorite: false })).toBe('');
  });

  it('reads a page, or a plain list from a server that does not page that route', () => {
    expect(asPage({ items: [1, 2], total: 7 })).toEqual({ items: [1, 2], total: 7 });
    expect(asPage([1, 2, 3])).toEqual({ items: [1, 2, 3], total: 3 });
    expect(asPage(null)).toEqual({ items: [], total: 0 });
  });
});
