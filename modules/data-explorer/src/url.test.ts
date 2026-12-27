import { describe, expect, it } from 'vitest';
import { emptyTab, MAX_TABS, type Tab, type TabsState } from './state/tabs';
import { applyIntent, intentOf, urlFor } from './url';

const q = (id: string, source: string, extra: Partial<Tab> = {}): Tab => ({ ...emptyTab(id, `T ${id}`, source), ...extra });
const state = (tabs: Tab[], active = tabs[0].id): TabsState => ({ tabs, active });
const env = { sources: ['A', 'B'], id: 'new', title: (n: number) => `Query ${n}` };
const params = (query: string) => new URLSearchParams(query);

describe('intentOf', () => {
  it('reads tab, source, object and query, and leaves out what is empty', () => {
    expect(intentOf(params('tab=t1&source=A&object=users&query=select+1'))).toEqual({ tab: 't1', source: 'A', object: 'users', query: 'select 1' });
    expect(intentOf(params('source=&objectspage=2'))).toEqual({});
  });
});

describe('applyIntent', () => {
  const stored = state([q('b1', 'B'), q('a1', 'A')], 'b1');
  it('a link to a tab shows it', () => {
    expect(applyIntent(stored, { tab: 'a1' }, env).state.active).toBe('a1');
  });
  it('a link to a source shows its first tab, or opens one', () => {
    expect(applyIntent(stored, { source: 'A' }, env).state.active).toBe('a1');
    const onlyB = state([q('b1', 'B')]);
    const opened = applyIntent(onlyB, { source: 'A' }, env).state;
    expect(opened.tabs.map(t => [t.id, t.source])).toEqual([['b1', 'B'], ['new', 'A']]);
    expect(opened.active).toBe('new');
  });
  it('a link to a text opens it in a new tab of the source, not run', () => {
    const next = applyIntent(stored, { source: 'A', query: 'select 1' }, env).state;
    expect(next.tabs.at(-1)).toMatchObject({ id: 'new', source: 'A', text: 'select 1', baseline: '' });
    expect(next.active).toBe('new');
  });
  it('a link to an object leaves the tabs alone and hands the object back (the active tab stays on its own source)', () => {
    const applied = applyIntent(stored, { source: 'A', object: 'x' }, env);
    expect(applied.state).toBe(stored);
    expect(applied.object).toEqual({ source: 'A', name: 'x' });
    expect(applied.notices).toEqual([]);
  });
  it('a source the server does not have gives one notice and drops the source, its text and its object', () => {
    const applied = applyIntent(stored, { source: 'gone', query: 'select 1', object: 'x' }, env);
    expect(applied.notices).toEqual([{ kind: 'source', name: 'gone' }]);
    expect(applied.state).toBe(stored);
    expect(applied.object).toBeUndefined();
  });
  it('a tab id that is gone is ignored, and the source decides', () => {
    expect(applyIntent(stored, { tab: 'zzz', source: 'A' }, env)).toMatchObject({ state: { active: 'a1' }, notices: [] });
    expect(applyIntent(stored, { tab: 'zzz' }, env)).toMatchObject({ state: stored, notices: [] });
  });
  it('opens nothing at the limit of tabs', () => {
    const full = state(Array.from({ length: MAX_TABS }, (_, i) => q(`b${i}`, 'B')));
    expect(applyIntent(full, { source: 'A', query: 'x' }, env).state).toBe(full);
    expect(applyIntent(full, { source: 'A' }, env).state).toBe(full);
  });
});

describe('urlFor', () => {
  const active = { id: 't1', source: 'A' };
  it('writes the active tab and source and drops the intent parameters', () => {
    expect(urlFor(params('source=B&tab=t0&query=x&object=y&keep=1'), active, ['t1']).toString()).toBe('source=A&tab=t1&keep=1');
  });
  it('returns the same object when nothing changes', () => {
    const same = params('source=A&tab=t1');
    expect(urlFor(same, active, ['t1'])).toBe(same);
  });
  it('a source that changed puts the object list back on its first page without the search', () => {
    expect(urlFor(params('source=B&tab=t1&objectspage=3&objectsq=u'), active, ['t1']).toString()).toBe('source=A&tab=t1');
    expect(urlFor(params('source=A&tab=t1&objectspage=3&objectsq=u'), active, ['t1']).toString()).toBe('source=A&tab=t1&objectspage=3&objectsq=u');
  });
  it('drops the paging of tabs that are gone and keeps the others', () => {
    const out = urlFor(params('source=A&tab=t1&browse-t1-page=2&browse-t9-page=4&rows-t9-size=50&rows-t1-size=50'), active, ['t1']);
    expect(out.toString()).toBe('source=A&tab=t1&browse-t1-page=2&rows-t1-size=50');
  });
});
