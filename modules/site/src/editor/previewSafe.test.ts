// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CANVAS_CSP, canvasBlock, canvasDocument, scriptsSandbox, stripUnsafe } from './previewSafe';
import { morphDocument, swapBlock } from './morph';
import { themeSandbox } from '../themePreviewDoc';

const HOSTILE = `<div data-block-id="b1" onclick="steal()">
  <script>steal()</script><base href="https://evil.test/"><object data="x"></object><embed src="x"><iframe src="https://evil.test"></iframe>
  <a href="javascript:steal()" target="_top" onmouseover="x()">go</a>
  <a href=" JaVa\tScript:steal()">go2</a><a href="/ok" target="_blank">fine</a>
  <form action="javascript:steal()"><button formaction="javascript:x()">send</button></form>
  <meta http-equiv="refresh" content="0;url=https://evil.test">
</div>`;
const page = (body: string) => `<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`;

describe('the canvas document', () => {
  it('strips everything that could run code or navigate, keeps the rest', () => {
    const doc = new DOMParser().parseFromString(page(HOSTILE), 'text/html');
    stripUnsafe(doc);
    expect(doc.querySelector('script, base, object, embed, iframe, meta[http-equiv="refresh"]')).toBeNull();
    for (const el of doc.querySelectorAll('*')) expect([...el.attributes].filter(a => a.name.startsWith('on'))).toEqual([]);
    const links = [...doc.querySelectorAll('a')].map(a => [a.getAttribute('href'), a.getAttribute('target')]);
    expect(links).toEqual([[null, null], [null, null], ['/ok', '_blank']]);
    expect(doc.querySelector('form')!.getAttribute('action')).toBeNull();
    expect(doc.querySelector('button')!.getAttribute('formaction')).toBeNull();
    expect(doc.querySelector('[data-block-id="b1"]')).toBeTruthy();
  });

  it('puts the policy first in head, ours and the engine\'s, and drops a policy of the page itself', () => {
    const html = canvasDocument(page('<p>hi</p>').replace('<title>', '<meta http-equiv="Content-Security-Policy" content="script-src *"><title>'), "img-src 'self'");
    const head = new DOMParser().parseFromString(html, 'text/html').head;
    const metas = [...head.children].filter(e => e.localName === 'meta').map(e => e.getAttribute('content'));
    expect(head.firstElementChild!.getAttribute('content')).toBe(CANVAS_CSP);
    expect(metas).toEqual([CANVAS_CSP, "img-src 'self'"]);
    expect(CANVAS_CSP).toBe("script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
  });

  it('strips a block\'s markup', () => {
    const out = canvasBlock(HOSTILE);
    expect(out).not.toMatch(/<script|<base|<object|<embed|<iframe|onclick|onmouseover|javascript:/i);
    expect(out).toContain('data-block-id="b1"');
  });
});

describe('morphing never inserts unsafe markup into the live document', () => {
  const live = () => new DOMParser().parseFromString(page('<div data-block-id="b1">old</div>'), 'text/html');

  it('a whole page', () => {
    const doc = live();
    morphDocument(doc, new DOMParser().parseFromString(page(HOSTILE + '<div data-block-id="b2">new</div>').replace('<html>', '<html onload="x()">'), 'text/html'));
    expect(doc.querySelector('script, base, object, embed, iframe, meta[http-equiv="refresh"]')).toBeNull();
    expect(doc.documentElement.hasAttribute('onload')).toBe(false);
    for (const el of doc.querySelectorAll('*')) expect([...el.attributes].filter(a => a.name.startsWith('on') || /^\s*javascript:/i.test(a.value))).toEqual([]);
    expect(doc.querySelector('[data-block-id="b2"]')).toBeTruthy();
  });

  it('one block', () => {
    const doc = live();
    expect(swapBlock(doc, 'b1', HOSTILE)).toBe(true);
    expect(doc.querySelector('script, base, object, embed, iframe')).toBeNull();
    const block = doc.querySelector('[data-block-id="b1"]')!;
    expect(block.hasAttribute('onclick')).toBe(false);
    expect(doc.querySelector('a')!.getAttribute('href')).toBeNull();
  });
});

describe('the frame that runs scripts', () => {
  it('is allow-scripts, or the engine\'s sandbox, and never allow-same-origin', () => {
    expect(scriptsSandbox()).toBe('allow-scripts');
    expect(scriptsSandbox('allow-scripts allow-same-origin allow-popups')).toBe('allow-scripts allow-popups');
    expect(scriptsSandbox('allow-same-origin')).toBe('allow-scripts');
  });

  it('keeps only the allow-listed tokens of what the server sends, for the scripts frame and the theme frame', () => {
    const sent = 'allow-scripts allow-top-navigation allow-modals allow-popups-to-escape-sandbox allow-forms allow-same-origin allow-popups allow-scripts';
    expect(scriptsSandbox(sent)).toBe('allow-scripts allow-forms allow-popups');
    expect(themeSandbox(sent)).toBe('allow-scripts allow-forms allow-popups');
    expect(themeSandbox('allow-top-navigation')).toBe('');
  });
});

describe('a template (declarative shadow root)', () => {
  it('is stripped inside too, nested ones as well', () => {
    const doc = new DOMParser().parseFromString('<div><template shadowrootmode="open"><img src=x onerror="steal()"><a href="javascript:steal()">x</a><template><iframe src="https://evil.test"></iframe><b onclick="y()">b</b></template></template></div>', 'text/html');
    stripUnsafe(doc);
    const outer = doc.querySelector('template')!;
    expect(outer.content.querySelector('img')!.hasAttribute('onerror')).toBe(false);
    expect(outer.content.querySelector('a')!.hasAttribute('href')).toBe(false);
    const inner = outer.content.querySelector('template')!;
    expect(inner.content.querySelector('iframe')).toBeNull();
    expect(inner.content.querySelector('b')!.hasAttribute('onclick')).toBe(false);
  });
  it('does not reach the canvas document', () => {
    const html = canvasBlock('<div><template shadowrootmode="open"><img src=x onerror="steal()"></template></div>');
    expect(html).not.toContain('onerror');
  });
});
