// @vitest-environment jsdom
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMorphFrame } from './useMorphFrame';

const page = (text: string) => `<!doctype html><html><head></head><body><div data-block-id="a">${text}</div><div data-block-id="b">B</div></body></html>`;

function setup(html: string) {
  const iframe = document.createElement('iframe');
  document.body.appendChild(iframe);
  const frame = createRef<HTMLIFrameElement>() as { current: HTMLIFrameElement | null };
  frame.current = iframe;
  const hook = renderHook(({ html: h, seq }) => useMorphFrame(frame, h, seq), { initialProps: { html, seq: 0 } });
  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  act(() => hook.result.current.onLoad());
  return { hook, doc, iframe };
}

describe('useMorphFrame.swap', () => {
  it('swaps one block in place and counts an update', () => {
    const { hook, doc } = setup(page('one'));
    const b = doc.querySelector('[data-block-id="b"]')!;
    const before = hook.result.current.updates;
    let ok = false;
    act(() => {
      ok = hook.result.current.swap('a', '<div data-block-id="a">two</div>');
    });
    expect(ok).toBe(true);
    expect(doc.querySelector('[data-block-id="a"]')!.textContent).toBe('two');
    expect(doc.querySelector('[data-block-id="b"]')).toBe(b);
    expect(hook.result.current.updates).toBe(before + 1);
  });

  it('says false for an unknown block or a frame that has not loaded', () => {
    const { hook } = setup(page('one'));
    let ok = true;
    act(() => {
      ok = hook.result.current.swap('zz', '<div data-block-id="zz"></div>');
    });
    expect(ok).toBe(false);
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const frame = { current: iframe } as { current: HTMLIFrameElement | null };
    const fresh = renderHook(() => useMorphFrame(frame, page('x')));
    expect(fresh.result.current.swap('a', '<div data-block-id="a"></div>')).toBe(false);
  });

  it('morphs the next render in even when its html is the one it had before the swap', () => {
    const { hook, doc } = setup(page('one'));
    act(() => void hook.result.current.swap('a', '<div data-block-id="a">edited</div>'));
    expect(doc.querySelector('[data-block-id="a"]')!.textContent).toBe('edited');
    // the same html again (the draft went back to what the page had): the page must be brought back to it
    hook.rerender({ html: page('one'), seq: 1 });
    expect(doc.querySelector('[data-block-id="a"]')!.textContent).toBe('one');
    expect(hook.result.current.srcDoc).toBe(page('one'));
  });
});
