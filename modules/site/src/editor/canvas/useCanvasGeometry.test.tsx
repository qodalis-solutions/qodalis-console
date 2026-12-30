// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCanvasGeometry } from './useCanvasGeometry';

afterEach(() => vi.unstubAllGlobals());

/** A frame that is on screen at (100, 50), 400 by 300 pixels after the transform, with one block of the page at (10, 20) 200 by 80 in page pixels. */
function setup(scale: number) {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  frame.getBoundingClientRect = () => ({ left: 100, top: 50, width: 400, height: 300, right: 500, bottom: 350 }) as DOMRect;
  const wrapper = document.createElement('div');
  wrapper.getBoundingClientRect = () => ({ left: 20, top: 10, width: 600, height: 500, right: 620, bottom: 510 }) as DOMRect;
  const doc = frame.contentDocument!;
  doc.body.innerHTML = '<div data-block-id="x"></div>';
  doc.querySelector('[data-block-id="x"]')!.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 80, right: 210, bottom: 100 }) as DOMRect;
  const frameRef = createRef<HTMLIFrameElement>() as { current: HTMLIFrameElement | null };
  frameRef.current = frame;
  const wrapperRef = createRef<HTMLElement>() as { current: HTMLElement | null };
  wrapperRef.current = wrapper;
  const hook = renderHook(({ s }) => useCanvasGeometry({ frame: frameRef, wrapper: wrapperRef, doc, scale: s }), { initialProps: { s: scale } });
  return { ...hook, frame, wrapper, doc };
}

describe('useCanvasGeometry with a scale', () => {
  it('multiplies every block rectangle by the scale', () => {
    const { result } = setup(0.5);
    expect(result.current.rects.get('x')).toEqual({ left: 5, top: 10, width: 100, height: 40 });
  });

  it('takes the frame rectangle as it is on screen (the transform is already in it), relative to the wrapper', () => {
    const { result } = setup(0.5);
    expect(result.current.viewport).toEqual({ left: 80, top: 40, width: 400, height: 300 });
  });

  it('turns a point of the frame document into the overlay with the scale, and the window points with the frame position', () => {
    const { result } = setup(0.5);
    expect(result.current.fromFrame(100, 40)).toEqual({ x: 50, y: 20 });
    expect(result.current.fromClient(150, 90)).toEqual({ x: 50, y: 40 });
    expect(result.current.toClient({ x: 50, y: 40 })).toEqual({ x: 150, y: 90 });
  });

  it('reads the same numbers again from the document (a drag must not use an old render)', () => {
    const { result, doc } = setup(0.75);
    doc.querySelector('[data-block-id="x"]')!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400 }) as DOMRect;
    expect(result.current.collect().get('x')).toEqual({ left: 0, top: 0, width: 300, height: 300 });
  });

  it('measures again when the scroll area around the frame scrolls (the event does not bubble: it is caught on the way down)', async () => {
    const { result, wrapper } = setup(1);
    const area = document.createElement('div');
    wrapper.appendChild(area);
    const before = result.current.tick;
    await act(async () => {
      area.dispatchEvent(new Event('scroll'));
      await new Promise(done => setTimeout(done, 40));
    });
    expect(result.current.tick).toBeGreaterThan(before);
  });
});
