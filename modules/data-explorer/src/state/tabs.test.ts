// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canOpen, emptyTab, findSavedTab, initialTabs, isDirty, loadTabs, MAX_TABS, mergeTabs, nextQueryTitle, readStoredTabs, loadWindowActive, saveWindowActive, saveTabs, tabsReducer, type Tab, type TabsAction, type TabsState,
} from './tabs';

const fresh = { id: 'fresh', title: 'Query 1' };
const q = (id: string, extra: Partial<Tab> = {}): Tab => ({ ...emptyTab(id, `T ${id}`, 'db'), ...extra });
const state = (ids: string[], active = ids[0]): TabsState => ({ tabs: ids.map((id) => q(id)), active });
const ids = (s: TabsState) => s.tabs.map((t) => t.id);
const KEY = 'qodalis-console.data-explorer.tabs.http://x.u1';

describe('open', () => {
  it('adds a query tab and activates it', () => {
    const next = tabsReducer(state(['a']), { type: 'open', id: 'b', title: 'Query 2', source: 'db', text: 'select 1' });
    expect(ids(next)).toEqual(['a', 'b']);
    expect(next.active).toBe('b');
    expect(next.tabs[1]).toMatchObject({ kind: 'query', text: 'select 1', baseline: '', title: 'Query 2' });
  });
  it('keeps a baseline and a saved id given (a saved query opened clean)', () => {
    const next = tabsReducer(state(['a']), { type: 'open', id: 'b', title: 'x', source: 'db', text: 'q', baseline: 'q', savedId: 's1' });
    expect(next.tabs[1]).toMatchObject({ savedId: 's1' });
    expect(isDirty(next.tabs[1])).toBe(false);
  });
  it('is unchanged at 20 tabs, and canOpen says so', () => {
    const full = state(Array.from({ length: MAX_TABS }, (_, i) => `t${i}`));
    expect(canOpen(full)).toBe(false);
    expect(tabsReducer(full, { type: 'open', id: 'n', title: 'x', source: 'db' })).toBe(full);
    expect(tabsReducer(full, { type: 'openObject', id: 'n', title: 'x', source: 'db', object: 'o' })).toBe(full);
    expect(canOpen(state(['a']))).toBe(true);
  });
});

describe('nextQueryTitle', () => {
  it('uses the lowest unused number', () => {
    const make = (n: number) => `Query ${n}`;
    expect(nextQueryTitle([], make)).toBe('Query 1');
    expect(nextQueryTitle([q('a', { title: 'Query 1' }), q('b', { title: 'Query 3' })], make)).toBe('Query 2');
  });
});

describe('openObject', () => {
  const base = state(['a']);
  it('opens an object tab', () => {
    const next = tabsReducer(base, { type: 'openObject', id: 'o1', title: 'users', source: 'db', object: 'public.users' });
    expect(next.tabs[1]).toMatchObject({ kind: 'object', object: 'public.users', text: '' });
    expect(next.active).toBe('o1');
  });
  it('activates the tab of the same source and object instead of adding a second', () => {
    const one = tabsReducer(base, { type: 'openObject', id: 'o1', title: 'users', source: 'db', object: 'users' });
    const back = tabsReducer(one, { type: 'activate', id: 'a' });
    const again = tabsReducer(back, { type: 'openObject', id: 'o2', title: 'users', source: 'db', object: 'users' });
    expect(ids(again)).toEqual(['a', 'o1']);
    expect(again.active).toBe('o1');
  });
  it('the same object name of another source is another tab', () => {
    const one = tabsReducer(base, { type: 'openObject', id: 'o1', title: 'users', source: 'db', object: 'users' });
    const two = tabsReducer(one, { type: 'openObject', id: 'o2', title: 'users', source: 'other', object: 'users' });
    expect(ids(two)).toEqual(['a', 'o1', 'o2']);
  });
  it('an existing object tab is activated even at the limit', () => {
    let s = tabsReducer(state(['a']), { type: 'openObject', id: 'o', title: 'u', source: 'db', object: 'u' });
    s = state([...ids(s), ...Array.from({ length: MAX_TABS - 2 }, (_, i) => `t${i}`)]);
    s = { tabs: [...s.tabs.slice(0, 1), q('o', { kind: 'object', object: 'u' }), ...s.tabs.slice(1)].slice(0, MAX_TABS), active: 'a' };
    expect(canOpen(s)).toBe(false);
    expect(tabsReducer(s, { type: 'openObject', id: 'z', title: 'u', source: 'db', object: 'u' }).active).toBe('o');
  });
});

describe('close', () => {
  it('activates the neighbour to the right, else the left', () => {
    expect(tabsReducer(state(['a', 'b', 'c'], 'b'), { type: 'close', id: 'b', fresh }).active).toBe('c');
    const last = tabsReducer(state(['a', 'b', 'c'], 'c'), { type: 'close', id: 'c', fresh });
    expect(last.active).toBe('b');
    expect(ids(last)).toEqual(['a', 'b']);
    expect(tabsReducer(state(['a', 'b', 'c'], 'a'), { type: 'close', id: 'a', fresh }).active).toBe('b');
  });
  it('keeps the active tab when another one closes', () => {
    const next = tabsReducer(state(['a', 'b', 'c'], 'c'), { type: 'close', id: 'a', fresh });
    expect(ids(next)).toEqual(['b', 'c']);
    expect(next.active).toBe('c');
  });
  it('replaces the last tab with an empty query tab of the same source', () => {
    const next = tabsReducer({ tabs: [q('a', { source: 'mongo', text: 'x', baseline: 'x' })], active: 'a' }, { type: 'close', id: 'a', fresh });
    // (the closed tab's id is remembered for the merge with another window's storage)
    expect(next).toEqual({ tabs: [{ id: 'fresh', title: 'Query 1', kind: 'query', source: 'mongo', text: '', baseline: '' }], active: 'fresh', closed: ['a'] });
  });
  it('ignores an unknown id', () => {
    const s = state(['a', 'b']);
    expect(tabsReducer(s, { type: 'close', id: 'zz', fresh })).toBe(s);
  });
});

describe('edits', () => {
  it('setText makes the tab dirty and markClean clears it', () => {
    let s = tabsReducer(state(['a']), { type: 'setText', id: 'a', text: 'select 1' });
    expect(isDirty(s.tabs[0])).toBe(true);
    s = tabsReducer(s, { type: 'markClean', id: 'a' });
    expect(s.tabs[0].baseline).toBe('select 1');
    expect(isDirty(s.tabs[0])).toBe(false);
  });
  it('an object tab is never dirty', () => {
    expect(isDirty(q('o', { kind: 'object', object: 'u', text: 'x' }))).toBe(false);
  });
  it('rename and activate', () => {
    const s = tabsReducer(state(['a', 'b']), { type: 'rename', id: 'b', title: 'Report' });
    expect(s.tabs[1].title).toBe('Report');
    expect(tabsReducer(s, { type: 'activate', id: 'b' }).active).toBe('b');
    expect(tabsReducer(s, { type: 'activate', id: 'nope' })).toBe(s);
  });
  it('setSource clears the object and the saved id and turns an object tab into a query tab', () => {
    const s: TabsState = { tabs: [q('a', { savedId: 's1', text: 't', baseline: 't' }), q('o', { kind: 'object', object: 'u' })], active: 'a' };
    const a = tabsReducer(s, { type: 'setSource', id: 'a', source: 'other' }).tabs[0];
    expect(a).toEqual({ id: 'a', title: 'T a', kind: 'query', source: 'other', text: 't', baseline: 't' });
    const o = tabsReducer(s, { type: 'setSource', id: 'o', source: 'other' }).tabs[1];
    expect(o).toMatchObject({ kind: 'query', source: 'other' });
    expect(o.object).toBeUndefined();
  });
  it('restore replaces the state', () => {
    const s = state(['z']);
    expect(tabsReducer(state(['a']), { type: 'restore', state: s })).toBe(s);
  });
});

const at = (n: number) => `2026-12-26T10:00:0${n}.000Z`;
const tick = (n: number) => () => at(n);

describe('updatedAt and closed', () => {
  it('every change of a tab stamps it with the clock; the others stay as they were', () => {
    const base = state(['a', 'b']);
    const typed = tabsReducer(base, { type: 'setText', id: 'a', text: 'x' }, tick(1));
    expect(typed.tabs[0].updatedAt).toBe(at(1));
    expect(typed.tabs[1]).toBe(base.tabs[1]);
    expect(tabsReducer(typed, { type: 'rename', id: 'b', title: 'R' }, tick(2)).tabs[1].updatedAt).toBe(at(2));
    expect(tabsReducer(typed, { type: 'setParameters', id: 'a', parameters: [{ name: 'p', type: 'text', value: '1' }] }, tick(3)).tabs[0].updatedAt).toBe(at(3));
    expect(tabsReducer(typed, { type: 'setSource', id: 'a', source: 'x' }, tick(4)).tabs[0].updatedAt).toBe(at(4));
    expect(tabsReducer(typed, { type: 'markClean', id: 'a' }, tick(5)).tabs[0].updatedAt).toBe(at(5));
    expect(tabsReducer(typed, { type: 'open', id: 'n', title: 'N', source: 'db' }, tick(6)).tabs[2].updatedAt).toBe(at(6));
    expect(tabsReducer(typed, { type: 'openObject', id: 'o', title: 'O', source: 'db', object: 'u' }, tick(7)).tabs[2].updatedAt).toBe(at(7));
  });
  it('a change that changes nothing does not stamp, and activating does not either', () => {
    const typed = tabsReducer(state(['a', 'b']), { type: 'setText', id: 'a', text: 'x' }, tick(1));
    expect(tabsReducer(typed, { type: 'setText', id: 'a', text: 'x' }, tick(9))).toBe(typed);
    expect(tabsReducer(typed, { type: 'activate', id: 'b' }, tick(9)).tabs[0].updatedAt).toBe(at(1));
  });
  it('close remembers the last 50 closed ids', () => {
    let s = state(Array.from({ length: MAX_TABS }, (_, i) => `t${i}`));
    for (let n = 0; n < 60; n++) {
      s = tabsReducer(s, { type: 'close', id: s.tabs[0].id, fresh }, tick(1));
      s = tabsReducer(s, { type: 'open', id: `n${n}`, title: 'x', source: 'db' });
    }
    expect(s.closed).toHaveLength(50);
    expect(s.closed?.at(-1)).toBe('n39');
  });
});

describe('mergeTabs', () => {
  const t = (id: string, text: string, n: number) => q(id, { text, updatedAt: at(n) });
  const local = (tabs: Tab[], extra: Partial<TabsState> = {}): TabsState => ({ tabs, active: tabs[0].id, ...extra });
  it('keeps a tab only the other window has, unless this window closed it', () => {
    const merged = mergeTabs(local([t('a', 'x', 1)]), local([t('a', 'x', 1), t('b', 'y', 1)]));
    expect(ids(merged)).toEqual(['a', 'b']);
    expect(ids(mergeTabs(local([t('a', 'x', 1)], { closed: ['b'] }), local([t('a', 'x', 1), t('b', 'y', 1)])))).toEqual(['a']);
  });
  it('a tab in both takes the newer copy, this window\'s on a tie, and never replaces one being edited', () => {
    expect(mergeTabs(local([t('a', 'old', 1)]), local([t('a', 'new', 2)])).tabs[0].text).toBe('new');
    expect(mergeTabs(local([t('a', 'mine', 2)]), local([t('a', 'theirs', 1)])).tabs[0].text).toBe('mine');
    expect(mergeTabs(local([t('a', 'mine', 2)]), local([t('a', 'theirs', 2)])).tabs[0].text).toBe('mine');
    expect(mergeTabs(local([t('a', 'mine', 1)]), local([t('a', 'theirs', 2)]), id => id === 'a').tabs[0].text).toBe('mine');
  });
  it('drops a tab the other window closed, except the active one and one being edited', () => {
    const other = local([t('a', 'x', 1)], { closed: ['b', 'c'] });
    const mine = local([t('a', 'x', 1), t('b', 'y', 1), t('c', 'z', 1)]);
    expect(ids(mergeTabs(mine, other))).toEqual(['a']);
    expect(ids(mergeTabs({ ...mine, active: 'b' }, other))).toEqual(['a', 'b']);
    expect(ids(mergeTabs(mine, other, id => id === 'c'))).toEqual(['a', 'c']);
  });
  it('is the same object when nothing changes, and never exceeds 20 tabs', () => {
    const mine = local([t('a', 'x', 1)]);
    expect(mergeTabs(mine, local([t('a', 'x', 1)]))).toBe(mine);
    const many = Array.from({ length: 30 }, (_, i) => t(`n${i}`, '', 1));
    expect(mergeTabs(mine, local(many.slice(0, 20))).tabs).toHaveLength(MAX_TABS);
  });
  it('merge is a reducer action', () => {
    expect(ids(tabsReducer(local([t('a', 'x', 1)]), { type: 'merge', stored: local([t('a', 'x', 1), t('b', 'y', 1)]), editing: () => false }))).toEqual(['a', 'b']);
  });
});

describe('loadTabs and saveTabs', () => {
  beforeEach(() => localStorage.clear());
  const empty = { tabs: [{ id: 'fresh', title: 'Query 1', kind: 'query', source: 'def', text: '', baseline: '' }], active: 'fresh' };
  const load = () => loadTabs('u1', 'http://x', 'def', fresh);

  it('gives one empty tab with nothing stored', () => {
    expect(load()).toEqual(empty);
  });
  it('round-trips the tabs and the active one', () => {
    const s: TabsState = { tabs: [q('a', { text: 't', baseline: 'b', savedId: 's' }), q('o', { kind: 'object', object: 'u' })], active: 'o' };
    saveTabs('u1', 'http://x', s);
    expect(load()).toEqual(s);
    expect(localStorage.getItem(KEY)).toBeTruthy();
  });
  it('separates users and servers', () => {
    saveTabs('u1', 'http://x', state(['a']));
    expect(loadTabs('u2', 'http://x', 'def', fresh)).toEqual(empty);
    expect(loadTabs('u1', '', 'def', fresh)).toEqual(empty);
  });
  it('corrupt JSON gives one empty tab', () => {
    localStorage.setItem(KEY, '{not json');
    expect(load()).toEqual(empty);
  });
  it('a non-array gives one empty tab', () => {
    for (const bad of ['{"tabs":{"a":1},"active":"a"}', '{"tabs":"x"}', '"text"', '42', 'null', '[1,2]']) {
      localStorage.setItem(KEY, bad);
      expect(load()).toEqual(empty);
    }
  });
  it('a tab missing fields gives one empty tab', () => {
    for (const bad of [
      { id: 'a', title: 't', kind: 'query', source: 'db', text: 'x' },
      { id: 'a', title: 't', kind: 'query', text: 'x', baseline: '' },
      { id: 'a', title: 't', kind: 'grid', source: 'db', text: '', baseline: '' },
      { id: 'a', title: 't', kind: 'object', source: 'db', text: '', baseline: '' },
      { id: 'a', title: 't', kind: 'query', source: 'db', text: 5, baseline: '' },
      { title: 't', kind: 'query', source: 'db', text: '', baseline: '' },
      null,
    ]) {
      localStorage.setItem(KEY, JSON.stringify({ tabs: [bad], active: 'a' }));
      expect(load()).toEqual(empty);
    }
  });
  it('keeps the valid tabs next to a broken one, drops duplicates, and falls back to the first for an unknown active', () => {
    const good = q('a', { text: 'x' });
    localStorage.setItem(KEY, JSON.stringify({ tabs: [{ id: 'x' }, good, good], active: 'gone' }));
    expect(load()).toEqual({ tabs: [good], active: 'a' });
  });
  it('keeps at most 20 tabs', () => {
    localStorage.setItem(KEY, JSON.stringify({ tabs: Array.from({ length: 30 }, (_, i) => q(`t${i}`)), active: 't25' }));
    const loaded = load();
    expect(loaded.tabs).toHaveLength(MAX_TABS);
    expect(loaded.active).toBe('t0');
  });
  it('storage that throws gives one empty tab, and saving does not throw', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(load()).toEqual(empty);
    expect(() => saveTabs('u1', 'http://x', state(['a']))).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });
  it('merges with what is stored: another window\'s tab and newer text survive this window\'s save', () => {
    const mine = (text: string, n: number): TabsState => ({ tabs: [q('a', { text, updatedAt: at(n) })], active: 'a' });
    saveTabs('u1', 'http://x', { tabs: [q('a', { text: 'theirs', updatedAt: at(2) }), q('b', { text: 'new tab', updatedAt: at(2) })], active: 'b' });
    expect(saveTabs('u1', 'http://x', mine('stale', 1))).toBe(true);
    const stored = readStoredTabs('u1', 'http://x');
    expect(stored?.tabs.map((t) => [t.id, t.text])).toEqual([['a', 'theirs'], ['b', 'new tab']]);
    // A tab this window closed is not brought back by the merge, and the closed list is stored
    saveTabs('u1', 'http://x', { tabs: [q('a', { text: 'theirs', updatedAt: at(2) })], active: 'a', closed: ['b'] });
    expect(readStoredTabs('u1', 'http://x')).toMatchObject({ tabs: [{ id: 'a' }], closed: ['b'] });
  });
  it('the active tab of a window is kept in its session storage, and only if the tab exists', () => {
    saveWindowActive('u1', 'http://x', 'b');
    expect(loadWindowActive('u1', 'http://x', [q('a'), q('b')])).toBe('b');
    expect(loadWindowActive('u1', 'http://x', [q('a')])).toBeUndefined();
    expect(loadWindowActive('u2', 'http://x', [q('b')])).toBeUndefined();
  });
  it('never stores results (only the tab fields)', () => {
    saveTabs('u1', 'http://x', { tabs: [{ ...q('a'), result: { rows: [[1]] } } as Tab], active: 'a' });
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY) ?? '{}').tabs[0]).sort()).toEqual(['baseline', 'id', 'kind', 'source', 'text', 'title']);
  });
});

describe('parameters and object details of a tab', () => {
  beforeEach(() => localStorage.clear());
  const rows = [{ name: 'a', type: 'integer' as const, value: '1' }, { name: 'ids', type: 'list' as const, value: '', items: ['1', '2'], itemType: 'integer' as const }];

  it('setParameters sets the rows of one tab; changing the source keeps them', () => {
    const next = tabsReducer(state(['a', 'b']), { type: 'setParameters', id: 'b', parameters: rows });
    expect(next.tabs[1].parameters).toEqual(rows);
    expect(next.tabs[0].parameters).toBeUndefined();
    expect(tabsReducer(next, { type: 'setSource', id: 'b', source: 'other' }).tabs[1].parameters).toEqual(rows);
  });

  it('saves and loads them with the tab', () => {
    saveTabs('u1', 'http://x', { tabs: [q('a', { parameters: rows })], active: 'a' });
    expect(loadTabs('u1', 'http://x', 'db', fresh).tabs[0].parameters).toEqual(rows);
  });

  it('loads a tab stored without them, and drops rows that are broken', () => {
    localStorage.setItem(KEY, JSON.stringify({ tabs: [q('a'), { ...q('b'), parameters: [rows[0], { name: 1 }, { name: 'x', type: 'bogus', value: '' }, 'nope'] }, { ...q('c'), parameters: 'broken' }], active: 'a' }));
    const loaded = loadTabs('u1', 'http://x', 'db', fresh);
    expect(loaded.tabs.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(loaded.tabs[0].parameters).toBeUndefined();
    expect(loaded.tabs[1].parameters).toEqual([rows[0]]);
    expect(loaded.tabs[2].parameters).toBeUndefined();
  });

  it('drops rows nobody gave a value or a type when it loads (remembered half-typed names)', () => {
    localStorage.setItem(KEY, JSON.stringify({ tabs: [{ ...q('a'), parameters: [{ name: 't', type: 'auto', value: '' }, { name: 'to', type: 'auto', value: '' }, rows[0], { name: 'd', type: 'date', value: '' }] }, { ...q('b'), parameters: [{ name: 'x', type: 'auto', value: '' }] }], active: 'a' }));
    const loaded = loadTabs('u1', 'http://x', 'db', fresh);
    expect(loaded.tabs[0].parameters?.map((p) => p.name)).toEqual(['a', 'd']);
    expect(loaded.tabs[1].parameters).toBeUndefined();
  });

  it('openObject keeps the type and subtype, which survive a reload', () => {
    const next = tabsReducer(state(['a']), { type: 'openObject', id: 'o', title: 'k', source: 'db', object: 'k:1', objectType: 'string', objectSubtype: 'hash' });
    expect(next.tabs[1]).toMatchObject({ kind: 'object', object: 'k:1', objectType: 'string', objectSubtype: 'hash' });
    saveTabs('u1', 'http://x', next);
    expect(loadTabs('u1', 'http://x', 'db', fresh).tabs[1]).toMatchObject({ objectType: 'string', objectSubtype: 'hash' });
  });

  it('loads an object tab stored without a type', () => {
    localStorage.setItem(KEY, JSON.stringify({ tabs: [{ ...q('o'), kind: 'object', object: 'users' }], active: 'o' }));
    const tab = loadTabs('u1', 'http://x', 'db', fresh).tabs[0];
    expect(tab).toMatchObject({ kind: 'object', object: 'users' });
    expect(tab.objectType).toBeUndefined();
  });

  it('opens a tab from a saved query: its text is the baseline (clean), with the saved id and the parameters', () => {
    const rows = [{ name: 'id', type: 'integer' as const, value: '7' }];
    const next = tabsReducer(state(['a']), { type: 'open', id: 's', title: 'Orders', source: 'db', text: 'SELECT 1', baseline: 'SELECT 1', savedId: 'x', parameters: rows });
    expect(next.tabs[1]).toMatchObject({ savedId: 'x', parameters: rows, text: 'SELECT 1', baseline: 'SELECT 1' });
    expect(isDirty(next.tabs[1])).toBe(false);
    expect(findSavedTab(next, 'x')?.id).toBe('s');
    expect(findSavedTab(next, 'nope')).toBeUndefined();
    // Saved ids and parameters survive a reload
    saveTabs('u1', 'http://x', next);
    expect(loadTabs('u1', 'http://x', 'db', fresh).tabs[1]).toMatchObject({ savedId: 'x', parameters: rows });
  });

  it('saved: the tab takes the saved query\'s id and name, and the text saved becomes its baseline (a later edit stays dirty)', () => {
    const typed = tabsReducer(state(['a']), { type: 'setText', id: 'a', text: 'SELECT 1' });
    const next = tabsReducer(typed, { type: 'saved', id: 'a', savedId: 's1', title: 'Mine', text: 'SELECT 1' });
    expect(next.tabs[0]).toMatchObject({ savedId: 's1', title: 'Mine', baseline: 'SELECT 1' });
    expect(isDirty(next.tabs[0])).toBe(false);
    const edited = tabsReducer(next, { type: 'setText', id: 'a', text: 'SELECT 2' });
    expect(isDirty(edited.tabs[0])).toBe(true);
    // Text typed while the save was on its way: the baseline is what was saved
    const late = tabsReducer(edited, { type: 'saved', id: 'a', savedId: 's1', title: 'Mine', text: 'SELECT 1' });
    expect(isDirty(late.tabs[0])).toBe(true);
    expect(tabsReducer(typed, { type: 'saved', id: 'gone', savedId: 's', title: 't', text: '' })).toBe(typed);
  });

  it('unlink: the tabs of a deleted saved query stop saving back to it', () => {
    const base = tabsReducer(tabsReducer(state(['a']), { type: 'open', id: 'b', title: 'B', source: 'db', savedId: 'x' }), { type: 'open', id: 'c', title: 'C', source: 'db', savedId: 'y' });
    const next = tabsReducer(base, { type: 'unlink', savedId: 'x' });
    expect(next.tabs.map((t) => t.savedId)).toEqual([undefined, undefined, 'y']);
    expect('savedId' in next.tabs[1]).toBe(false);
    expect(tabsReducer(next, { type: 'unlink', savedId: 'x' })).toBe(next);
  });
});

describe('diagram and access tabs', () => {
  beforeEach(() => localStorage.clear());
  const base = initialTabs({ id: 'q1', title: 'Query 1' }, 'pg');
  const open = (state: TabsState, action: TabsAction) => tabsReducer(state, action);

  it('opens one diagram tab per source and namespace, and shows the open one again', () => {
    let state = open(base, { type: 'openDiagram', id: 'd1', title: 'Diagram', source: 'pg' });
    expect(state.tabs.map(t => [t.id, t.kind, t.namespace])).toEqual([['q1', 'query', undefined], ['d1', 'diagram', undefined]]);
    expect(state.active).toBe('d1');
    state = open(state, { type: 'activate', id: 'q1' });
    state = open(state, { type: 'openDiagram', id: 'd2', title: 'Diagram', source: 'pg' });
    expect(state.tabs).toHaveLength(2);
    expect(state.active).toBe('d1');
    state = open(state, { type: 'openDiagram', id: 'd3', title: 'Diagram', source: 'pg', namespace: 'sales' });
    expect(state.tabs.map(t => t.id)).toEqual(['q1', 'd1', 'd3']);
    expect(state.tabs[2].namespace).toBe('sales');
    state = open(state, { type: 'openDiagram', id: 'd4', title: 'Diagram', source: 'mysql' });
    expect(state.tabs).toHaveLength(4);
  });

  it('a second "show in diagram" focuses again', () => {
    let state = open(base, { type: 'openDiagram', id: 'd1', title: 'D', source: 'pg', focus: 'orders' });
    expect(state.tabs[1]).toMatchObject({ focus: 'orders', focusN: 1 });
    state = open(state, { type: 'openDiagram', id: 'dx', title: 'D', source: 'pg', focus: 'orders' });
    expect(state.tabs).toHaveLength(2);
    expect(state.tabs[1]).toMatchObject({ focus: 'orders', focusN: 2 });
  });

  it('opens one access tab per source', () => {
    let state = open(base, { type: 'openAccess', id: 'a1', title: 'Access', source: 'pg' });
    expect(state.tabs[1]).toMatchObject({ id: 'a1', kind: 'access', source: 'pg' });
    state = open(state, { type: 'openAccess', id: 'a2', title: 'Access', source: 'pg' });
    expect(state.tabs).toHaveLength(2);
    state = open(state, { type: 'openAccess', id: 'a3', title: 'Access', source: 'mysql' });
    expect(state.tabs).toHaveLength(3);
  });

  it('stops at the tab limit', () => {
    let state = base;
    for (let i = 0; i < MAX_TABS; i++) state = open(state, { type: 'openAccess', id: `a${i}`, title: 'A', source: `s${i}` });
    expect(state.tabs).toHaveLength(MAX_TABS);
    expect(open(state, { type: 'openDiagram', id: 'x', title: 'D', source: 'pg' })).toBe(state);
  });

  it('changes the schema filter, or shows the tab that has it already', () => {
    let state = open(base, { type: 'openDiagram', id: 'd1', title: 'D', source: 'pg' });
    state = open(state, { type: 'openDiagram', id: 'd2', title: 'D', source: 'pg', namespace: 'sales' });
    state = open(state, { type: 'diagramNamespace', id: 'd1', namespace: 'sales' });
    expect(state.active).toBe('d2');
    expect(state.tabs.find(t => t.id === 'd1')?.namespace).toBeUndefined();
    state = open(state, { type: 'diagramNamespace', id: 'd1', namespace: 'hr' });
    expect(state.tabs.find(t => t.id === 'd1')?.namespace).toBe('hr');
    state = open(state, { type: 'diagramNamespace', id: 'd1', namespace: undefined });
    expect(state.tabs.find(t => t.id === 'd1')?.namespace).toBeUndefined();
  });

  it('closing and the dirty check treat them like object tabs', () => {
    const state = open(base, { type: 'openAccess', id: 'a1', title: 'A', source: 'pg' });
    expect(isDirty(state.tabs[1])).toBe(false);
    expect(open(state, { type: 'close', id: 'a1', fresh }).tabs.map(t => t.id)).toEqual(['q1']);
  });

  it('are kept and restored, with the diagram schema, and a broken kind is dropped', () => {
    let state = open(base, { type: 'openDiagram', id: 'd1', title: 'Diagram: pg', source: 'pg', namespace: 'sales', focus: 'orders' });
    state = open(state, { type: 'openAccess', id: 'a1', title: 'Access: pg', source: 'pg' });
    expect(saveTabs('u', 'srv', state)).toBe(true);
    const back = loadTabs('u', 'srv', 'pg', fresh);
    expect(back.tabs.map(t => [t.id, t.kind, t.namespace, t.focus])).toEqual([['q1', 'query', undefined, undefined], ['d1', 'diagram', 'sales', undefined], ['a1', 'access', undefined, undefined]]);
    localStorage.setItem('qodalis-console.data-explorer.tabs.srv.u', JSON.stringify({ tabs: [{ id: 'z', title: 't', kind: 'chart', source: 'pg', text: '', baseline: '' }, { id: 'ok', title: 't', kind: 'access', source: 'pg', text: '', baseline: '' }], active: 'ok' }));
    expect(loadTabs('u', 'srv', 'pg', fresh).tabs.map(t => t.id)).toEqual(['ok']);
  });
});
