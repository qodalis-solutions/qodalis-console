// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addHistory, clampEntry, clearAllHistory, fitHistory, HISTORY_BYTES, HISTORY_LIMIT, HISTORY_TEXT_LIMIT, HISTORY_TRUNCATED_MARK, loadHistory, onHistoryChange, onHistoryStorageFull, saveHistory,
  searchHistory, type HistoryEntry,
} from './history';

const entry = (id: string, text: string, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id, source: 'db', text, at: '2026-12-26T10:00:00.000Z', durationMs: 12, rows: 3, outcome: 'ok', ...extra,
});

describe('addHistory', () => {
  it('puts the entry first', () => {
    expect(addHistory([entry('1', 'a')], entry('2', 'b')).map((e) => e.id)).toEqual(['2', '1']);
  });
  it('drops an immediately preceding entry with the same text, not an older one', () => {
    expect(addHistory([entry('1', 'a'), entry('0', 'b')], entry('2', 'a')).map((e) => e.id)).toEqual(['2', '0']);
    expect(addHistory([entry('1', 'b'), entry('0', 'a')], entry('2', 'a')).map((e) => e.id)).toEqual(['2', '1', '0']);
  });
  it('keeps 200', () => {
    const list = Array.from({ length: HISTORY_LIMIT }, (_, i) => entry(`e${i}`, `q${i}`));
    const next = addHistory(list, entry('new', 'fresh'));
    expect(next).toHaveLength(HISTORY_LIMIT);
    expect(next[0].id).toBe('new');
    expect(next[HISTORY_LIMIT - 1].id).toBe(`e${HISTORY_LIMIT - 2}`);
  });
  it('does not change the list it was given', () => {
    const list = [entry('1', 'a')];
    addHistory(list, entry('2', 'a'));
    expect(list.map((e) => e.id)).toEqual(['1']);
  });
});

describe('searchHistory', () => {
  const list = [entry('1', 'SELECT * FROM Users'), entry('2', 'delete from logs')];
  it('matches a substring of the text, ignoring case', () => {
    expect(searchHistory(list, 'users').map((e) => e.id)).toEqual(['1']);
    expect(searchHistory(list, 'FROM').map((e) => e.id)).toEqual(['1', '2']);
    expect(searchHistory(list, 'nothing')).toEqual([]);
  });
  it('an empty search gives everything', () => {
    expect(searchHistory(list, '  ')).toHaveLength(2);
  });
});

describe('storage', () => {
  beforeEach(() => localStorage.clear());
  it('round-trips per user, server and source', () => {
    const list = [entry('1', 'a', { outcome: 'refused' })];
    saveHistory('u1', 'http://x', 'db', list);
    expect(localStorage.getItem('qodalis-console.data-explorer.history.http://x.u1.db')).toBeTruthy();
    expect(loadHistory('u1', 'http://x', 'db')).toEqual(list);
    expect(loadHistory('u1', 'http://x', 'other')).toEqual([]);
    expect(loadHistory('u2', 'http://x', 'db')).toEqual([]);
  });
  it('an empty list clears it', () => {
    saveHistory('u1', '', 'db', [entry('1', 'a')]);
    saveHistory('u1', '', 'db', []);
    expect(loadHistory('u1', '', 'db')).toEqual([]);
  });
  it('corrupt storage, a non-array and broken entries give what is valid', () => {
    const key = 'qodalis-console.data-explorer.history..u1.db';
    localStorage.setItem(key, '{oops');
    expect(loadHistory('u1', '', 'db')).toEqual([]);
    localStorage.setItem(key, '{"a":1}');
    expect(loadHistory('u1', '', 'db')).toEqual([]);
    localStorage.setItem(key, JSON.stringify([entry('1', 'a'), { id: 'x' }, entry('2', 'b', { outcome: 'weird' as never }), null]));
    expect(loadHistory('u1', '', 'db').map((e) => e.id)).toEqual(['1']);
  });
  it('blocked storage reads empty and writes quietly', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(loadHistory('u1', '', 'db')).toEqual([]);
    expect(() => saveHistory('u1', '', 'db', [entry('1', 'a')])).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });
});

describe('onHistoryChange', () => {
  beforeEach(() => localStorage.clear());
  it('tells the lists after every save, until it is unsubscribed', () => {
    const listener = vi.fn();
    const off = onHistoryChange(listener);
    saveHistory('u1', '', 'db', [entry('1', 'a')]);
    saveHistory('u1', '', 'db', []);
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    saveHistory('u1', '', 'db', [entry('2', 'b')]);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('history is bounded in bytes as well as in entries (I7)', () => {
  beforeEach(() => localStorage.clear());
  const big = (n: number) => 'x'.repeat(n);

  it('cuts the text of one entry at 20,000 characters, with a marker, and flags it so it is never run again', () => {
    const cut = clampEntry(entry('1', big(HISTORY_TEXT_LIMIT + 5000)));
    expect(cut.text).toHaveLength(HISTORY_TEXT_LIMIT + HISTORY_TRUNCATED_MARK.length);
    expect(cut.text.endsWith(HISTORY_TRUNCATED_MARK)).toBe(true);
    expect(cut.truncated).toBe(true);
    expect(clampEntry(entry('2', big(HISTORY_TEXT_LIMIT))).truncated).toBeUndefined();
    expect(addHistory([], entry('3', big(100_000)))[0].text.length).toBeLessThan(HISTORY_TEXT_LIMIT + 100);
    // the flag survives the storage
    saveHistory('u', '', 'db', addHistory([], entry('3', big(100_000))));
    expect(loadHistory('u', '', 'db')[0].truncated).toBe(true);
  });

  it('keeps the whole history under about 1 MB, dropping the oldest', () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < 100; i++) list = addHistory(list, entry(`e${i}`, `${i} ${big(HISTORY_TEXT_LIMIT)}`));
    expect(saveHistory('u', '', 'db', list)).toBe(true);
    const stored = localStorage.getItem('qodalis-console.data-explorer.history..u.db')!;
    expect(stored.length).toBeLessThanOrEqual(HISTORY_BYTES);
    const kept = loadHistory('u', '', 'db');
    expect(kept.length).toBeGreaterThan(30);
    expect(kept.length).toBeLessThan(100);
    expect(kept[0].id).toBe('e99');
    expect(fitHistory(list, 1).map((e) => e.id)).toEqual(['e99']);
  });

  it('counts the other sources of the same user and server in that megabyte', () => {
    const other = Array.from({ length: 40 }, (_, i) => entry(`o${i}`, `${i} ${big(HISTORY_TEXT_LIMIT)}`, { source: 'other' }));
    saveHistory('u', '', 'other', other);
    const taken = localStorage.getItem('qodalis-console.data-explorer.history..u.other')!.length;
    expect(taken).toBeLessThanOrEqual(HISTORY_BYTES);
    const own = Array.from({ length: 40 }, (_, i) => entry(`d${i}`, `${i} ${big(HISTORY_TEXT_LIMIT)}`));
    saveHistory('u', '', 'db', own);
    const total = taken + localStorage.getItem('qodalis-console.data-explorer.history..u.db')!.length;
    expect(total).toBeLessThanOrEqual(HISTORY_BYTES + 100_000);
    expect(loadHistory('u', '', 'db')[0].id).toBe('d0');
  });

  it('when the browser refuses the write it tries again with fewer entries, and tells the listeners only when nothing fits', () => {
    const full = vi.fn();
    const off = onHistoryStorageFull(full);
    const list = Array.from({ length: 20 }, (_, i) => entry(`e${i}`, `${i} ${big(2000)}`));
    // room for about 5 entries
    const original = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (v.length > 12_000) throw new Error('quota');
      original.call(this, k, v);
    });
    expect(saveHistory('u', '', 'db', list)).toBe(true);
    expect(full).not.toHaveBeenCalled();
    expect(loadHistory('u', '', 'db').length).toBeLessThan(20);
    expect(loadHistory('u', '', 'db')[0].id).toBe('e0');
    set.mockImplementation(() => { throw new Error('quota'); });
    expect(saveHistory('u', '', 'db', list)).toBe(false);
    expect(full).toHaveBeenCalledTimes(1);
    set.mockRestore();
    off();
  });

  it('clears the history of every source of the user and server, and no one else\'s', () => {
    saveHistory('u', '', 'a', [entry('1', 'a')]);
    saveHistory('u', '', 'b', [entry('2', 'b')]);
    saveHistory('v', '', 'a', [entry('3', 'c')]);
    expect(clearAllHistory('u', '')).toBe(2);
    expect(loadHistory('u', '', 'a')).toEqual([]);
    expect(loadHistory('u', '', 'b')).toEqual([]);
    expect(loadHistory('v', '', 'a')).toHaveLength(1);
  });
});
