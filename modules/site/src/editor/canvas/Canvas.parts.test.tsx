// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { catalog, type PageDocument } from '@qodalis/site-engine';
import { flatten } from '../model';
import { box, docOf, leaf } from '../testing';
import Canvas, { type CanvasActions } from './Canvas';
import type { Rect } from './geometry';

afterEach(cleanup);

const r = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height });
const shared = (id: string, part: string) => ({ id, type: 'shared', settings: { part } });
/** hero h, a shared block sh (part `sp`), text z. */
const doc = (): PageDocument => docOf(leaf('h', 'hero'), shared('sh', 'sp'), leaf('z'));
const HTML =
  '<header data-qs-part="hp"><p id="in-header">Logo</p></header>' +
  '<div data-block-id="h"><h1>Hero</h1></div>' +
  '<div data-block-id="sh" data-qs-part="sp"><p data-block-id="inner">Shared</p></div>' +
  '<p data-block-id="z">Z</p>' +
  '<footer data-qs-part="builtin-footer"><p id="in-footer">Built-in</p></footer>';
const RECTS: Record<string, Rect> = { h: r(0, 100, 800, 100), sh: r(0, 200, 800, 100), z: r(0, 300, 800, 100) };

function mockActions(extra: Partial<CanvasActions> = {}) {
  return {
    select: vi.fn(), selectPage: vi.fn(), edit: vi.fn(), remove: vi.fn(), duplicate: vi.fn(), moveBy: vi.fn(), toggleHide: vi.fn(), copy: vi.fn(), paste: vi.fn(), drop: vi.fn(), addAt: vi.fn(), setSettings: vi.fn(), ...extra,
  } satisfies CanvasActions;
}

function mount(options: { selectedId?: string | null; rects?: Record<string, Rect>; document?: PageDocument; actions?: Partial<CanvasActions>; onEditPart?: boolean } = {}) {
  const actions = mockActions(options.actions);
  const onEditPart = vi.fn();
  const frame = createRef<HTMLIFrameElement>();
  const d = options.document ?? doc();
  const ui = (frameDoc: Document | null) => (
    <Canvas frame={frame} frameDoc={frameDoc} page={d} catalog={catalog} rows={flatten(d)} selectedId={options.selectedId ?? null} scrollToSelected={false} pageKind="page" readOnly={false} canPaste={false} actions={actions} onEditPart={options.onEditPart === false ? undefined : onEditPart}>
      <iframe ref={frame} title="frame" />
    </Canvas>
  );
  const view = render(ui(null));
  const iframe = frame.current!;
  iframe.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;
  const fdoc = iframe.contentDocument!;
  fdoc.body.innerHTML = HTML;
  const rects = { ...RECTS, ...options.rects };
  fdoc.querySelectorAll('[data-block-id]').forEach(el => {
    const rect = rects[el.getAttribute('data-block-id')!];
    if (rect) el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }) as DOMRect;
  });
  fdoc.querySelectorAll('[data-qs-part]').forEach(el => {
    const id = el.getAttribute('data-qs-part');
    const rect = id === 'hp' ? r(0, 0, 800, 100) : id === 'builtin-footer' ? r(0, 400, 800, 100) : rects.sh;
    if (!el.hasAttribute('data-block-id')) el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }) as DOMRect;
  });
  act(() => view.rerender(ui(fdoc)));
  return { actions, onEditPart, fdoc };
}

const fire = (target: Element, type: string, x = 10, y = 10) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })));

describe('the parts a page shows', () => {
  it('shows "Edit header" over the site\'s header and opens its editor', () => {
    const { fdoc, onEditPart } = mount();
    expect(screen.queryByTestId('canvas-edit-region')).toBeNull();
    fire(fdoc.getElementById('in-header')!, 'pointermove');
    const button = screen.getByRole('button', { name: 'Edit header' });
    fireEvent.click(button);
    expect(onEditPart).toHaveBeenCalledWith({ id: 'hp', kind: 'header' });
  });

  it('names the footer the same way, and offers nothing over the built-in footer', () => {
    const { fdoc } = mount();
    fire(fdoc.getElementById('in-footer')!, 'pointermove');
    expect(screen.queryByTestId('canvas-edit-region')).toBeNull();
  });

  it('opens the part editor on a double click over a header or a shared block, without starting an edit in place', () => {
    const { fdoc, onEditPart } = mount();
    fire(fdoc.getElementById('in-header')!, 'dblclick');
    expect(onEditPart).toHaveBeenLastCalledWith({ id: 'hp', kind: 'header' });
    fire(fdoc.querySelector('[data-block-id="inner"]')!, 'dblclick');
    expect(onEditPart).toHaveBeenLastCalledWith({ id: 'sp', kind: 'shared' });
    expect(onEditPart).toHaveBeenCalledTimes(2);
    // a block of the page itself is not a part
    fire(fdoc.querySelector('[data-block-id="h"]')!, 'dblclick');
    expect(onEditPart).toHaveBeenCalledTimes(2);
  });

  it('puts "Edit shared block" in the toolbar of a selected shared block', () => {
    const { onEditPart } = mount({ selectedId: 'sh' });
    const bar = screen.getByRole('toolbar', { name: 'Actions for the selected block' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Edit shared block' }));
    expect(onEditPart).toHaveBeenCalledWith({ id: 'sp', kind: 'shared' });
  });

  it('has no such button on other blocks, and nothing at all without the handler (the part editor itself)', () => {
    mount({ selectedId: 'h' });
    expect(screen.queryByRole('button', { name: 'Edit shared block' })).toBeNull();
    cleanup();
    const { fdoc } = mount({ selectedId: 'sh', onEditPart: false });
    expect(screen.queryByRole('button', { name: 'Edit shared block' })).toBeNull();
    fire(fdoc.getElementById('in-header')!, 'pointermove');
    expect(screen.queryByTestId('canvas-edit-region')).toBeNull();
  });
});

describe('the block menu', () => {
  const openMenu = (fdoc: Document, id: string) => fire(fdoc.querySelector(`[data-block-id="${id}"]`)!, 'contextmenu', 10, 120);

  it('offers "Save as reusable block" and "Convert to shared block" when the editor gives the actions', () => {
    const saveAsSnippet = vi.fn();
    const convertToShared = vi.fn();
    const { fdoc } = mount({ actions: { saveAsSnippet, convertToShared } });
    openMenu(fdoc, 'h');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save as reusable block' }));
    expect(saveAsSnippet).toHaveBeenCalledWith('h');
    openMenu(fdoc, 'h');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Convert to shared block' }));
    expect(convertToShared).toHaveBeenCalledWith('h');
  });

  it('does not offer to convert a shared block, and offers neither without the actions', () => {
    const { fdoc } = mount({ actions: { saveAsSnippet: vi.fn(), convertToShared: vi.fn() } });
    openMenu(fdoc, 'sh');
    expect(screen.getByRole('menuitem', { name: 'Save as reusable block' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Convert to shared block' })).toBeNull();
    cleanup();
    const plain = mount();
    openMenu(plain.fdoc, 'h');
    expect(screen.queryByRole('menuitem', { name: 'Save as reusable block' })).toBeNull();
  });
});

describe('the name tag', () => {
  it('sits above the block when there is room, and inside its top edge when the block above leaves none', () => {
    mount({ selectedId: 'h' });
    expect(screen.getByTestId('canvas-selection-tag').style.top).toBe('80px');
    cleanup();
    // the shared block touches the one above: the tag must not cover it
    mount({ selectedId: 'sh', rects: { sh: r(0, 200, 800, 100), h: r(0, 100, 800, 100) } });
    expect(Number.parseInt(screen.getByTestId('canvas-selection-tag').style.top)).toBeGreaterThanOrEqual(200);
  });

  it('never covers the block\'s own toolbar when both sit inside a narrow block', () => {
    mount({ selectedId: 'h', rects: { h: r(0, 0, 200, 200) } });
    const tag = screen.getByTestId('canvas-selection-tag');
    const bar = screen.getByTestId('canvas-bar');
    expect(bar.getAttribute('data-placement')).toBe('inside');
    const tagTop = Number.parseInt(tag.style.top);
    const barTop = Number.parseInt(bar.style.top);
    // the tag is on the line under the bar (the bar is 34 px high)
    expect(tagTop).toBeGreaterThanOrEqual(barTop + 34);
  });
});
