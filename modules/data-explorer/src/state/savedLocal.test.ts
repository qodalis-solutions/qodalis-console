// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavedQuery } from '../api';
import { createLocalSaved, deleteLocalSaved, listLocalSaved, loadSaved, saveSaved, updateLocalSaved, type SavedMeta } from './savedLocal';

const meta = (id: string, language = 'sql'): SavedMeta => ({ id, now: '2026-12-26T10:00:00.000Z', ownerId: 'u1', ownerName: 'Ann', language });
const input = (name: string, extra: Record<string, unknown> = {}) => ({ name, query: `select '${name}'`, shared: true, ...extra });

describe('createLocalSaved', () => {
  it('builds a private saved query with the given id and time', () => {
    const { list, saved } = createLocalSaved([], input('Orders', { description: 'd', source: 'db', parameters: { a: 1 } }), meta('id1'));
    expect(saved).toEqual({
      id: 'id1', name: 'Orders', description: 'd', source: 'db', language: 'sql', query: "select 'Orders'", parameters: { a: 1 },
      shared: false, ownerId: 'u1', ownerName: 'Ann', createdAt: '2026-12-26T10:00:00.000Z', updatedAt: '2026-12-26T10:00:00.000Z', version: 1,
    });
    expect(list).toEqual([saved]);
  });
  it('a query for any source has source null and no description is an empty text', () => {
    const { saved } = createLocalSaved([], input('x'), meta('i'));
    expect(saved).toMatchObject({ source: null, description: '' });
    expect('parameters' in saved).toBe(false);
  });
});

describe('updateLocalSaved and deleteLocalSaved', () => {
  const { list } = createLocalSaved([], input('Old', { parameters: { a: 1 } }), meta('i1'));
  it('changes the fields, keeps who and when it was made, and raises the version', () => {
    const out = updateLocalSaved(list, 'i1', input('New', { source: 'db' }), '2027-01-01T00:00:00.000Z');
    expect(out?.saved).toMatchObject({ id: 'i1', name: 'New', source: 'db', version: 2, createdAt: '2026-12-26T10:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z', shared: false, ownerId: 'u1' });
    expect(out?.saved.parameters).toBeUndefined();
    expect(out?.list).toHaveLength(1);
  });
  it('an unknown id gives undefined', () => {
    expect(updateLocalSaved(list, 'zz', input('x'), 'now')).toBeUndefined();
  });
  it('deletes by id', () => {
    expect(deleteLocalSaved(list, 'i1')).toEqual([]);
    expect(deleteLocalSaved(list, 'zz')).toEqual(list);
  });
});

describe('listLocalSaved', () => {
  let list: SavedQuery[] = [];
  beforeEach(() => {
    list = [];
    for (const [id, name, source, language] of [['1', 'beta', 'db', 'sql'], ['2', 'Alpha', null, 'sql'], ['3', 'gamma', 'mongo', 'json'], ['4', 'delta', null, 'json']] as const) {
      list = createLocalSaved(list, { name, source, query: `q ${name}`, shared: false }, meta(id, language)).list;
    }
  });
  it('sorts by name', () => {
    expect(listLocalSaved(list).items.map((s) => s.name)).toEqual(['Alpha', 'beta', 'delta', 'gamma']);
  });
  it('filters by source, including queries for any source of the language', () => {
    expect(listLocalSaved(list, { source: 'db', language: 'sql' }).items.map((s) => s.name)).toEqual(['Alpha', 'beta']);
    expect(listLocalSaved(list, { source: 'mongo', language: 'json' }).items.map((s) => s.name)).toEqual(['delta', 'gamma']);
  });
  it('a saved query of a removed source is not listed for another one', () => {
    expect(listLocalSaved(list, { source: 'other', language: 'sql' }).items.map((s) => s.name)).toEqual(['Alpha']);
  });
  it('searches name, description and text, and pages', () => {
    expect(listLocalSaved(list, { q: 'GAM' }).items.map((s) => s.name)).toEqual(['gamma']);
    const page = listLocalSaved(list, { page: 2, size: 3 });
    expect(page).toMatchObject({ total: 4 });
    expect(page.items.map((s) => s.name)).toEqual(['gamma']);
  });
});

describe('storage', () => {
  beforeEach(() => localStorage.clear());
  it('round-trips per user and server', () => {
    const { list } = createLocalSaved([], input('x'), meta('i'));
    saveSaved('u1', 'http://x', list);
    expect(localStorage.getItem('qodalis-console.data-explorer.saved.http://x.u1')).toBeTruthy();
    expect(loadSaved('u1', 'http://x')).toEqual(list);
    expect(loadSaved('u2', 'http://x')).toEqual([]);
  });
  it('corrupt, non-array and broken entries give what is valid; they are never shared', () => {
    const key = 'qodalis-console.data-explorer.saved..u1';
    const { saved } = createLocalSaved([], input('x'), meta('i'));
    localStorage.setItem(key, '{bad');
    expect(loadSaved('u1', '')).toEqual([]);
    localStorage.setItem(key, '{}');
    expect(loadSaved('u1', '')).toEqual([]);
    localStorage.setItem(key, JSON.stringify([{ ...saved, shared: true }, { id: 'x' }, { ...saved, id: 'bad', version: 'one' }]));
    expect(loadSaved('u1', '')).toEqual([saved]);
  });
  it('blocked storage reads empty and writes quietly', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(loadSaved('u1', '')).toEqual([]);
    expect(() => saveSaved('u1', '', [])).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });
});
