// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { morphDocument, swapBlock } from './morph';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const page = (body: string, head = '', htmlAttrs = '') => `<!doctype html><html${htmlAttrs}><head>${head}</head><body>${body}</body></html>`;
const block = (id: string, text = id) => `<section data-block-id="${id}"><p>${text}</p></section>`;
const byId = (doc: Document, id: string) => doc.querySelector(`[data-block-id="${id}"]`)!;
const morph = (live: Document, html: string) => morphDocument(live, parse(html));

afterEach(() => vi.restoreAllMocks());

describe('morphDocument', () => {
  it('changes nothing and keeps every node when the page is the same', () => {
    const html = page(block('a') + block('b'), '<title>T</title><style>p{color:red}</style>');
    const live = parse(html);
    const nodes = [...live.querySelectorAll('*')];
    expect(morph(live, html)).toEqual({ changed: 0, fallback: false });
    expect([...live.querySelectorAll('*')]).toEqual(nodes);
    expect([...live.querySelectorAll('*')].every((n, i) => n === nodes[i])).toBe(true);
  });

  it('updates only the changed text node and keeps the identity of the siblings', () => {
    const live = parse(page(block('a', 'one') + block('b', 'two')));
    const a = byId(live, 'a');
    const b = byId(live, 'b');
    const aText = a.querySelector('p')!.firstChild;
    const bText = b.querySelector('p')!.firstChild;
    const result = morph(live, page(block('a', 'one') + block('b', 'TWO')));
    expect(result.changed).toBe(1);
    expect(byId(live, 'a')).toBe(a);
    expect(byId(live, 'b')).toBe(b);
    expect(a.querySelector('p')!.firstChild).toBe(aText);
    expect(b.querySelector('p')!.firstChild).toBe(bText);
    expect(bText!.nodeValue).toBe('TWO');
  });

  it('adds, changes and removes attributes in place', () => {
    const live = parse(page('<div data-block-id="a" class="x" id="old" data-gone="1">t</div>'));
    const a = byId(live, 'a');
    morph(live, page('<div data-block-id="a" class="y" title="new">t</div>'));
    expect(byId(live, 'a')).toBe(a);
    expect(a.getAttribute('class')).toBe('y');
    expect(a.getAttribute('title')).toBe('new');
    expect(a.hasAttribute('id')).toBe(false);
    expect(a.hasAttribute('data-gone')).toBe(false);
  });

  it('syncs the html and body attributes', () => {
    const live = parse(page('<p>x</p>', '', ' lang="en" class="a"'));
    morph(live, page('<p>x</p>', '', ' lang="de" data-theme="dark"'));
    expect(live.documentElement.getAttribute('lang')).toBe('de');
    expect(live.documentElement.hasAttribute('class')).toBe(false);
    expect(live.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('keeps the other blocks when one is inserted before or after them', () => {
    const live = parse(page(block('a') + block('b')));
    const a = byId(live, 'a');
    const b = byId(live, 'b');
    morph(live, page(block('n1') + block('a') + block('b') + block('n2')));
    expect([...live.body.children].map(e => e.getAttribute('data-block-id'))).toEqual(['n1', 'a', 'b', 'n2']);
    expect(byId(live, 'a')).toBe(a);
    expect(byId(live, 'b')).toBe(b);
  });

  it('removes a block and keeps the rest', () => {
    const live = parse(page(block('a') + block('b') + block('c')));
    const a = byId(live, 'a');
    const c = byId(live, 'c');
    morph(live, page(block('a') + block('c')));
    expect([...live.body.children].map(e => e.getAttribute('data-block-id'))).toEqual(['a', 'c']);
    expect(byId(live, 'a')).toBe(a);
    expect(byId(live, 'c')).toBe(c);
  });

  it('moves reordered keyed blocks instead of recreating them', () => {
    const live = parse(page(block('a') + block('b') + block('c')));
    const [a, b, c] = ['a', 'b', 'c'].map(id => byId(live, id));
    morph(live, page(block('c') + block('a') + block('b')));
    expect([...live.body.children]).toEqual([c, a, b]);
  });

  it('replaces a node whose tag changed', () => {
    const live = parse(page('<div data-block-id="a"><h2>x</h2></div>'));
    const h2 = live.querySelector('h2');
    morph(live, page('<div data-block-id="a"><h3>x</h3></div>'));
    expect(live.querySelector('h2')).toBeNull();
    expect(live.querySelector('h3')!.textContent).toBe('x');
    expect(h2!.isConnected).toBe(false);
    const a = byId(live, 'a');
    morph(live, page('<article data-block-id="a"><h3>x</h3></article>'));
    expect(byId(live, 'a')).not.toBe(a);
    expect(byId(live, 'a').localName).toBe('article');
  });

  it('matches unkeyed siblings by tag and position', () => {
    const live = parse(page('<h1>t</h1><p>one</p><p>two</p>'));
    const [h1, p1, p2] = [...live.body.children];
    morph(live, page('<h1>t</h1><p>one</p><p>TWO</p>'));
    expect([...live.body.children]).toEqual([h1, p1, p2]);
    expect(p2.textContent).toBe('TWO');
  });

  it('updates the text of a style element and adds or removes head elements', () => {
    const live = parse(page('<p>x</p>', '<title>A</title><style>p{color:red}</style><meta name="description" content="d1"><link rel="stylesheet" href="/a.css">'));
    const style = live.querySelector('style')!;
    const title = live.querySelector('title')!;
    morph(live, page('<p>x</p>', '<title>B</title><style>p{color:blue}</style><meta name="description" content="d2"><meta name="robots" content="noindex"><link rel="stylesheet" href="/b.css">'));
    expect(live.querySelector('style')).toBe(style);
    expect(style.textContent).toBe('p{color:blue}');
    expect(live.querySelector('title')).toBe(title);
    expect(title.textContent).toBe('B');
    expect(live.querySelector('meta[name=description]')!.getAttribute('content')).toBe('d2');
    expect(live.querySelector('meta[name=robots]')).not.toBeNull();
    expect(live.querySelectorAll('link').length).toBe(1);
    expect(live.querySelector('link')!.getAttribute('href')).toBe('/b.css');
  });

  it('leaves the editor style alone', () => {
    const live = parse(page('<p>x</p>', '<style>a{}</style>'));
    const own = live.createElement('style');
    own.setAttribute('data-qd-editor', '');
    own.textContent = '[data-block-id]{cursor:pointer}';
    live.head.appendChild(own);
    morph(live, page('<p>x</p>', '<style>b{}</style>'));
    expect(own.parentNode).toBe(live.head);
    expect(own.textContent).toBe('[data-block-id]{cursor:pointer}');
    expect(live.head.querySelectorAll('style').length).toBe(2);
    morph(live, page('<p>x</p>', ''));
    expect(own.parentNode).toBe(live.head);
    expect(live.head.querySelectorAll('style').length).toBe(1);
  });

  it('skips equal subtrees (checked with isEqualNode, nothing below them is visited)', () => {
    const live = parse(page(block('a') + block('b', 'one')));
    const a = byId(live, 'a');
    const inner = a.querySelector('p')!;
    const spy = vi.spyOn(inner, 'isEqualNode');
    const attrs = vi.spyOn(a, 'setAttribute');
    morph(live, page(block('a') + block('b', 'two')));
    expect(spy).not.toHaveBeenCalled();
    expect(attrs).not.toHaveBeenCalled();
    expect(byId(live, 'a')).toBe(a);
  });

  it('does not touch an image whose src is unchanged', () => {
    const live = parse(page('<div data-block-id="a"><img src="/x.png" alt="one"></div>'));
    const img = live.querySelector('img')!;
    const set = vi.spyOn(img, 'setAttribute');
    morph(live, page('<div data-block-id="a"><img src="/x.png" alt="two"></div>'));
    expect(set.mock.calls.map(c => c[0])).toEqual(['alt']);
    expect(live.querySelector('img')).toBe(img);
  });

  it('keeps the open state of an untouched details element', () => {
    const live = parse(page('<details data-block-id="d"><summary>q</summary>a</details>' + block('b', 'one')));
    const d = live.querySelector('details')!;
    d.open = true;
    morph(live, page('<details data-block-id="d"><summary>q</summary>a</details>' + block('b', 'two')));
    expect(live.querySelector('details')).toBe(d);
    expect(d.open).toBe(true);
  });

  it('morphs a page of 300 blocks quickly and changes only the edited one', () => {
    const many = (edit: string) => page(Array.from({ length: 300 }, (_, i) => block(`b${i}`, i === 150 ? edit : `text ${i}`)).join(''));
    const live = parse(many('x'));
    const all = [...live.body.children];
    const start = performance.now();
    const result = morph(live, many('y'));
    expect(performance.now() - start).toBeLessThan(2000);
    expect(result.changed).toBe(1);
    expect([...live.body.children].every((n, i) => n === all[i])).toBe(true);
    expect(live.querySelector('[data-block-id="b150"] p')!.textContent).toBe('y');
  });

  it('never runs scripts of the new page', () => {
    const w = window as unknown as { __ran?: boolean };
    const live = parse(page('<p>x</p>'));
    morph(live, page('<p>x</p><script>window.__ran = true</script>', '<script>window.__ran = true</script>'));
    expect(w.__ran).toBeUndefined();
  });

  it('falls back when a document has no body', () => {
    const live = parse(page('<p>x</p>'));
    live.body.remove();
    expect(morph(live, page('<p>y</p>'))).toEqual({ changed: 0, fallback: true });
  });
});

describe('swapBlock', () => {
  it('morphs one block in place and keeps the others', () => {
    const live = parse(page(block('a', 'one') + block('b', 'two')));
    const a = byId(live, 'a');
    const b = byId(live, 'b');
    expect(swapBlock(live, 'b', block('b', 'TWO'))).toBe(true);
    expect(byId(live, 'b')).toBe(b);
    expect(byId(live, 'a')).toBe(a);
    expect(b.textContent).toBe('TWO');
  });

  it('says false for a block that is not there', () => {
    const live = parse(page(block('a')));
    expect(swapBlock(live, 'zz', block('zz'))).toBe(false);
    expect(swapBlock(live, 'a', '<p>no block</p>')).toBe(false);
  });

  it('swaps the page\'s block, not a block of a part that has the same id', () => {
    const live = parse(page('<header data-qs-part="builtin-header">' + block('a', 'part copy') + '</header>' + block('a', 'page one')));
    const inPart = live.querySelector('header [data-block-id="a"]')!;
    expect(swapBlock(live, 'a', block('a', 'changed'))).toBe(true);
    expect(inPart.textContent).toBe('part copy');
    expect(live.querySelector('body > [data-block-id="a"]')!.textContent).toBe('changed');
    // a shared block is a block of the page although it is the root of a part
    const shared = parse(page('<div data-block-id="sh" data-qs-part="p1" class="qs-shared">' + block('in', 'one') + '</div>'));
    expect(swapBlock(shared, 'sh', '<div data-block-id="sh" data-qs-part="p1" class="qs-shared">' + block('in', 'two') + '</div>')).toBe(true);
    expect(shared.querySelector('[data-block-id="in"]')!.textContent).toBe('two');
  });

  it('refuses a block whose root element is another element (the page is rendered whole then)', () => {
    const live = parse(page(block('a', 'one')));
    expect(swapBlock(live, 'a', '<article data-block-id="a">x</article>')).toBe(false);
    expect(live.querySelector('[data-block-id="a"]')!.textContent).toBe('one');
  });
});
