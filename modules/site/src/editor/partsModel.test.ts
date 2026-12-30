import { describe, expect, it } from 'vitest';
import { catalog } from '@qodalis/site-engine';
import { box, docOf, leaf } from './testing';
import { convertToSharedDoc, documentOfBlock, holdsType, sharedProblem } from './partsModel';
import { backTarget, partAsPage, partCatalog } from './partEditorModel';
import { part } from '../test/server';

const shared = (id: string, partId = 'sp') => ({ id, type: 'shared', settings: { part: partId } });

describe('partsModel', () => {
  it('finds a type inside a block', () => {
    expect(holdsType(box('s', 'section', [leaf('a'), shared('x')]), 'shared')).toBe(true);
    expect(holdsType(box('s', 'section', [leaf('a')]), 'shared')).toBe(false);
  });

  it('makes the document of a saved or shared block from a block of the page, children included', () => {
    const doc = docOf(leaf('h', 'hero'), box('s', 'section', [leaf('a')]));
    expect(documentOfBlock(doc, 's')).toEqual({ version: 1, blocks: [doc.blocks[1]] });
    expect(documentOfBlock(doc, 'nope')).toBeNull();
  });

  it('refuses to share a block that holds a shared block (shared_in_part), or that is not there', () => {
    const doc = docOf(box('s', 'section', [shared('x')]), leaf('a'));
    expect(sharedProblem(doc, 's')).toBe('holds_shared');
    expect(sharedProblem(doc, 'a')).toBeNull();
    expect(sharedProblem(doc, 'nope')).toBe('unknown_block');
  });

  it('replaces the block by a shared block with the same id, anywhere in the tree, and leaves the rest alone', () => {
    const doc = docOf(leaf('a'), box('s', 'section', [leaf('b'), leaf('c')]));
    const next = convertToSharedDoc(doc, 'b', 'sp1');
    expect(next.blocks[1].children?.[0]).toEqual({ id: 'b', type: 'shared', settings: { part: 'sp1' } });
    expect(next.blocks[1].children?.[1]).toBe(doc.blocks[1].children?.[1]);
    expect(next.blocks[0]).toBe(doc.blocks[0]);
    expect(convertToSharedDoc(doc, 'nope', 'sp1')).toBe(doc);
  });
});

describe('partEditorModel', () => {
  it('never offers the shared block inside a part, and keeps menu and logo for a header and a footer', () => {
    for (const kind of ['header', 'footer', 'shared', 'snippet', 'template'] as const) {
      const types = partCatalog(catalog, kind).blocks.map(b => b.type);
      expect(types, kind).not.toContain('shared');
      expect(types, kind).toContain('richText');
    }
    for (const kind of ['header', 'footer'] as const) expect(partCatalog(catalog, kind).blocks.map(b => b.type)).toEqual(expect.arrayContaining(['menu', 'logo']));
    expect(partCatalog(catalog, 'header').styles).toBe(catalog.styles);
  });

  it('shows a part to the page editor as a page with its name as the title and no address', () => {
    const p = part('h1', { kind: 'header', name: 'Main', revision: 4 });
    const asPage = partAsPage(p);
    expect(asPage).toMatchObject({ id: 'h1', title: 'Main', slug: '', revision: 4, state: 'draft', publishedRevision: null, kind: 'page' });
    expect(asPage.document).toBe(p.document);
  });

  it('goes back only to an address of the Console, else to the fallback', () => {
    expect(backTarget('/s1/pages/p2', '/x')).toBe('/s1/pages/p2');
    expect(backTarget('//evil.example', '/x')).toBe('/x');
    expect(backTarget('https://evil.example', '/x')).toBe('/x');
    expect(backTarget(null, '/x')).toBe('/x');
  });
});
