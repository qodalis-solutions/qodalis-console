import { describe, expect, it } from 'vitest';
import { knownWarning, WARNING_KEYS } from './warningsView';

describe('knownWarning', () => {
  it('knows the warnings about the public address', () => {
    expect(knownWarning('The site has no baseUrl: sitemap.xml is left out')?.action?.target).toBe('address');
    expect(knownWarning("The site's baseUrl is not an absolute http(s) address and is ignored")?.key).toBe('site.overview.warn.badBaseUrl');
  });

  it('knows a link to a page that is not in the site, on a page or in a menu', () => {
    expect(knownWarning('Page /about, block hero: a button links to a page that is not in the site')?.action?.target).toBe('pages');
    expect(knownWarning('Menu m1: "Blog" is left out (its page is not in the site)')?.key).toBe('site.overview.warn.brokenLink');
  });

  it('names the page of a warning', () => {
    expect(knownWarning('Page /about, block b1: media m9 is missing or is not an image')).toMatchObject({ key: 'site.overview.warn.mediaMissing', params: { page: '/about' }, action: { target: 'media' } });
    expect(knownWarning('Page /a has a path the site cannot serve and is skipped')?.params.page).toBe('/a');
    expect(knownWarning('Page /x: blocks[0].props.title: required: title is required')).toMatchObject({ key: 'site.overview.warn.pageInvalid', params: { page: '/x' } });
  });

  it('knows every kind of warning the engine and the server make', () => {
    const texts: Record<string, string> = {
      menuMissing: 'Menu main is not in the bundle',
      partInvalid: 'Part p1: blocks[0]: required: x',
      partSkipped: 'The part p1 is listed twice: the first one is used',
      pageNoAddress: 'A page without an id and a path is skipped',
      pageTwice: 'Page /a appears twice; the later one is skipped',
      pageItemHome: 'Page /a is an item page and cannot be the home page: it is skipped',
      pageItemCollection: 'Page /a is an item page of a collection that is not in the site or has no key field: it is skipped',
      tooDeep: 'Page /a, block b: blocks are nested too deep: the children are left out',
      sectionNested: 'Page /a, block b: a section cannot be nested in another block',
      heroImage: 'Page /a, block b: the hero image is only shown in the image left, image right and image behind designs',
      videoHost: 'Page /a, block b: only YouTube and Vimeo videos can be embedded; a link is shown instead',
      tableLarge: 'Page /a, block b: the table has more than 50 rows or 10 columns and is left out',
      sharedPart: 'Page /a, block b: the shared part p is not a shared part of the site',
      sharedInChrome: 'Page /a, block b: a shared block cannot be placed in a header, a footer or a shared part',
      formRepeated: 'Page /a, block b: repeated_form_part: the shared part p holds a form',
      formMissing: 'Page /a, block b: form f is not in the bundle',
      formAction: 'Page /a, block b: form f has an action that is not a root-relative path',
      formField: 'Page /a, block b: a field of form f is skipped (name, type or label is not valid)',
      dataField: 'Page /a, block b: the field "x" is not a usable field of the collection',
      dataCollection: "Page /a, block b: the collection c/d is not one of the site's data",
      dataLayout: 'Page /a, block b: a list needs a title field',
      dataItemPage: 'Page /a, block b: the item page is missing or is not an item page of this collection: rows are not linked',
      itemOnly: 'Page /a, block b: this block only works on an item page',
      blockUnknown: 'Page /a, block b: unknown block type "foo"',
      pageTooLarge: 'Page /a: page_too_large: a page renders at most 500 blocks',
    };
    for (const [key, text] of Object.entries(texts)) expect(knownWarning(text)?.key, text).toBe(`site.overview.warn.${key}`);
    for (const key of WARNING_KEYS) expect(Object.keys(texts).concat(['noBaseUrl', 'badBaseUrl', 'brokenLink', 'pageBadAddress', 'pageInvalid', 'mediaMissing'])).toContain(key);
  });

  it('leaves the others as they are', () => {
    expect(knownWarning('Something nobody has seen before')).toBeNull();
    expect(knownWarning('')).toBeNull();
  });
});
