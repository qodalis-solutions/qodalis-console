// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { catalog } from '@qodalis/site-engine';
import { clampText, cleanText, counterOf, fieldAt, fieldsOfBlock, partOf, patchAt, readText, valueAt } from './inplaceModel';

const def = (type: string) => catalog.blocks.find(b => b.type === type)!;

describe('fieldAt', () => {
  it('finds a field of the block and a field of a list row with its label path', () => {
    const hero = fieldAt(def('hero'), 'title');
    expect(hero?.field.type).toBe('string');
    expect(hero?.labelPath).toBe('hero.title');
    const list = catalog.blocks.find(b => b.fields.some(f => f.type === 'list' && (f.itemFields ?? []).some(i => i.type === 'string')))!;
    const lf = list.fields.find(f => f.type === 'list')!;
    const inner = lf.itemFields!.find(i => i.type === 'string')!;
    expect(fieldAt(list, `${lf.name}.2.${inner.name}`)?.labelPath).toBe(`${list.type}.${lf.name}.${inner.name}`);
  });

  it('is null for unknown or malformed paths', () => {
    expect(fieldAt(def('hero'), 'nope')).toBeNull();
    expect(fieldAt(def('hero'), 'title.0.x')).toBeNull();
    expect(fieldAt(def('hero'), 'title.x')).toBeNull();
  });
});

describe('valueAt and patchAt', () => {
  const settings = { title: 'T', items: [{ title: 'one', image: 'm1' }, { title: 'two' }] };
  it('reads a value at a path', () => {
    expect(valueAt(settings, 'title')).toBe('T');
    expect(valueAt(settings, 'items.1.title')).toBe('two');
    expect(valueAt(settings, 'items.5.title')).toBeUndefined();
  });
  it('patches a top-level setting and a list row without touching the input', () => {
    expect(patchAt(settings, 'title', 'N')).toEqual({ title: 'N' });
    const patch = patchAt(settings, 'items.1.image', 'm2')!;
    expect(patch).toEqual({ items: [{ title: 'one', image: 'm1' }, { title: 'two', image: 'm2' }] });
    expect(settings.items[1]).toEqual({ title: 'two' });
    expect(patchAt(settings, 'items.0.image', undefined)).toEqual({ items: [{ title: 'one' }, { title: 'two' }] });
    expect(patchAt(settings, 'items.9.image', 'x')).toBeNull();
    expect(patchAt(settings, 'a.b.c.d', 'x')).toBeNull();
  });
});

describe('text helpers', () => {
  it('reads line breaks from br and block elements', () => {
    const el = document.createElement('div');
    el.innerHTML = 'one<br>two<div>three</div><p>four</p>';
    expect(readText(el)).toBe('one\ntwo\nthree\nfour');
  });
  it('cleans text for a single-line and a multi-line field', () => {
    expect(cleanText('a\r\nb', false)).toBe('a b');
    expect(cleanText('a\n\n b\n', false)).toBe('a b ');
    expect(cleanText('a\r\nb\n', true)).toBe('a\nb');
    expect(cleanText('a\n\n', true)).toBe('a\n\n');
  });
  it('clamps to code points', () => {
    expect(clampText('héllo', 3)).toBe('hél');
    expect(clampText('😀😀😀', 2)).toBe('😀😀');
    expect(clampText('abc', undefined)).toBe('abc');
  });
  it('shows the counter at 20 characters or 20 percent', () => {
    expect(counterOf('x'.repeat(10), 100)).toMatchObject({ show: false, remaining: 90 });
    expect(counterOf('x'.repeat(80), 100)).toMatchObject({ show: true, remaining: 20 });
    expect(counterOf('x'.repeat(280), 300)).toMatchObject({ show: true });
    expect(counterOf('x'.repeat(5), 30)).toMatchObject({ show: false });
    expect(counterOf('x'.repeat(25), 30)).toMatchObject({ show: true });
    expect(counterOf('x', undefined)).toBeNull();
  });
});

describe('parts and block fields', () => {
  const html = `<header data-qs-part="builtin-header"><p data-qs-field="t" id="h"></p></header>
    <footer data-qs-part="f1"><p id="f" data-qs-field="t"></p></footer>
    <div data-block-id="sh" data-qs-part="p9" class="qs-shared"><div data-block-id="in"><p id="s" data-qs-field="t"></p></div></div>
    <div data-block-id="a"><h1 id="own" data-qs-field="title"></h1><div data-block-id="child"><p id="kid" data-qs-field="title"></p></div></div>`;
  const doc = () => {
    const d = document.implementation.createHTMLDocument('x');
    d.body.innerHTML = html;
    return d;
  };
  it('names the part of an element', () => {
    const d = doc();
    expect(partOf(d.getElementById('h')!)).toBe('header');
    expect(partOf(d.getElementById('f')!)).toBe('footer');
    expect(partOf(d.getElementById('s')!)).toBe('shared');
    expect(partOf(d.getElementById('own')!)).toBeNull();
  });
  it('lists only the fields of the block itself', () => {
    const d = doc();
    expect(fieldsOfBlock(d, 'a').map(e => e.id)).toEqual(['own']);
    expect(fieldsOfBlock(d, 'child').map(e => e.id)).toEqual(['kid']);
    expect(fieldsOfBlock(d, 'sh')).toEqual([]);
    expect(fieldsOfBlock(d, 'nope')).toEqual([]);
  });
});
