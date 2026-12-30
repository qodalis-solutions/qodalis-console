import { describe, expect, it } from 'vitest';
import { catalog, normalizeDocument, validateDocument } from '@qodalis/site-engine';
import { STARTER_IDS, menuItems, starterPlan } from './starters';

describe('the starters', () => {
  for (const id of STARTER_IDS) {
    it(`${id}: every document is valid for the engine`, () => {
      const plan = starterPlan(id, 'Acme Studio');
      const check = (document: ReturnType<typeof normalizeDocument>, options?: Parameters<typeof validateDocument>[3]) =>
        validateDocument(normalizeDocument(document, catalog), catalog, { menuIds: ['m1'], pageIds: ['p1', 'p2', 'p3', 'p4'] }, options);
      expect(check(plan.home)).toEqual([]);
      for (const page of plan.pages) expect(check(page.document), page.title).toEqual([]);
      if (plan.header) expect(check(plan.header('m1'), { part: 'header' })).toEqual([]);
      if (plan.footer) expect(check(plan.footer('m1'), { part: 'footer' })).toEqual([]);
      if (plan.header) expect(check(plan.header(null), { part: 'header' })).toEqual([]);
    });
  }

  it('the check does find problems (it is not vacuous)', () => {
    expect(validateDocument(normalizeDocument({ version: 1, blocks: [{ id: 'x', type: 'nope', settings: {} }] } as never, catalog), catalog, {}).length).toBeGreaterThan(0);
  });

  it('block ids are unique within a document and page slugs within the site', () => {
    for (const id of STARTER_IDS) {
      const plan = starterPlan(id, 'X');
      const idsOf = (blocks: Array<{ id: string; children?: unknown[] }>): string[] => blocks.flatMap(b => [b.id, ...idsOf((b.children ?? []) as never)]);
      for (const d of [plan.home, ...plan.pages.map(p => p.document)]) {
        const ids = idsOf(d.blocks as never);
        expect(new Set(ids).size, id).toBe(ids.length);
      }
      const slugs = plan.pages.map(p => p.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it('blank is empty; the others have real content and a header and footer', () => {
    const blank = starterPlan('blank', 'X');
    expect(blank.home.blocks).toEqual([]);
    expect(blank.pages).toEqual([]);
    expect(blank.header).toBeNull();
    for (const id of ['landing', 'business', 'blog'] as const) {
      const plan = starterPlan(id, 'X');
      expect(plan.home.blocks.length).toBeGreaterThan(1);
      expect(plan.header).not.toBeNull();
      expect(plan.footer).not.toBeNull();
    }
    expect(starterPlan('business', 'X').pages.map(p => p.slug)).toEqual(['services', 'about', 'contact']);
  });

  it('the menu has Home and the pages, and a blog leaves its posts out', () => {
    const business = starterPlan('business', 'X');
    expect(menuItems(business, 'h', { services: 's', about: 'a', contact: 'c' }, 'business').map(i => i.label)).toEqual(['Home', 'Services', 'About', 'Contact']);
    const blog = starterPlan('blog', 'X');
    expect(menuItems(blog, 'h', { hello: '1', write: '2', about: '3' }, 'blog').map(i => i.label)).toEqual(['Home', 'About']);
  });
});
