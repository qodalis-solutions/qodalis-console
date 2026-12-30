import { describe, expect, it } from 'vitest';
import type { PageSummary } from './api';
import { buildPageTree, descendantIds, displayPath, itemPageUnder, itemPattern, isItemPage, filterPages, flattenTree, initialSelection, parentChoices, publishPlan, requestOf, reservedSlug, subtreeHeight, toggleSelection, validSlug } from './pagesView';

const p = (id: string, parentId: string, extra: Partial<PageSummary> = {}): PageSummary => ({
  id, siteId: 's', parentId, slug: id, path: `/${id}`, title: id.toUpperCase(), position: 0, layout: 'default', state: 'draft', publishedAt: null, updatedAt: '', updatedBy: null, childCount: 0, kind: 'page', itemCollection: null, ...extra,
});

const pages = [
  p('home', '', { slug: '', path: '/', title: 'Home', state: 'published' }),
  p('b', '', { position: 1, childCount: 1 }),
  p('a', '', { position: 0, childCount: 1, state: 'changed' }),
  p('a1', 'a', { path: '/a/a1', childCount: 1, state: 'published' }),
  p('a11', 'a1', { path: '/a/a1/a11' }),
  p('b1', 'b', { path: '/b/b1' }),
];

describe('tree', () => {
  it('puts the home page first and orders siblings by position', () => {
    const tree = buildPageTree(pages, 'home');
    expect(tree.map(n => n.page.id)).toEqual(['home', 'a', 'b']);
    expect(flattenTree(tree).map(x => `${x.level}:${x.page.id}`)).toEqual(['1:home', '1:a', '2:a1', '3:a11', '1:b', '2:b1']);
  });
  it('shows a page without its parent at the top level', () => {
    const tree = buildPageTree([p('home', '', { slug: '' }), p('x', 'gone')], 'home');
    expect(tree.map(n => n.page.id)).toEqual(['home', 'x']);
  });
  it('survives a parent cycle', () => {
    const tree = buildPageTree([p('home', '', { slug: '' }), p('x', 'y'), p('y', 'x')], 'home');
    expect(flattenTree(tree).length).toBeLessThanOrEqual(3);
  });
  it('knows descendants and height', () => {
    expect([...descendantIds(pages, 'a')].sort()).toEqual(['a', 'a1', 'a11']);
    expect(subtreeHeight(pages, 'a')).toBe(2);
    expect(subtreeHeight(pages, 'a11')).toBe(0);
  });
});

describe('parent choices', () => {
  it('excludes the home page and, when moving, the page and its descendants', () => {
    expect(parentChoices(pages, 'home').map(c => c.page.id)).toEqual(['a', 'a1', 'a11', 'b', 'b1']);
    expect(parentChoices(pages, 'home', pages[4]).map(c => c.page.id)).toEqual(['a', 'a1', 'b', 'b1']);
  });
  it('stops at level 4, counting the moved subtree', () => {
    // a11 is level 3: a page can go under it (level 4), a111 is level 4 and cannot be a parent
    const deep = [...pages, p('a111', 'a11', { path: '/a/a1/a11/a111' })];
    expect(parentChoices(deep, 'home').map(c => c.page.id)).toContain('a11');
    expect(parentChoices(deep, 'home').map(c => c.page.id)).not.toContain('a111');
    expect(parentChoices(deep, 'home', deep.find(x => x.id === 'b')!).map(c => c.page.id)).toEqual(['a', 'a1']);
    expect(parentChoices(deep, 'home', deep.find(x => x.id === 'a')!)).toEqual([]);
    expect(parentChoices(pages, 'home', pages[2]).map(c => c.page.id)).toEqual(['b']);
  });
});

describe('filter', () => {
  it('matches title or path and state, by path', () => {
    expect(filterPages(pages, { q: 'a1' }).map(x => x.id)).toEqual(['a1', 'a11']);
    expect(filterPages(pages, { state: 'published' }).map(x => x.id)).toEqual(['home', 'a1']);
    expect(filterPages(pages, { q: 'a', state: 'changed' }).map(x => x.id)).toEqual(['a']);
    expect(filterPages(pages, {}).length).toBe(6);
  });
});

describe('slug', () => {
  it('validates', () => {
    expect(validSlug('about-us')).toBe(true);
    for (const bad of ['', 'About', 'a b', 'a/b', 'x'.repeat(101)]) expect(validSlug(bad)).toBe(false);
    expect(reservedSlug('api')).toBe(true);
    expect(reservedSlug('about')).toBe(false);
  });
});

describe('publish plan', () => {
  const plan = publishPlan(pages);
  it('lists drafts and changed pages to publish, live ones to take down', () => {
    expect(plan.publish.map(x => x.id)).toEqual(['a', 'a11', 'b', 'b1']);
    expect(plan.live.map(x => x.id)).toEqual(['home', 'a', 'a1']);
    expect(plan.unchanged).toBe(2);
  });
  it('preselects everything or only the initial page', () => {
    expect([...initialSelection(plan).publish].sort()).toEqual(['a', 'a11', 'b', 'b1']);
    expect([...initialSelection(plan, 'b').publish]).toEqual(['b']);
    expect(initialSelection(plan, 'home').publish.size).toBe(0);
  });
  it('never publishes and takes down the same page', () => {
    let s = initialSelection(plan);
    s = toggleSelection(s, 'unpublish', 'a', true);
    expect(s.publish.has('a')).toBe(false);
    expect(s.unpublish.has('a')).toBe(true);
    s = toggleSelection(s, 'publish', 'a', true);
    expect(s.unpublish.has('a')).toBe(false);
    s = toggleSelection(s, 'publish', 'a', false);
    expect(s.publish.has('a')).toBe(false);
  });
  it('builds the request in page order', () => {
    const s = toggleSelection(initialSelection(plan), 'unpublish', 'a1', true);
    expect(requestOf(plan, s)).toEqual({ publish: ['a', 'a11', 'b', 'b1'], unpublish: ['a1'] });
  });
});

describe('item pages', () => {
  const item = (id: string, parentId: string, path: string) => p(id, parentId, { path, kind: 'item', itemCollection: 'content/articles' });
  const list = [...pages, item('i1', 'a', '/a/[key]'), item('i2', '', '/[key]')];

  it('shows the address pattern instead of the raw path', () => {
    expect(isItemPage(list[6])).toBe(true);
    expect(displayPath(list[6])).toBe('/a/<key>');
    expect(displayPath(list[7])).toBe('/<key>');
    expect(displayPath(pages[1])).toBe('/b');
    expect(itemPattern(list, 'a')).toBe('/a/<key>');
    expect(itemPattern(list, null)).toBe('/<key>');
    expect(itemPattern(list, 'a1')).toBe('/a/a1/<key>');
  });

  it('finds the item page of a parent, except one', () => {
    expect(itemPageUnder(list, 'a')?.id).toBe('i1');
    expect(itemPageUnder(list, null)?.id).toBe('i2');
    expect(itemPageUnder(list, 'b')).toBeUndefined();
    expect(itemPageUnder(list, 'a', 'i1')).toBeUndefined();
  });

  it('never offers an item page as a parent', () => {
    expect(parentChoices(list, 'home').map(c => c.page.id)).not.toContain('i1');
    expect(parentChoices(list, 'home', list[1]).map(c => c.page.id)).not.toContain('i2');
  });

  it('matches a search on the pattern', () => {
    expect(filterPages(list, { q: 'a/<key>' }).map(x => x.id)).toEqual(['i1']);
    expect(filterPages(list, { q: '[key]' }).map(x => x.id)).toEqual(['i2', 'i1']);
  });
});
