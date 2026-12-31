// @vitest-environment jsdom
import { createRef, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { catalog, type PageDocument } from '@qodalis/site-engine';
import BlockLibrary from '../BlockLibrary';
import { flatten } from '../model';
import { box, docOf, leaf } from '../testing';
import Canvas, { type CanvasActions, type CanvasApi } from './Canvas';
import type { Rect } from './geometry';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const r = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height });
/** hero h; section s (columns c (a, b), text t); text z. */
const sample = (): PageDocument => docOf(leaf('h', 'hero'), box('s', 'section', [box('c', 'columns', [leaf('a'), leaf('b')]), leaf('t')]), leaf('z'));
const HTML =
  '<div data-block-id="h"><h1 id="h1">Hero</h1></div>' +
  '<div data-block-id="s"><div data-block-id="c"><p data-block-id="a" id="pa">A</p><p data-block-id="b">B</p></div><p data-block-id="t" id="pt">T</p></div>' +
  '<p data-block-id="z">Z</p>';
const RECTS: Record<string, Rect> = {
  h: r(0, 0, 800, 100), s: r(0, 100, 800, 400), c: r(0, 100, 800, 200), a: r(0, 100, 400, 200), b: r(400, 100, 400, 200), t: r(0, 300, 800, 200), z: r(0, 500, 800, 100),
};

function mockActions() {
  return {
    select: vi.fn(), selectPage: vi.fn(), edit: vi.fn(), remove: vi.fn(), duplicate: vi.fn(), moveBy: vi.fn(), toggleHide: vi.fn(), copy: vi.fn(), paste: vi.fn(), drop: vi.fn(), addAt: vi.fn(), setSettings: vi.fn(),
  } satisfies CanvasActions;
}

interface Options {
  doc?: PageDocument;
  html?: string;
  rects?: Record<string, Rect>;
  selectedId?: string | null;
  readOnly?: boolean;
  canPaste?: boolean;
  pageKind?: 'page' | 'item';
  scale?: number;
  hoveredId?: string | null;
  onHover?: (id: string | null) => void;
  scriptPacks?: ReadonlySet<string>;
  catalog?: typeof catalog;
}

/** The canvas over a real jsdom iframe whose document is filled and whose elements report fixed rectangles. */
function mount(options: Options = {}) {
  const actions = mockActions();
  const frame = createRef<HTMLIFrameElement>();
  const apiRef = { current: null as CanvasApi | null };
  const doc = options.doc ?? sample();
  const ui = (frameDoc: Document | null, extra: Partial<Options> = {}, outer?: (node: ReactNode) => ReactNode) => {
    const o = { ...options, ...extra };
    const node = (
      <Canvas
        frame={frame}
        frameDoc={frameDoc}
        scale={o.scale}
        hoveredId={o.hoveredId}
        onHover={o.onHover}
        page={o.doc ?? doc}
        catalog={o.catalog ?? catalog}
        scriptPacks={o.scriptPacks}
        rows={flatten(o.doc ?? doc)}
        selectedId={o.selectedId ?? null}
        scrollToSelected={false}
        pageKind={o.pageKind ?? 'page'}
        readOnly={!!o.readOnly}
        canPaste={!!o.canPaste}
        actions={actions}
        apiRef={apiRef}
      >
        <iframe ref={frame} title="frame" />
      </Canvas>
    );
    return outer ? outer(node) : node;
  };
  const view = render(ui(null));
  const iframe = frame.current!;
  iframe.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;
  const fdoc = iframe.contentDocument!;
  fdoc.body.innerHTML = options.html ?? HTML;
  const rects = options.rects ?? RECTS;
  fdoc.querySelectorAll('[data-block-id]').forEach(el => {
    const rect = rects[el.getAttribute('data-block-id')!];
    if (rect) el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }) as DOMRect;
  });
  act(() => view.rerender(ui(fdoc)));
  return {
    actions, apiRef, fdoc, iframe, view,
    again: (extra: Partial<Options>) => act(() => view.rerender(ui(fdoc, extra))),
    withParent: (outer: (node: ReactNode) => ReactNode) => act(() => view.rerender(ui(fdoc, {}, outer))),
  };
}

const el = (fdoc: Document, id: string) => fdoc.querySelector(`[data-block-id="${id}"]`)!;
const ptr = (target: EventTarget, type: string, x: number, y: number, init: MouseEventInit = {}) =>
  act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init })));
const click = (target: Element, x = 10, y = 10) => ptr(target, 'click', x, y);
const move = (fdoc: Document, id: string, x: number, y: number) => ptr(el(fdoc, id), 'pointermove', x, y);
const bar = () => screen.getByRole('toolbar', { name: 'Actions for the selected block' });
const barButton = (name: string) => within(bar()).getByRole('button', { name });
const canvas = () => screen.getByRole('group', { name: 'Page canvas' });
const key = (init: KeyboardEventInit, target: Element = canvas()) => fireEvent.keyDown(target, init);

describe('the lightning on a button that starts an action', () => {
  const html = '<div data-block-id="h"><h1>Hero</h1><form class="qs-action" method="post" action="/api/qd/site/public/sites/s1/actions/a1"><button class="qs-btn" data-block-id="btn" type="submit">Call me</button></form><a class="qs-btn" href="/x">Plain</a></div>';
  const rects = { h: r(0, 0, 800, 300), btn: r(100, 200, 120, 40) };
  const withAction = (id: string) => ({ version: 1 as const, blocks: [{ id: 'h', type: 'hero', settings: { title: 'Hello', primaryLink: { type: 'action', actionId: id } } }] }) as PageDocument;

  it('is drawn at the top right corner of the button, over the page', () => {
    mount({ doc: withAction('a1'), html, rects });
    const marks = screen.getAllByTestId('canvas-action-mark');
    expect(marks).toHaveLength(1);
    expect(marks[0].getAttribute('data-block')).toBe('h');
    // the button spans x 100..220, y 200..240: the 20 px badge is centred on its top right corner
    expect(marks[0].style.left).toBe('210px');
    expect(marks[0].style.top).toBe('190px');
    expect(marks[0].style.width).toBe('20px');
    expect(marks[0].className).toContain('bg-warning');
  });

  it('is not drawn for a button of another action, a plain link, or a block without an action', () => {
    mount({ doc: withAction('other'), html, rects });
    expect(screen.queryByTestId('canvas-action-mark')).toBeNull();
    cleanup();
    mount({ doc: docOf(leaf('h', 'hero')), html, rects });
    expect(screen.queryByTestId('canvas-action-mark')).toBeNull();
  });
});

describe('a button that names no action yet', () => {
  const html = '<div data-block-id="h"><h1>Hero</h1><button class="qs-btn qs-btn-primary" type="button" disabled data-block-id="dis">Call me</button></div>';
  const rects = { h: r(0, 0, 800, 300), dis: r(100, 200, 120, 40) };
  const doc = { version: 1 as const, blocks: [{ id: 'h', type: 'hero', settings: { title: 'Hello', primaryLink: { type: 'action', placeholder: 'Call me' } } }] } as PageDocument;

  it('is outlined with a dashed border and a small "no action yet" marker, over the page', () => {
    mount({ doc, html, rects });
    const box = screen.getByTestId('canvas-no-action');
    expect(box.style.left).toBe('97px');
    expect(box.style.top).toBe('197px');
    expect(box.style.width).toBe('126px');
    expect(box.textContent).toBe('no action yet');
  });

  it('is not marked for a block without a placeholder action link', () => {
    mount({ doc: docOf(leaf('h', 'hero')), html, rects });
    expect(screen.queryByTestId('canvas-no-action')).toBeNull();
  });
});

describe('a block of a plugin that fills in with a script on the live page', () => {
  const pack = { ...catalog.blocks.find(b => b.type === 'text')!, type: 'weather:forecast', source: { kind: 'pack' as const, id: 'weather' } };
  const withPack = { ...catalog, blocks: [...catalog.blocks, pack] };
  const doc = docOf(leaf('h', 'hero'), leaf('w', 'weather:forecast'));
  const html = '<div data-block-id="h">H</div><div data-block-id="w">template</div>';
  const rects = { h: r(0, 0, 800, 100), w: r(0, 100, 800, 200) };

  it('says so on the block, from the overlay, for a pack that has scripts', () => {
    mount({ doc, html, rects, catalog: withPack, scriptPacks: new Set(['weather']) });
    const note = screen.getByTestId('canvas-fills-live');
    expect(note.getAttribute('data-block')).toBe('w');
    expect(note.textContent).toBe('fills in on the live page');
    expect(note.style.top).toBe('278px');
  });

  it('says nothing for a pack without scripts, for other blocks, or when no pack is known', () => {
    mount({ doc, html, rects, catalog: withPack, scriptPacks: new Set(['other']) });
    expect(screen.queryByTestId('canvas-fills-live')).toBeNull();
    cleanup();
    mount({ doc, html, rects, catalog: withPack });
    expect(screen.queryByTestId('canvas-fills-live')).toBeNull();
  });
});

describe('hover', () => {
  it('shows an outline and a chip with the translated type of the block under the pointer', () => {
    const { fdoc } = mount();
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    move(fdoc, 'a', 100, 150);
    expect(screen.getByTestId('canvas-hover-chip').textContent).toBe('Rich text');
    const outline = screen.getByTestId('canvas-hover');
    expect(outline.style.left).toBe('0px');
    expect(outline.style.width).toBe('400px');
    expect(outline.style.height).toBe('200px');
    // the chip sits above the block (flipped inside it at the very top)
    expect(screen.getByTestId('canvas-hover-chip').style.top).toBe('80px');
    move(fdoc, 'h', 10, 10);
    expect(screen.getByTestId('canvas-hover-chip').textContent).toBe('Hero');
    expect(screen.getByTestId('canvas-hover-chip').style.top).toBe('4px');
  });

  it('is cleared when the pointer leaves the page and does not repeat the selected block', () => {
    const { fdoc, again } = mount();
    move(fdoc, 'z', 10, 550);
    expect(screen.getByTestId('canvas-hover-chip')).toBeTruthy();
    act(() => void fdoc.documentElement.dispatchEvent(new MouseEvent('pointerleave')));
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    again({ selectedId: 'z' });
    move(fdoc, 'z', 10, 550);
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    expect(screen.getByTestId('canvas-selection')).toBeTruthy();
  });

  it('puts nothing into the page but the cursor rule', () => {
    const { fdoc } = mount({ selectedId: 'a' });
    move(fdoc, 'b', 450, 150);
    expect(fdoc.querySelectorAll('style').length).toBe(1);
    expect(fdoc.querySelector('[data-testid]')).toBeNull();
  });
});

describe('selection', () => {
  it('draws the outline at the block, announces it and names its path in the tag', () => {
    mount({ selectedId: 'a' });
    const outline = screen.getByTestId('canvas-selection');
    expect([outline.style.left, outline.style.top, outline.style.width, outline.style.height]).toEqual(['0px', '100px', '400px', '200px']);
    expect(screen.getByTestId('canvas-live').textContent).toBe('Selected: Rich text');
    // the breadcrumb is not in the toolbar: it is the name and tooltip of the tag
    expect(screen.queryByRole('navigation', { name: 'Block path' })).toBeNull();
    expect(screen.getByTestId('canvas-selection-tag').getAttribute('aria-label')).toBe('Page › Section › Columns › Rich text');
  });

  it('draws nothing when no block is selected and the toolbar flips inside a block at the top edge', () => {
    const { again } = mount();
    expect(screen.queryByTestId('canvas-selection')).toBeNull();
    expect(screen.queryByRole('toolbar')).toBeNull();
    again({ selectedId: 'h' });
    expect(bar().getAttribute('data-placement')).toBe('inside');
    // the block above touches z: no room above it, the bar sits inside its top edge, 4 px in from the top and right edges
    again({ selectedId: 'z' });
    expect(bar().getAttribute('data-placement')).toBe('inside');
    expect(bar().style.right).toBe('4px');
    expect(bar().style.top).toBe('504px');
  });

  it('goes above a block when the free space above it holds the bar, right aligned with the block', () => {
    mount({ selectedId: 'z', rects: { ...RECTS, z: r(0, 560, 800, 100) } });
    expect(bar().getAttribute('data-placement')).toBe('above');
    expect(bar().style.right).toBe('0px');
    expect(bar().style.top).toBe('522px');
  });

  it('selects the parent from the toolbar', () => {
    const { actions } = mount({ selectedId: 'a' });
    fireEvent.click(barButton('Select parent'));
    expect(actions.select).toHaveBeenLastCalledWith('c');
  });

  it('selects the page as the parent of a top-level block', () => {
    const { actions } = mount({ selectedId: 'z' });
    fireEvent.click(barButton('Select parent'));
    expect(actions.selectPage).toHaveBeenCalledTimes(1);
  });

  it('calls the editor actions from the toolbar buttons', () => {
    const { actions } = mount({ selectedId: 't' });
    fireEvent.click(barButton('Move up'));
    expect(actions.moveBy).toHaveBeenLastCalledWith('t', -1);
    // t is the last child of s
    expect((barButton('Move down') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(barButton('Duplicate'));
    expect(actions.duplicate).toHaveBeenCalledWith('t');
    fireEvent.click(barButton('Delete'));
    expect(actions.remove).toHaveBeenCalledWith('t');
    expect(document.activeElement).toBe(canvas());
  });

  it('disables Move up on the first block', () => {
    mount({ selectedId: 'h' });
    expect((barButton('Move up') as HTMLButtonElement).disabled).toBe(true);
    expect((barButton('Move down') as HTMLButtonElement).disabled).toBe(false);
  });

  it('gives every toolbar control a label and a tooltip, and keeps them focusable buttons', () => {
    mount({ selectedId: 't' });
    for (const button of within(bar()).getAllByRole('button')) {
      expect(button.getAttribute('aria-label') ?? button.textContent).toBeTruthy();
    }
    for (const name of ['Move up', 'Move down', 'Duplicate', 'Delete', 'Add block after', 'Select parent']) {
      expect(barButton(name).getAttribute('aria-label')).toBe(name);
      expect((barButton(name) as HTMLButtonElement).tabIndex).toBe(0);
    }
    // the tooltip is the kit's: it opens with the keyboard focus
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => barButton('Duplicate').focus());
    expect(screen.getByRole('tooltip').textContent).toBe('Duplicate');
  });

  it('is one line of icon buttons at least 28 px square, the drag handle last', () => {
    mount({ selectedId: 't' });
    expect(bar().className).toContain('flex-nowrap');
    expect(bar().className).toContain('whitespace-nowrap');
    const buttons = within(bar()).getAllByRole('button').filter(b => !b.closest('nav'));
    expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual(['Select parent', 'Move up', 'Move down', 'Duplicate', 'Add block after', 'Delete', 'Drag to move']);
    for (const b of buttons) expect(b.className).toContain('h-7 w-7');
  });

  it('is always the compact bar, with no breadcrumb and no hint, on a narrow block as on a wide one; the tag is the icon only on a narrow block', () => {
    mount({ selectedId: 'z', rects: { ...RECTS, z: r(0, 500, 300, 100) } });
    expect(screen.queryByRole('navigation', { name: 'Block path' })).toBeNull();
    expect(screen.queryByTestId('canvas-inplace-hint')).toBeNull();
    expect(screen.getByTestId('canvas-live').textContent).toBe('Selected: Rich text');
    expect(within(bar()).getAllByRole('button')).toHaveLength(7);
    expect(screen.getByTestId('canvas-selection-tag').textContent).toBe('');
  });

  it('names the block in the tag of the outline on a wide block, with the path as its tooltip', () => {
    mount({ selectedId: 't' });
    expect(screen.queryByRole('navigation', { name: 'Block path' })).toBeNull();
    const tag = screen.getByTestId('canvas-selection-tag');
    expect(tag.textContent).toBe('Rich text');
    expect(tag.getAttribute('title')).toBe('Page › Section › Rich text');
    expect(tag.className).toContain('bg-primary');
    expect(tag.querySelector('svg[data-icon]')).toBeTruthy();
  });

  it('puts the bar below a block lower than 56 px, inside the stage', () => {
    mount({ selectedId: 'z', rects: { ...RECTS, z: r(0, 500, 800, 30) } });
    expect(bar().getAttribute('data-placement')).toBe('below');
    expect(bar().style.top).toBe('534px');
  });

  it('draws the selection solid and 2 px, the hover dashed and 1 px, so they cannot be mistaken', () => {
    const { fdoc, again } = mount({ selectedId: 'h' });
    move(fdoc, 'z', 10, 550);
    const hover = screen.getByTestId('canvas-hover');
    const sel = screen.getByTestId('canvas-selection');
    expect(sel.className).toContain('border-2');
    expect(sel.className).toContain('border-solid');
    expect(sel.className).not.toContain('border-dashed');
    expect(hover.className).toContain('border-dashed');
    expect(hover.className).toContain('border ');
    expect(hover.className).not.toContain('border-2');
    const chip = screen.getByTestId('canvas-hover-chip');
    expect(chip.querySelector('svg[data-icon]')).toBeTruthy();
    expect(chip.className).not.toContain('bg-primary');
    expect(screen.getByTestId('canvas-selection-tag').className).toContain('bg-primary');
    again({});
  });

  it('shows only Select parent to a viewer who cannot edit', () => {
    mount({ selectedId: 'a', readOnly: true });
    expect(within(bar()).getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Select parent']);
    expect(screen.queryByTestId('canvas-drag-handle')).toBeNull();
  });
});

describe('clicking in the frame', () => {
  it('selects the innermost block under the click and stops the click', () => {
    const { actions, fdoc } = mount();
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 150 });
    act(() => void fdoc.getElementById('pa')!.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(actions.select).toHaveBeenCalledWith('a');
  });

  it('selects the parent when the clicked block is already selected', () => {
    const { actions, fdoc } = mount({ selectedId: 'a' });
    click(fdoc.getElementById('pa')!, 10, 150);
    expect(actions.select).toHaveBeenCalledWith('c');
  });

  it('walks up the chain with repeated clicks at the same spot', () => {
    const { actions, fdoc, again } = mount();
    const spot = fdoc.getElementById('pa')!;
    click(spot, 10, 150);
    expect(actions.select).toHaveBeenLastCalledWith('a');
    again({ selectedId: 'a' });
    click(spot, 10, 150);
    expect(actions.select).toHaveBeenLastCalledWith('c');
    again({ selectedId: 'c' });
    click(spot, 11, 150);
    expect(actions.select).toHaveBeenLastCalledWith('s');
  });

  it('keeps a selected top-level block selected and ignores clicks outside the blocks', () => {
    const { actions, fdoc } = mount({ selectedId: 'h' });
    click(fdoc.getElementById('h1')!);
    expect(actions.select).not.toHaveBeenCalled();
    click(fdoc.body);
    expect(actions.select).not.toHaveBeenCalled();
  });
});

describe('keyboard', () => {
  it('moves the selection with the arrow keys in document order', () => {
    const { actions } = mount({ selectedId: 'h' });
    key({ key: 'ArrowDown' });
    expect(actions.select).toHaveBeenLastCalledWith('s');
    expect(actions.select).toHaveBeenCalledTimes(1);
  });

  it('goes to the parent with Left and the first child with Right', () => {
    const { actions, again } = mount({ selectedId: 'a' });
    key({ key: 'ArrowLeft' });
    expect(actions.select).toHaveBeenLastCalledWith('c');
    again({ selectedId: 's' });
    key({ key: 'ArrowRight' });
    expect(actions.select).toHaveBeenLastCalledWith('c');
    again({ selectedId: 'b' });
    key({ key: 'ArrowUp' });
    expect(actions.select).toHaveBeenLastCalledWith('a');
  });

  it('removes with Delete or Backspace, duplicates with Ctrl+D, copies with Ctrl+C, pastes with Ctrl+V, opens the form with Enter', () => {
    const { actions } = mount({ selectedId: 't' });
    key({ key: 'Delete' });
    expect(actions.remove).toHaveBeenCalledWith('t');
    key({ key: 'Backspace' });
    expect(actions.remove).toHaveBeenCalledTimes(2);
    key({ key: 'd', ctrlKey: true });
    expect(actions.duplicate).toHaveBeenCalledWith('t');
    key({ key: 'D', metaKey: true });
    expect(actions.duplicate).toHaveBeenCalledTimes(2);
    key({ key: 'c', ctrlKey: true });
    expect(actions.copy).toHaveBeenCalledWith('t');
    key({ key: 'v', ctrlKey: true });
    expect(actions.paste).toHaveBeenCalledTimes(1);
    key({ key: 'Enter' });
    expect(actions.edit).toHaveBeenCalledWith('t');
  });

  it('moves the block with Alt+Arrow', () => {
    const { actions } = mount({ selectedId: 't' });
    key({ key: 'ArrowUp', altKey: true });
    expect(actions.moveBy).toHaveBeenCalledWith('t', -1);
    expect(actions.select).not.toHaveBeenCalled();
  });

  it('only copies for a viewer who cannot edit', () => {
    const { actions } = mount({ selectedId: 't', readOnly: true });
    key({ key: 'Delete' });
    key({ key: 'd', ctrlKey: true });
    key({ key: 'v', ctrlKey: true });
    key({ key: 'ArrowUp', altKey: true });
    expect([actions.remove, actions.duplicate, actions.paste, actions.moveBy].every(f => f.mock.calls.length === 0)).toBe(true);
    key({ key: 'c', ctrlKey: true });
    expect(actions.copy).toHaveBeenCalledWith('t');
    key({ key: 'ArrowUp' });
    expect(actions.select).toHaveBeenCalledWith('b');
  });

  it('lets undo and redo bubble to the editor and does nothing for them itself', () => {
    const seen = vi.fn();
    const { actions, withParent } = mount({ selectedId: 't' });
    withParent(node => <div onKeyDown={e => seen(e.key, e.ctrlKey, e.shiftKey)}>{node}</div>);
    key({ key: 'z', ctrlKey: true });
    key({ key: 'z', ctrlKey: true, shiftKey: true });
    expect(seen).toHaveBeenCalledWith('z', true, false);
    expect(seen).toHaveBeenCalledWith('z', true, true);
    expect(Object.values(actions).every(f => f.mock.calls.length === 0)).toBe(true);
  });

  it('forwards keys pressed inside the frame to the canvas, and reports a handled key as handled', () => {
    const { actions, fdoc } = mount({ selectedId: 't' });
    const event = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void fdoc.getElementById('pt')!.dispatchEvent(event));
    expect(actions.duplicate).toHaveBeenCalledWith('t');
    expect(event.defaultPrevented).toBe(true);
    act(() => void fdoc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })));
    expect(actions.remove).toHaveBeenCalledWith('t');
  });

  it('passes a key the canvas does not use on to the editor (Ctrl+S inside the frame)', () => {
    const seen = vi.fn();
    const { fdoc, withParent } = mount({ selectedId: 't' });
    withParent(node => <div onKeyDown={e => seen(e.key, e.ctrlKey)}>{node}</div>);
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void fdoc.body.dispatchEvent(event));
    expect(seen).toHaveBeenCalledWith('s', true);
  });

  it('does not take the keys of the page\'s own fields', () => {
    const { actions, fdoc } = mount({ selectedId: 't', html: '<p data-block-id="t"><input id="f" /></p>' });
    act(() => void fdoc.getElementById('f')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })));
    expect(actions.remove).not.toHaveBeenCalled();
  });

  it('is a labelled, focusable group', () => {
    mount();
    expect(canvas().tabIndex).toBe(0);
    expect(canvas().getAttribute('role')).toBe('group');
  });

  it('closes the open overlays with Escape', () => {
    const { fdoc } = mount({ selectedId: 't' });
    move(fdoc, 'z', 10, 550);
    expect(screen.getByTestId('canvas-hover')).toBeTruthy();
    key({ key: 'Escape' });
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
  });
});

describe('the block picker', () => {
  const openAfter = () => fireEvent.click(barButton('Add block after'));
  const picker = () => screen.getByRole('dialog', { name: 'Add a block' });

  it('opens from the toolbar, searches, and inserts the block after the selected one', () => {
    const { actions } = mount({ selectedId: 'c' });
    openAfter();
    const search = within(picker()).getByRole('combobox', { name: 'Search blocks' });
    expect(document.activeElement).toBe(search);
    expect(within(picker()).getAllByRole('group').map(g => g.getAttribute('aria-label'))).toEqual(['Layout', 'Content', 'Media', 'Marketing', 'Form']);
    fireEvent.change(search, { target: { value: 'hero' } });
    expect(within(picker()).getAllByRole('option')).toHaveLength(1);
    expect(within(picker()).getByRole('option').textContent).toContain('The big opening of a page');
    fireEvent.click(within(picker()).getByRole('option'));
    expect(actions.addAt).toHaveBeenCalledWith('hero', { parentId: 's', index: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(canvas());
  });

  it('is keyboard navigable: arrows, Enter, Escape', () => {
    const { actions } = mount({ selectedId: 'z' });
    openAfter();
    const search = within(picker()).getByRole('combobox');
    const first = within(picker()).getAllByRole('option')[0];
    expect(search.getAttribute('aria-activedescendant')).toBe(first.id);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const second = within(picker()).getAllByRole('option')[1];
    expect(search.getAttribute('aria-activedescendant')).toBe(second.id);
    expect(second.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    expect(search.getAttribute('aria-activedescendant')).toBe(first.id);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(actions.addAt).toHaveBeenCalledWith(second.dataset.type, { parentId: null, index: 3 });
    openAfter();
    fireEvent.keyDown(within(picker()).getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.addAt).toHaveBeenCalledTimes(1);
  });

  it('disables a block that cannot go there, with the reason, and skips it with the arrows', () => {
    const { actions } = mount({ selectedId: 'c' });
    openAfter();
    const section = within(picker()).getByRole('option', { name: /Section/ });
    expect(section.getAttribute('aria-disabled')).toBe('true');
    expect(section.getAttribute('title')).toBe('Section cannot go there. Select another block or a container that accepts it.');
    fireEvent.click(section);
    expect(actions.addAt).not.toHaveBeenCalled();
    fireEvent.keyDown(within(picker()).getByRole('combobox'), { key: 'Enter' });
    expect(actions.addAt.mock.calls[0][0]).not.toBe('section');
  });

  it('offers the blocks of item pages only on an item page', () => {
    mount({ selectedId: 'z' });
    openAfter();
    expect(within(picker()).queryByRole('option', { name: /Data text/ })).toBeNull();
    cleanup();
    mount({ selectedId: 'z', pageKind: 'item' });
    openAfter();
    expect(within(picker()).getByRole('option', { name: /Data text/ })).toBeTruthy();
  });

  it('says so when nothing matches and closes on a click outside', () => {
    mount({ selectedId: 'z' });
    openAfter();
    fireEvent.change(within(picker()).getByRole('combobox'), { target: { value: 'zzzz' } });
    expect(within(picker()).getByText('No block matches.')).toBeTruthy();
    fireEvent.pointerDown(document.body);
    ptr(document.body, 'pointerdown', 1, 1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is offered at the end of an empty page', () => {
    const { actions } = mount({ doc: docOf(), html: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a block to the page' }));
    fireEvent.click(within(picker()).getByRole('option', { name: /Hero/ }));
    expect(actions.addAt).toHaveBeenCalledWith('hero', { parentId: null });
  });
});

describe('the "+" handles', () => {
  it('shows near the gap between two blocks and opens the picker there', () => {
    const { actions, fdoc } = mount();
    expect(screen.queryByTestId('canvas-insert')).toBeNull();
    // 3 px under the hero: between the hero and the section
    move(fdoc, 'h', 300, 97);
    const gap = screen.getByTestId('canvas-gap');
    expect(gap.style.top).toBe('99px');
    fireEvent.click(screen.getByRole('button', { name: 'Add block here' }));
    expect(screen.queryByTestId('canvas-insert')).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('option', { name: /Hero/ }));
    expect(actions.addAt).toHaveBeenCalledWith('hero', { parentId: null, index: 1 });
  });

  it('shows at the end of the page and inside a container', () => {
    const { fdoc } = mount();
    move(fdoc, 'z', 300, 597);
    expect(screen.getByTestId('canvas-gap').style.top).toBe('599px');
    move(fdoc, 't', 300, 497);
    expect(screen.getByTestId('canvas-gap').style.top).toBe('499px');
  });

  it('goes away when the pointer leaves for a while, and never shows to a viewer who cannot edit', () => {
    vi.useFakeTimers();
    const { fdoc } = mount();
    move(fdoc, 'h', 300, 97);
    expect(screen.getByTestId('canvas-gap')).toBeTruthy();
    act(() => void fdoc.documentElement.dispatchEvent(new MouseEvent('pointerleave')));
    expect(screen.getByTestId('canvas-gap')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(400));
    expect(screen.queryByTestId('canvas-gap')).toBeNull();
    cleanup();
    const ro = mount({ readOnly: true });
    move(ro.fdoc, 'h', 300, 97);
    expect(screen.queryByTestId('canvas-gap')).toBeNull();
  });
});

describe('the context menu', () => {
  const rightClick = (fdoc: Document, id: string, x = 10, y = 150) => ptr(el(fdoc, id), 'contextmenu', x, y);
  const names = () => within(screen.getByRole('menu', { name: 'Block menu' })).getAllByRole('menuitem').map(i => i.textContent);

  it('opens on a right click, selects the block and lists the actions', () => {
    const { actions, fdoc } = mount({ canPaste: true });
    rightClick(fdoc, 'a');
    expect(actions.select).toHaveBeenCalledWith('a');
    expect(names()).toEqual(['Edit', 'Copy', 'Paste', 'Duplicate', 'Move up', 'Move down', 'Select parent', 'Add block after', 'Hide on Mobile', 'Hide on Tablet', 'Hide on Desktop', 'Delete']);
  });

  it('runs the chosen action on the block it was opened for', () => {
    const { actions, fdoc } = mount({ canPaste: true });
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(actions.duplicate).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('menu')).toBeNull();
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide on Tablet' }));
    expect(actions.toggleHide).toHaveBeenCalledWith('b', 'tablet');
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }));
    expect(actions.moveBy).toHaveBeenCalledWith('b', -1);
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));
    expect(actions.copy).toHaveBeenCalledWith('b');
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Paste' }));
    expect(actions.paste).toHaveBeenCalledTimes(1);
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(actions.edit).toHaveBeenCalledWith('b');
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Select parent' }));
    expect(actions.select).toHaveBeenLastCalledWith('c');
    rightClick(fdoc, 'b', 500, 150);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(actions.remove).toHaveBeenCalledWith('b');
  });

  it('Add block after opens the picker, and Show on replaces Hide on for a hidden device', () => {
    const doc = docOf(leaf('x'), { ...leaf('y'), hideOn: ['mobile'] });
    const { actions, fdoc } = mount({ doc, html: '<p data-block-id="x">x</p><p data-block-id="y">y</p>', rects: { x: r(0, 0, 800, 100), y: r(0, 100, 800, 100) } });
    rightClick(fdoc, 'y');
    expect(screen.getByRole('menuitem', { name: 'Show on Mobile' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add block after' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('option', { name: /Hero/ }));
    expect(actions.addAt).toHaveBeenCalledWith('hero', { parentId: null, index: 2 });
  });

  it('disables Paste with nothing copied and Move up on the first block', () => {
    const { fdoc } = mount();
    rightClick(fdoc, 'h', 10, 50);
    expect(screen.getByRole('menuitem', { name: 'Paste' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Move up' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Move down' }).getAttribute('aria-disabled')).toBeNull();
  });

  it('opens with Shift+F10 and the ContextMenu key on the selected block, and closes with Escape', () => {
    mount({ selectedId: 't' });
    key({ key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu', { name: 'Block menu' })).toBeTruthy();
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    key({ key: 'ContextMenu' });
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('is short for a viewer who cannot edit', () => {
    const { fdoc } = mount({ readOnly: true });
    rightClick(fdoc, 'a');
    expect(names()).toEqual(['Edit', 'Copy', 'Select parent']);
  });
});

describe('dragging on the canvas', () => {
  const handle = () => screen.getByTestId('canvas-drag-handle');
  const winMove = (x: number, y: number) => fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));
  const winUp = (x = 0, y = 0) => fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: x, clientY: y }));
  const startDrag = () => fireEvent(handle(), new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 700, clientY: 20 }));

  it('does not start before 4 px of movement and a plain click on the handle changes nothing', () => {
    const { actions } = mount({ selectedId: 'h' });
    startDrag();
    winMove(702, 21);
    expect(screen.queryByTestId('canvas-ghost')).toBeNull();
    winUp(702, 21);
    expect(actions.drop).not.toHaveBeenCalled();
  });

  it('shows a ghost and a line after the block it would follow, then drops with the editor\'s plan', () => {
    const { actions } = mount({ selectedId: 'h' });
    startDrag();
    winMove(100, 590);
    expect(screen.getByTestId('canvas-ghost').textContent).toBe('Moving Hero');
    const line = screen.getByTestId('canvas-drop');
    expect(line.getAttribute('data-valid')).toBe('true');
    expect(line.style.top).toBe('599px');
    expect(screen.getByTestId('canvas-catcher')).toBeTruthy();
    winUp(100, 590);
    expect(actions.drop).toHaveBeenCalledTimes(1);
    const [id, plan] = actions.drop.mock.calls[0];
    expect(id).toBe('h');
    expect(plan).toMatchObject({ valid: true, zone: 'after', overId: 'z', target: { parentId: null, index: 2 } });
    expect(screen.queryByTestId('canvas-ghost')).toBeNull();
  });

  it('puts the line before a block in the upper half and shows where inside a container it goes', () => {
    const { actions } = mount({ selectedId: 'z' });
    fireEvent(screen.getByTestId('canvas-drag-handle'), new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 700, clientY: 520 }));
    winMove(100, 20);
    expect(screen.getByTestId('canvas-drop').style.top).toBe('-1px');
    winMove(100, 380);
    // over the section's text: the nearest line is between the columns and the text
    expect(screen.getByTestId('canvas-drop').style.top).toBe('299px');
    winUp(100, 380);
    expect(actions.drop.mock.calls[0][1]).toMatchObject({ valid: true, target: { parentId: 's', index: 1 } });
  });

  it('highlights an empty container as the target', () => {
    const doc = docOf(leaf('x'), box('s', 'section'));
    const { actions } = mount({
      doc, selectedId: 'x', html: '<p data-block-id="x">x</p><div data-block-id="s"></div>', rects: { x: r(0, 0, 800, 100), s: r(0, 100, 800, 120) },
    });
    startDrag();
    winMove(100, 150);
    const target = screen.getByTestId('canvas-drop');
    expect([target.style.top, target.style.height]).toEqual(['100px', '120px']);
    winUp(100, 150);
    expect(actions.drop.mock.calls[0][1]).toMatchObject({ zone: 'inside', target: { parentId: 's' } });
  });

  it('cancels with Escape without changing anything', () => {
    const { actions } = mount({ selectedId: 'h' });
    startDrag();
    winMove(100, 590);
    expect(screen.getByTestId('canvas-ghost')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('canvas-ghost')).toBeNull();
    winUp(100, 590);
    expect(actions.drop).not.toHaveBeenCalled();
  });

  it('does nothing when released outside the page, or where the block already is', () => {
    const { actions } = mount({ selectedId: 'h' });
    startDrag();
    winMove(100, 590);
    winUp(900, 590);
    expect(actions.drop).not.toHaveBeenCalled();
    startDrag();
    winMove(100, 40);
    winUp(100, 40);
    expect(actions.drop).not.toHaveBeenCalled();
  });

  it('starts from a press on the selected block in the frame, but not on another block', () => {
    const { actions, fdoc } = mount({ selectedId: 'z' });
    ptr(el(fdoc, 't'), 'pointerdown', 10, 350, { button: 0 });
    ptr(fdoc, 'pointermove', 100, 20);
    expect(screen.queryByTestId('canvas-ghost')).toBeNull();
    ptr(el(fdoc, 'z'), 'pointerdown', 10, 550, { button: 0 });
    ptr(fdoc, 'pointermove', 12, 551);
    expect(screen.queryByTestId('canvas-ghost')).toBeNull();
    ptr(fdoc, 'pointermove', 100, 20);
    expect(screen.getByTestId('canvas-ghost').textContent).toBe('Moving Rich text');
    ptr(fdoc, 'pointerup', 100, 20);
    expect(actions.drop.mock.calls[0][1]).toMatchObject({ target: { parentId: null, index: 0 } });
  });

  it('does not select the block under the pointer on the click that follows a drag', () => {
    vi.useFakeTimers();
    const { actions, fdoc } = mount({ selectedId: 'z' });
    ptr(el(fdoc, 'z'), 'pointerdown', 10, 550, { button: 0 });
    ptr(fdoc, 'pointermove', 100, 20);
    ptr(fdoc, 'pointerup', 100, 20);
    click(el(fdoc, 'h'), 100, 20);
    expect(actions.select).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(5));
    click(el(fdoc, 'h'), 100, 20);
    expect(actions.select).toHaveBeenCalledWith('h');
  });

  it('shows an invalid line, with the reason, where a new block cannot go, and drops nothing there', () => {
    const full = docOf(...Array.from({ length: 300 }, (_, i) => leaf(`b${i}`)));
    const html = '<p data-block-id="b0">0</p><p data-block-id="b1">1</p>';
    const { actions, apiRef } = mount({ doc: full, html, rects: { b0: r(0, 0, 800, 100), b1: r(0, 100, 800, 100) } });
    act(() => apiRef.current!.startLibraryDrag('hero', 100, 50));
    winMove(100, 60);
    expect(screen.getByTestId('canvas-drop').getAttribute('data-valid')).toBe('false');
    expect(screen.getByTestId('canvas-ghost').textContent).toContain('Moving Hero · ');
    winUp(100, 60);
    expect(actions.addAt).not.toHaveBeenCalled();
    expect(actions.drop).not.toHaveBeenCalled();
  });

  it('scrolls the frame near its bottom edge while dragging', () => {
    vi.useFakeTimers();
    const { actions, fdoc } = mount({ selectedId: 'h' });
    const scrollBy = vi.fn();
    (fdoc.defaultView as unknown as { scrollBy: unknown }).scrollBy = scrollBy;
    startDrag();
    winMove(100, 598);
    act(() => void vi.advanceTimersByTime(50));
    expect(scrollBy).toHaveBeenCalled();
    expect(scrollBy.mock.calls[0][1]).toBeGreaterThan(0);
    winMove(100, 300);
    scrollBy.mockClear();
    act(() => void vi.advanceTimersByTime(50));
    expect(scrollBy).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(actions.drop).not.toHaveBeenCalled();
  });
});

describe('dragging a block from the library', () => {
  const winUp = (x: number, y: number) => fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: x, clientY: y }));

  it('drops a new block at the indicator', () => {
    const { actions, apiRef } = mount();
    act(() => apiRef.current!.startLibraryDrag('hero', 100, 120));
    expect(screen.getByTestId('canvas-ghost').textContent).toBe('Moving Hero');
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 100, clientY: 590 }));
    winUp(100, 590);
    expect(actions.addAt).toHaveBeenCalledWith('hero', { parentId: null, index: 3 });
  });

  it('drops into a container and falls back where the container refuses the block', () => {
    const { actions, apiRef } = mount();
    act(() => apiRef.current!.startLibraryDrag('hero', 100, 380));
    winUp(100, 380);
    expect(actions.addAt).toHaveBeenLastCalledWith('hero', { parentId: 's', index: 1 });
    act(() => apiRef.current!.startLibraryDrag('section', 100, 380));
    winUp(100, 380);
    // a section does not go into a section: the nearest line of the page's top level
    expect(actions.addAt).toHaveBeenLastCalledWith('section', { parentId: null, index: 2 });
  });

  it('follows the pointer over the frame document as well, and cancels with Escape', () => {
    const { actions, apiRef, fdoc } = mount();
    act(() => apiRef.current!.startLibraryDrag('hero', 100, 20));
    ptr(fdoc, 'pointermove', 100, 590);
    expect(screen.getByTestId('canvas-drop').style.top).toBe('599px');
    fireEvent.keyDown(window, { key: 'Escape' });
    ptr(fdoc, 'pointerup', 100, 590);
    expect(actions.addAt).not.toHaveBeenCalled();
  });

  it('is started by the library after a few pixels of movement and not by a click', () => {
    const onAdd = vi.fn();
    const onDragStart = vi.fn();
    render(<BlockLibrary catalog={catalog} doc={docOf()} selectedId={null} onAdd={onAdd} onDragStart={onDragStart} />);
    const hero = screen.getByRole('button', { name: 'Hero' });
    fireEvent(hero, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 12, clientY: 11 }));
    expect(onDragStart).not.toHaveBeenCalled();
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    fireEvent.click(hero);
    expect(onAdd).toHaveBeenCalledWith('hero');
    onAdd.mockClear();
    fireEvent(hero, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 30, clientY: 10 }));
    expect(onDragStart).toHaveBeenCalledWith('hero', 30, 10);
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    fireEvent.click(hero);
    expect(onAdd).not.toHaveBeenCalled();
  });
});

describe('the zoom', () => {
  const style = (testId: string) => {
    const e = screen.getByTestId(testId);
    return [e.style.left, e.style.top, e.style.width, e.style.height];
  };

  it('multiplies the rectangle of every block by the scale', () => {
    // the frame is 800 wide on screen after the transform: the page is laid out 1600 wide
    mount({ selectedId: 'c', scale: 0.5, rects: { ...RECTS, c: r(0, 200, 1600, 400) } });
    expect(style('canvas-selection')).toEqual(['0px', '100px', '800px', '200px']);
  });

  it('draws the hover outline at the scaled rectangle', () => {
    const { fdoc } = mount({ scale: 0.5, rects: { ...RECTS, a: r(0, 200, 800, 400) } });
    move(fdoc, 'a', 10, 10);
    expect(style('canvas-hover')).toEqual(['0px', '100px', '400px', '200px']);
  });

  it('measures again when the scale changes', () => {
    const m = mount({ selectedId: 'h', scale: 1 });
    expect(style('canvas-selection')).toEqual(['0px', '0px', '800px', '100px']);
    m.again({ scale: 0.5 });
    expect(style('canvas-selection')).toEqual(['0px', '0px', '400px', '50px']);
  });
});

describe('the hover link with the layers', () => {
  it('draws the hover outline and the chip for a block hovered elsewhere', () => {
    mount({ hoveredId: 'z' });
    expect(screen.getByTestId('canvas-hover')).toBeTruthy();
    expect(screen.getByTestId('canvas-hover-chip').textContent).toBe('Rich text');
  });

  it('draws nothing for the selected block, for a block that is not in the page and for none', () => {
    const m = mount({ hoveredId: 'z', selectedId: 'z' });
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    m.again({ hoveredId: 'nope', selectedId: null });
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    m.again({ hoveredId: null });
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
  });

  it('reports the block under the pointer in the page, and none when it leaves', () => {
    const onHover = vi.fn();
    const { fdoc } = mount({ onHover });
    move(fdoc, 'z', 10, 510);
    expect(onHover).toHaveBeenLastCalledWith('z');
    act(() => void fdoc.documentElement.dispatchEvent(new MouseEvent('pointerleave')));
    expect(onHover).toHaveBeenLastCalledWith(null);
  });
});

describe('an empty page and the scale', () => {
  it('offers the first block', () => {
    mount({ doc: docOf(), html: '' });
    expect(screen.getByRole('button', { name: 'Add a block to the page' })).toBeTruthy();
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('hides the first-block button from a viewer who cannot edit', () => {
    mount({ doc: docOf(), html: '', readOnly: true });
    expect(screen.queryByRole('button', { name: 'Add a block to the page' })).toBeNull();
  });
});
